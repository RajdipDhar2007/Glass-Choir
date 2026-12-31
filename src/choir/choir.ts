/**
 * The choir: Sing's words and tune, harmonised (arrange.ts), each part sung ahead of time by its own
 * worker and played together. Playing starts as soon as the workers are far enough ahead. What each
 * airway did comes along with the sound, so the four glass heads move with exactly what is heard.
 */
import { create } from "zustand";
import { engine } from "../audio/AudioEngine.ts";
import { ROOMS, roomBuffer } from "../audio/room.ts";
import { fitSong, la } from "../song/fit.ts";
import { TUNES } from "../song/tunes.ts";
import { VoiceModel } from "../voice/analysis.ts";
import type { BodyMix } from "../voice/body.ts";
import { useSing } from "../voice/singing.ts";
import { g2p, zh } from "../voice/speech.ts";
import { useStore } from "../voice/store.ts";
import { chimeraModule } from "../wasm/chimera.ts";
import { hasHan, lyricsToSyllables, planSong, type SungNote } from "../wasm/engine.ts";
import type { PartNow } from "../world/stage.ts";
import { arrange, keyName, sopranoShift, type Style } from "./arrange.ts";
import type { RenderJob, RenderPiece } from "./render.worker.ts";
import { save, wav, zip } from "./wav.ts";

export const PARTS = ["Soprano", "Alto", "Tenor", "Bass"] as const;
export const PART_BODY: readonly BodyMix[] = [
  { female: 1, child: 0, length: 0.9 },
  { female: 1, child: 0 },
  { female: 0.35, child: 0, length: 0.97 },
  { female: 0, child: 0, length: 1.05 },
];
const TONE: readonly Record<string, number>[] = [
  { tension: 0.42, breathiness: 0.16, brightness: 0.35, roughness: 0.06, vibratoRate: 5.8 },
  { tension: 0.4, breathiness: 0.2, brightness: 0.25, roughness: 0.06, vibratoRate: 5.5 },
  { tension: 0.48, breathiness: 0.1, brightness: 0.35, roughness: 0.07, vibratoRate: 5.6 },
  { tension: 0.5, breathiness: 0.08, brightness: 0.35, roughness: 0.08, vibratoRate: 5.2 },
];
const VIBRATO = [26, 22, 24, 18];
/** from the listener: soprano and alto to the left, tenor and bass to the right */
const PAN = [-0.55, -0.2, 0.2, 0.55];
const BLEND = [0.7, 0.72, 0.74, 0.92];
const LEAD_IN = 0.35;

export interface ChoirNote { midi: number; t0: number; t1: number; text: string; key: number }
export interface Part { on: boolean; level: number }

interface ChoirState {
  style: Style;
  parts: Part[];
  loop: boolean;
  status: "idle" | "preparing" | "playing";
  /** how much of the song is sung so far, 0..1 */
  ready: number;
  error: string | null;
  /** what is (or was last) sung */
  notes: ChoirNote[][];
  seconds: number;
  keyName: string;
  chords: { name: string; t0: number }[];
  saving: boolean;
  setStyle: (s: Style) => void;
  setPart: (i: number, p: Partial<Part>) => void;
  setLoop: (on: boolean) => void;
  play: () => Promise<void>;
  stop: () => void;
  saveMix: () => Promise<void>;
  saveStems: () => Promise<void>;
}

interface Take {
  key: string;
  pcm: Float32Array<ArrayBuffer>[];
  /** samples sung, per part */
  sung: number[];
  tele: { data: Float32Array[]; perPiece: number; stride: number; nodes: number }[];
  seconds: number;
  rate: number;
  workers: Worker[];
  done: Promise<void>;
  listeners: Set<() => void>;
  speed: number;
}

let take: Take | null = null;
let run: { at: number; sources: AudioBufferSourceNode[]; gains: GainNode[]; sent: number[]; from: number } | null = null;
let token = 0;
/** frames of telemetry a second */
const FRAME = 128 * 6;

const written = (n: SungNote) => n.syl.text + (n.syl.wordEnd ? "" : "-");

export const useChoir = create<ChoirState>((set, get) => ({
  style: "hymn",
  parts: PARTS.map(() => ({ on: true, level: 1 })),
  loop: false,
  status: "idle",
  ready: 0,
  error: null,
  notes: [],
  seconds: 0,
  keyName: "",
  chords: [],
  saving: false,
  setStyle: (style) => {
    if (style === get().style) return;
    get().stop();
    set({ style });
  },
  setPart: (i, p) => {
    set((s) => ({ parts: s.parts.map((q, k) => (k === i ? { ...q, ...p } : q)) }));
    balance();
  },
  setLoop: (loop) => set({ loop }),
  play: async () => {
    get().stop();
    const mine = ++token;
    set({ status: "preparing", ready: 0, error: null });
    try {
      await useStore.getState().start();
      if (!engine.ctx) throw new Error(useStore.getState().startError ?? "The sound didn't start");
      const t = await prepare();
      if (mine !== token) return;
      await enough(t, mine);
      if (mine !== token) return;
      begin(t);
      set({ status: "playing" });
    } catch (e) {
      if (mine === token) set({ status: "idle", error: e instanceof Error ? e.message : String(e) });
    }
  },
  stop: () => {
    token++;
    halt();
    if (get().status !== "idle") set({ status: "idle" });
  },
  saveMix: () => saving(async (t) => {
    const room = engine.room, tail = ROOMS[room].seconds, off = new OfflineAudioContext(2, Math.ceil((t.seconds + tail) * t.rate), t.rate), { parts } = get();
    const bus = off.createGain(), master = off.createGain();
    bus.connect(master).connect(off.destination);
    if (room !== "dry") {
      const c = off.createConvolver(), w = off.createGain();
      c.normalize = false;
      c.buffer = roomBuffer(room, off);
      w.gain.value = ROOMS[room].wet;
      bus.connect(c).connect(w).connect(master);
    }
    t.pcm.forEach((d, i) => {
      if (!parts[i].on) return;
      const b = off.createBuffer(1, d.length, t.rate), s = off.createBufferSource(), g = off.createGain(), p = off.createStereoPanner();
      b.copyToChannel(d, 0);
      s.buffer = b;
      g.gain.value = parts[i].level * BLEND[i];
      p.pan.value = PAN[i];
      s.connect(g).connect(p).connect(bus);
      s.start();
    });
    const out = await off.startRendering(), l = out.getChannelData(0), r = out.getChannelData(1);
    // to just under full scale
    let peak = 1e-6;
    for (const c of [l, r]) for (const v of c) peak = Math.max(peak, Math.abs(v));
    for (const c of [l, r]) for (let i = 0; i < c.length; i++) c[i] *= 0.89 / peak;
    save(new Blob([wav([l, r], t.rate)], { type: "audio/wav" }), "glass-choir.wav");
  }),
  saveStems: () => saving(async (t) => {
    save(zip(t.pcm.map((d, i) => ({ name: `${i + 1}-${PARTS[i].toLowerCase()}.wav`, data: wav([d], t.rate) }))), "glass-choir-parts.zip");
  }),
}));

async function saving(f: (t: Take) => Promise<void>): Promise<void> {
  const st = useChoir.getState();
  if (st.saving) return;
  useChoir.setState({ saving: true, error: null });
  try {
    const t = await prepare();
    await t.done;
    await f(t);
  } catch (e) {
    useChoir.setState({ error: e instanceof Error ? e.message : String(e) });
  } finally {
    useChoir.setState({ saving: false });
  }
}

/** The song as it stands, planned and being sung by the workers (kept until something changes it). */
async function prepare(): Promise<Take> {
  const sing = useSing.getState(), st = useChoir.getState();
  if (sing.lang === "en") await g2p.load().catch(() => {});
  if (hasHan(sing.lyrics)) await zh.load().catch(() => {});
  const tune = TUNES.find((t) => t.id === sing.tune) ?? TUNES[0];
  const rate = engine.light ? 32000 : 48000;
  const key = JSON.stringify([sing.lyrics, sing.lang, sing.dialect, tune.id, sing.tempo, sing.key, st.style, rate]);
  if (take?.key === key) return take;
  drop();
  const own = lyricsToSyllables(sing.lyrics, sing.lang, sing.dialect), words = own.length ? own : lyricsToSyllables(la(tune), sing.lang, sing.dialect);
  const melody: SungNote[] = tune.lyrics !== undefined && sing.lyrics === tune.lyrics && own.length
    ? tune.phrases[0].map(([midi, beats], i) => ({ midi, beats, syl: own[i % own.length] }))
    : fitSong(tune, words).notes;
  if (!melody.length) throw new Error("There are no words to sing yet");
  const shift = sopranoShift(melody) + sing.key;
  for (const n of melody) n.midi += shift;
  const bpm = tune.bpm * sing.tempo, beat = 60 / bpm, a = arrange(melody, st.style, lyricsToSyllables("oo", "en")[0]);
  let seconds = 0;
  const plans = a.parts.map((p, i) => {
    const plan = planSong(p.notes, { body: PART_BODY[i], bpm, t0: LEAD_IN + p.lead * beat + [0, 0.012, 0.02, 0.008][i], vibrato: VIBRATO[i] });
    seconds = Math.max(seconds, plan.end + 0.5);
    return plan;
  });
  const notes = a.parts.map((p) => {
    let t = LEAD_IN + p.lead * beat, parent = 0;
    return p.notes.map((n, k): ChoirNote => {
      if (!n.syl.melisma) parent = k;
      const t0 = t;
      t += n.beats * beat;
      return { midi: n.midi, t0, t1: t, text: n.syl.melisma ? "" : written(n), key: parent };
    });
  });
  const total = Math.ceil((seconds * rate) / 128) * 128, module = chimeraModule();
  const t: Take = { key, pcm: plans.map(() => new Float32Array(total)), sung: plans.map(() => 0), tele: plans.map(() => ({ data: [], perPiece: 40, stride: 0, nodes: 0 })), seconds: total / rate, rate, workers: [], done: Promise.resolve(), listeners: new Set(), speed: 0 };
  const speeds = plans.map(() => 0);
  t.done = Promise.all(plans.map((plan, i) => new Promise<void>((ok, no) => {
    const w = new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" });
    t.workers.push(w);
    w.onerror = (e) => no(new Error(e.message || "A singer's worker didn't load"));
    w.onmessage = (e: MessageEvent<RenderPiece | { error: string }>) => {
      const m = e.data;
      if ("error" in m) return no(new Error(m.error));
      t.pcm[i].set(m.pcm, m.at);
      const x = t.tele[i];
      x.data.push(m.tele);
      x.stride = m.stride;
      x.nodes = m.nodes;
      t.sung[i] = m.at + m.pcm.length;
      speeds[i] = m.speed;
      t.speed = Math.min(...speeds);
      if (take === t) useChoir.setState({ ready: t.sung.reduce((a, b) => a + b, 0) / (total * t.sung.length) });
      for (const l of t.listeners) l();
      feed(t);
      if (m.done) {
        w.terminate();
        ok();
      }
    };
    const job: RenderJob = { module, gestures: plan.gestures, body: PART_BODY[i], source: TONE[i], seconds, rate };
    w.postMessage(job);
  }))).then(() => {});
  t.done.catch((e) => {
    for (const l of t.listeners) l();
    if (take === t) {
      drop();
      halt();
      useChoir.setState({ status: "idle", error: String(e.message ?? e) });
    }
  });
  take = t;
  useChoir.setState({ notes, seconds: t.seconds, keyName: keyName(a.key), chords: a.chords.map((c) => ({ name: c.chord.name, t0: LEAD_IN + c.beat * beat })) });
  return t;
}

function drop(): void {
  if (!take) return;
  for (const w of take.workers) w.terminate();
  take = null;
}

/** Waits until the workers are so far ahead that playing won't catch them up. */
function enough(t: Take, mine: number): Promise<void> {
  return new Promise((ok) => {
    const check = () => {
      const done = Math.min(...t.sung) / t.rate, left = t.seconds - done;
      if (mine !== token || take !== t || left <= 0 || (done > 1.2 && left / Math.max(0.01, t.speed * 0.8) < t.seconds - 1.5 && t.speed > 1.15) || (done > 1.2 && left / Math.max(0.01, t.speed * 0.75) < done)) {
        t.listeners.delete(check);
        ok();
      }
    };
    t.listeners.add(check);
    check();
  });
}

function begin(t: Take): void {
  halt();
  const ctx = engine.ctx!, gains = PARTS.map((_, i) => {
    const g = ctx.createGain(), p = ctx.createStereoPanner();
    g.gain.value = 0;
    p.pan.value = PAN[i];
    g.connect(p).connect(engine.bus!);
    return g;
  });
  run = { at: ctx.currentTime + 0.12, sources: [], gains, sent: PARTS.map(() => 0), from: performance.now() };
  balance(true);
  feed(t);
}

/** Hands whatever has been sung since the last time to the sound card's clock. */
function feed(t: Take): void {
  const r = run, ctx = engine.ctx;
  if (!r || !ctx || take !== t) return;
  t.sung.forEach((n, i) => {
    const from = r.sent[i];
    if (n <= from) return;
    const b = ctx.createBuffer(1, n - from, t.rate), s = ctx.createBufferSource();
    b.copyToChannel(t.pcm[i].subarray(from, n), 0);
    s.buffer = b;
    s.connect(r.gains[i]);
    const at = r.at + from / t.rate, late = ctx.currentTime - at;
    if (late > 0) s.start(0, late);
    else s.start(at);
    r.sources.push(s);
    r.sent[i] = n;
  });
}

function balance(now = false): void {
  const r = run, ctx = engine.ctx;
  if (!r || !ctx) return;
  useChoir.getState().parts.forEach((p, i) => {
    const v = p.on ? p.level * BLEND[i] : 0;
    if (now) r.gains[i].gain.value = v;
    else r.gains[i].gain.setTargetAtTime(v, ctx.currentTime, 0.03);
  });
}

function halt(): void {
  const r = run, ctx = engine.ctx;
  run = null;
  if (!r || !ctx) return;
  for (const g of r.gains) g.gain.setTargetAtTime(0, ctx.currentTime, 0.025);
  setTimeout(() => {
    for (const s of r.sources) try { s.stop(); } catch { /* it had ended */ }
    for (const g of r.gains) g.disconnect();
  }, 200);
}

/** Seconds into the song as heard now, or null when nothing plays. */
export function choirTime(): number | null {
  const ctx = engine.ctx;
  if (!run || !ctx) return null;
  return ctx.currentTime - run.at - (ctx.outputLatency || ctx.baseLatency || 0);
}

const HEAD = 8, ARTICS = 17;
/** The four parts at this moment, for the heads; also notices the end. */
export function choirNow(): (PartNow | null)[] {
  const t = take, at = choirTime(), st = useChoir.getState();
  if (!t || at === null) return [null, null, null, null];
  if (at > t.seconds + 0.2 && Math.min(...t.sung) >= t.pcm[0].length) {
    if (st.loop) begin(t);
    else {
      halt();
      useChoir.setState({ status: "idle" });
    }
    return [null, null, null, null];
  }
  return t.tele.map((x, i) => {
    const f = Math.floor((Math.max(0, at) * t.rate) / FRAME), piece = x.data[Math.floor(f / x.perPiece)], o = (f % x.perPiece) * x.stride;
    if (!piece || o + x.stride > piece.length) return null;
    const h = piece.subarray(o, o + x.stride), n = x.nodes, note = st.notes[i]?.find((q) => at >= q.t0 && at < q.t1), first = note && st.notes[i][note.key];
    return {
      body: PART_BODY[i],
      artic: VoiceModel.articFromArray(h.subarray(HEAD, HEAD + ARTICS)),
      sound: { phLen: h[0], orLen: h[1], f0: h[2], voicing: h[3], open: h[4], out: h[5], noise: h[6], noiseS: h[7], pressureRms: h.subarray(HEAD + ARTICS, HEAD + ARTICS + n), flow: h.subarray(HEAD + ARTICS + n) },
      word: first ? { key: `${i}:${note.key}`, text: first.text } : null,
      muted: !st.parts[i].on,
    };
  });
}

// a change of words, tune, tempo or key: what is playing is no longer the song
useSing.subscribe((s, p) => {
  if (s.lyrics !== p.lyrics || s.lang !== p.lang || s.dialect !== p.dialect || s.tune !== p.tune || s.tempo !== p.tempo || s.key !== p.key) useChoir.getState().stop();
});
useStore.subscribe((s, p) => {
  if (s.mode !== p.mode && p.mode === "choir") useChoir.getState().stop();
});
// a rebuilt audio context took the music with it: from the top
engine.onRebuilt(() => {
  const { status, stop, play } = useChoir.getState();
  stop();
  if (status !== "idle") void play();
});
/** for tests */
export const choirTake = () => take;
