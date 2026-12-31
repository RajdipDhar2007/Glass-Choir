/** What the voice is doing, drawn live beside the singer. */
import { useEffect, useRef } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { choirTime, useChoir, PARTS } from "../choir/choir.ts";
import { VoiceModel } from "../voice/analysis.ts";
import { registerOf, sameBody } from "../voice/body.ts";
import { getModel } from "../voice/model.ts";
import { roll } from "../voice/singing.ts";
import { currentPlan, onPlan, type SpokenPlan } from "../voice/speech.ts";
import { useStore } from "../voice/store.ts";
import { activation, creaturePreview, type Gesture } from "../wasm/engine.ts";
import type { CreatureTelemetry } from "../wasm/types.ts";
import { glowColour, pressureLevel } from "../world/singer.ts";
import { C, hzToMidi, line, midiName, NOTE, pane, PART_COLOUR, seg, text, useCanvas } from "./draw.ts";

/** the live voice as it is now: telemetry when it is this body's, and the articulation to draw */
export function voiceNow() {
  const st = useStore.getState(), tele = engine.latest && sameBody(engine.latest.body, st.body) ? engine.latest : null;
  return { st, tele, m: getModel(st.body, st.started ? engine.sampleRate : 48000), a: tele ? VoiceModel.articFromArray(tele.t.artic) : st.artic };
}
const glow = (v: number, a = 1) => {
  const c = glowColour(Math.max(0.16, v)).map((x) => Math.round(255 * Math.min(1, x * 1.15 + 0.1)));
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
};

const F0 = 60, F1 = 8000, DB = 62;
export function Spectrum(p: { ring?: boolean }) {
  const bins = useRef<Float32Array<ArrayBuffer> | null>(null), ring = p.ring;
  const ref = useCanvas(({ ctx, w, h }) => {
    const { st, tele, m, a } = voiceNow(), L = 34, R = w - 12, T = 24, B = h - 22;
    const fx = (f: number) => L + (Math.log(f / F0) / Math.log(F1 / F0)) * (R - L), dy = (d: number) => T + (Math.min(0, Math.max(-DB, d)) / -DB) * (B - T);
    for (const f of [100, 200, 500, 1000, 2000, 5000]) {
      seg(ctx, fx(f), T, fx(f), B, C.faint);
      text(ctx, f < 1000 ? String(f) : `${f / 1000}k`, fx(f), h - 6, { align: "center", size: 12 });
    }
    for (const d of [-20, -40]) (seg(ctx, L, dy(d), R, dy(d), C.line, 1, [2, 5]), text(ctx, String(d), L - 5, dy(d) + 4, { align: "right", size: 12 }));
    if (ring) {
      ctx.fillStyle = "rgba(244,239,228,.07)";
      ctx.fillRect(fx(2400), T, fx(3600) - fx(2400), B - T);
      text(ctx, "ring", (fx(2400) + fx(3600)) / 2, T - 5, { align: "center", colour: C.opal, size: 12 });
    }
    const f0 = tele && tele.t.voicing > 0.3 ? tele.t.f0 : 0, an = engine.analyser;
    if (an && st.started) {
      if (bins.current?.length !== an.frequencyBinCount) bins.current = new Float32Array(an.frequencyBinCount);
      an.getFloatFrequencyData(bins.current);
      const b = bins.current, k = (2 * b.length) / engine.sampleRate, peak = (f: number, half: number) => {
        let x = -Infinity;
        for (let i = Math.max(0, Math.round((f - half) * k)); i <= Math.min(b.length - 1, Math.round((f + half) * k)); i++) x = Math.max(x, b[i]);
        return x;
      };
      if (f0 > 0) {
        const hs: [number, number][] = [];
        for (let n = 1; n * f0 < F1; n++) if (n * f0 >= F0) hs.push([n * f0, peak(n * f0, f0 * 0.3)]);
        const top = Math.max(...hs.map((q) => q[1]));
        for (const [f, d] of hs) seg(ctx, fx(f), B, fx(f), dy(d - top), C.amber, 1.4, undefined, 0.55);
      } else {
        const pts: [number, number][] = [];
        for (let x = L; x <= R; x += 2) pts.push([x, peak(F0 * Math.pow(F1 / F0, (x - L) / (R - L)), 8)]);
        const top = Math.max(-90, ...pts.map((q) => q[1]));
        line(ctx, pts.map(([x, d]) => [x, dy(d - top)] as const), C.amber, 1, { alpha: 0.5 });
      }
    }
    const tf = m.transfer(a), top = Math.max(...tf.db), env: [number, number][] = [];
    tf.freqs.forEach((f, i) => f >= F0 && f <= F1 && env.push([fx(f), dy(tf.db[i] - top)]));
    line(ctx, env, C.cobalt, 2, { glow: 6 });
    let last = -99;
    tf.formants.slice(0, 3).forEach((f, i) => {
      let n = 0;
      tf.freqs.forEach((q, j) => Math.abs(q - f) < Math.abs(tf.freqs[n] - f) && (n = j));
      const y = Math.max(13, dy(tf.db[n] - top) - 7), x = Math.max(fx(f), last + 22);
      last = x;
      text(ctx, `F${i + 1}`, x, y, { align: "center", colour: C.cobalt, size: 13, weight: 700 });
    });
    if (f0) text(ctx, `${midiName(Math.round(hzToMidi(f0)))}  ${Math.round(f0)} Hz`, R, T - 5, { align: "right", colour: C.amber, weight: 700 });
  });
  return <canvas ref={ref} role="img" aria-label="Spectrum: the voice's harmonics in amber, the resonances of the airway in blue, with its formants" />;
}

const PPS = 92, NOW = 0.68, SPAN = 25;
const CENTRE = { male: 54, female: 66, child: 70 };
function rollGrid(ctx: CanvasRenderingContext2D, w: number, h: number, bottom: number, left: number) {
  const row = (h - 8) / SPAN, y = (m: number) => h - 4 - (m - bottom + 0.5) * row;
  for (let m = Math.floor(bottom); m <= Math.ceil(bottom + SPAN); m++) {
    const pc = ((m % 12) + 12) % 12;
    if (y(m) < 0 || y(m) > h) continue;
    if ([1, 3, 6, 8, 10].includes(pc)) (ctx.fillStyle = "rgba(255,255,255,.022)"), ctx.fillRect(left, y(m) - row / 2, w - left, row);
    if (!pc) (seg(ctx, left, y(m) + row / 2, w, y(m) + row / 2, C.line), y(m) + 4 < h && text(ctx, midiName(m), 6, y(m) + 4, { size: 12 }));
  }
  return { row, y };
}

export function Roll() {
  const s = useRef({ centre: NaN, trace: [] as { t: number; m: number; v: number }[], last: -1 });
  const ref = useCanvas(({ ctx, w, h, dt }) => {
    const { st } = voiceNow(), q = s.current, t = engine.latest?.t, clock = engine.voiceClock() ?? 0, left = 34;
    if (t && t.clock < q.last) q.trace.length = 0;
    if (t && t.clock !== q.last) {
      q.last = t.clock;
      q.trace.push({ t: t.clock, m: t.f0 > 20 ? hzToMidi(t.f0) : NaN, v: t.voicing });
      while (q.trace.length && q.trace[0].t < t.clock - w / PPS - 1) q.trace.shift();
    }
    const t0 = clock - ((w - left) * NOW) / PPS, t1 = clock + ((w - left) * (1 - NOW)) / PPS, x = (v: number) => left + (v - t0) * PPS;
    let lo = Infinity, hi = -Infinity;
    for (const n of roll.notes) if ((n.t1 ?? clock) > t0 && n.t0 < t1) (lo = Math.min(lo, n.midi)), (hi = Math.max(hi, n.midi));
    const want = lo <= hi ? (lo + hi) / 2 : CENTRE[registerOf(st.body, st.register)];
    q.centre = Number.isFinite(q.centre) ? q.centre + (want - q.centre) * (1 - Math.exp(-dt / 0.6)) : want;
    const { row, y } = rollGrid(ctx, w, h, q.centre - SPAN / 2, left), bar = Math.max(5, row - 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, w - left, h);
    ctx.clip();
    for (const n of roll.notes) {
      const e = n.t1 ?? clock;
      if (e < t0 || n.t0 > t1) continue;
      const live = n.t0 <= clock && clock <= e;
      pane(ctx, x(n.t0), y(n.midi) - bar / 2, Math.max(3, x(e) - x(n.t0) - 1), bar, C.emerald, live ? 1 : n.t0 > clock ? 0.12 : 0.34);
      if (n.text && n.text !== "~") text(ctx, n.text, x(n.t0) + 1, y(n.midi) - bar / 2 - 4, { colour: live ? C.opal : C.dim, size: 14 });
    }
    let run: [number, number][] = [];
    const flush = () => (line(ctx, run, C.amber, 2, { glow: 5 }), (run = []));
    for (const p of q.trace) p.v > 0.3 && Number.isFinite(p.m) ? run.push([x(p.t), y(p.m)]) : flush();
    flush();
    ctx.restore();
    seg(ctx, x(clock), 2, x(clock), h, C.opal, 1, [3, 4], 0.6);
    if (!roll.notes.length && !st.started) text(ctx, "The notes asked for, and the pitch the folds really made, are drawn here.", (w + left) / 2, h / 2, { align: "center", size: 14 });
  });
  return <canvas ref={ref} role="img" aria-label="Piano roll: the notes asked for with their syllables, and the pitch actually sung" />;
}

/** The choir's score: four coloured voices and the chords under them. */
export function ChoirScore() {
  const ref = useCanvas(({ ctx, w, h }) => {
    const { notes, chords, parts, seconds } = useChoir.getState(), t = choirTime();
    if (!notes.length) return void text(ctx, "Press “Raise the choir” and the harmony it writes appears here.", w / 2, h / 2, { align: "center", size: 14 });
    const left = 34, foot = 22, all = notes.flat(), lo = Math.min(...all.map((n) => n.midi)) - 1.5, hi = Math.max(...all.map((n) => n.midi)) + 2.5, H = h - foot;
    const y = (m: number) => H - ((m - lo) / (hi - lo)) * (H - 16), bar = Math.max(4, Math.min(11, H / (hi - lo))), at = t ?? 0, x0 = at - ((w - left) * 0.35) / PPS, x = (v: number) => left + (v - Math.max(0, x0)) * PPS;
    for (let m = Math.ceil(lo); m <= hi; m++) if (((m % 12) + 12) % 12 === 0) (seg(ctx, left, y(m), w, y(m), C.line), text(ctx, midiName(m), 6, y(m) + 4, { size: 12 }));
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, w - left, h);
    ctx.clip();
    notes.forEach((part, i) => {
      for (const n of part) {
        if (x(n.t1) < left || x(n.t0) > w) continue;
        const live = t !== null && n.t0 <= at && at < n.t1;
        ctx.globalAlpha = parts[i].on ? 1 : 0.3;
        pane(ctx, x(n.t0), y(n.midi) - bar / 2, Math.max(3, x(n.t1) - x(n.t0) - 1.5), bar, PART_COLOUR[i], live ? 1 : at > n.t1 ? 0.42 : 0.2);
        if (i === 0 && n.text) text(ctx, n.text, x(n.t0) + 1, y(n.midi) - bar / 2 - 4, { colour: live ? C.opal : C.dim, size: 14 });
      }
    });
    chords.forEach((c, k) => {
      const live = at >= c.t0 && at < (chords[k + 1]?.t0 ?? seconds);
      if (c.name !== chords[k - 1]?.name) text(ctx, c.name, x(c.t0) + 2, h - 6, { colour: live && t !== null ? C.amber : C.dim, weight: 700 });
    });
    ctx.restore();
    if (t !== null) seg(ctx, x(at), 0, x(at), H, C.opal, 1, [3, 4], 0.7);
    void PARTS;
  });
  return <canvas ref={ref} role="img" aria-label="The choir's score: soprano, alto, tenor and bass, with the chords beneath" />;
}

const ROWS: { name: string; keys: string[]; colour: string }[] = [
  { name: "Lips", keys: ["lipAp", "lipProt", "lipWidth", "labiodental"], colour: C.ruby },
  { name: "Tongue tip", keys: ["ttX", "ttY", "ttCurl", "lateral"], colour: C.emerald },
  { name: "Tongue body", keys: ["tbX", "tbY", "root"], colour: C.cobalt },
  { name: "Soft palate", keys: ["velum"], colour: C.opal },
  { name: "Glottis", keys: ["abduction", "closure", "contact", "creak", "aspiration"], colour: C.violet },
];
function rowOf(g: Gesture): number {
  const k = Object.keys(g.targets);
  if (k.includes("tbX") && k.includes("lipAp") && k.length > 4) return 2;
  if (k.includes("ttX") || k.includes("ttCurl")) return 1;
  return ROWS.findIndex((r) => k.some((q) => r.keys.includes(q)));
}
/** time on the plan's own clock, or −1 when nothing plays */
export const planNow = (p: SpokenPlan | null) => (p && p.offset !== null && engine.latest ? engine.latest.t.clock - p.offset : -1);
export function soundingSegment(): string | null {
  const p = currentPlan(), t = planNow(p);
  return !p || t < 0 ? null : (p.plan.segments.find((s) => t >= s.t0 && t < s.t1)?.ipa ?? null);
}

export function Score() {
  const plan = useRef(currentPlan());
  useEffect(() => onPlan((p) => (plan.current = p)), []);
  const ref = useCanvas(({ ctx, w, h }) => {
    const p = plan.current, left = 92, right = w - 12, T = 6, B = h - 24, rh = (B - T) / (ROWS.length + 1);
    ROWS.forEach((r, i) => text(ctx, r.name, 8, T + rh * (i + 0.66), { colour: r.colour, size: 13 }));
    text(ctx, "Pitch", 8, T + rh * (ROWS.length + 0.66), { colour: C.amber });
    for (let i = 1; i <= ROWS.length + 1; i++) seg(ctx, left, T + rh * i, right, T + rh * i, C.faint);
    if (!p) return void text(ctx, "Say something to see which part of the mouth moves, when, and how they overlap.", (left + right) / 2, (T + B) / 2, { align: "center", size: 14 });
    const g = p.plan.gestures, end = p.plan.end + 0.15, k = (right - left - 40) / (end + 0.05), X = (t: number) => left + (t + 0.05) * k, now = planNow(p);
    const f0 = g.filter((q) => q.targets.f0 !== undefined).map((q) => ({ t: (q.t0 + q.t1) / 2, f: q.targets.f0! })).sort((a, b) => a.t - b.t);
    for (const q of g) {
      const r = q.targets.f0 === undefined ? rowOf(q) : -1;
      if (r < 0) continue;
      const yb = T + rh * (r + 1) - 1, yt = T + rh * r + 4, act = now < 0 ? 0 : activation(q, now), c = ROWS[r].colour;
      const pts = [[X(q.t0 - q.rampIn), yb], [X(q.t0), yt], [X(q.t1), yt], [X(q.t1 + q.rampOut), yb]] as const;
      ctx.save();
      ctx.globalAlpha = 0.1 + 0.5 * act;
      line(ctx, pts, c, 0.01, { fill: c, alpha: ctx.globalAlpha });
      ctx.restore();
      line(ctx, pts, c, act > 0.05 ? 1.8 : 1.1, { alpha: 0.5 + 0.5 * act, glow: act > 0.4 ? 6 : 0 });
    }
    if (f0.length) {
      const lo = Math.min(...f0.map((q) => q.f)) * 0.92, hi = Math.max(...f0.map((q) => q.f)) * 1.08, yb = B - 3, yt = T + rh * ROWS.length + 5;
      const pts = f0.map((q) => [X(q.t), yb - ((q.f - lo) / Math.max(1, hi - lo)) * (yb - yt)] as const), e = pts[pts.length - 1];
      line(ctx, pts, C.amber, 1.8);
      text(ctx, `${Math.round(f0[f0.length - 1].f)} Hz`, Math.min(e[0] + 5, w - 46), e[1] + 4, { colour: C.amber, size: 12 });
    }
    let edge = left - 6;
    for (const s of p.plan.segments) {
      const x = X((s.t0 + s.t1) / 2), on = now >= s.t0 && now < s.t1;
      ctx.font = '16px "Gentium Book Plus"';
      const half = ctx.measureText(s.ipa).width / 2;
      if (x - half < edge + 3) continue;
      edge = x + half;
      text(ctx, s.ipa, x, h - 7, { ipa: true, size: 16, weight: 400, align: "center", colour: on ? C.amber : C.text });
    }
    if (now >= 0 && now <= end) seg(ctx, X(now), 0, X(now), B, C.opal, 1.4);
  });
  return <canvas ref={ref} role="img" aria-label="Gestural score: which articulator moves, when, and how the movements overlap" />;
}

export function Tube() {
  const ref = useCanvas(({ ctx, w, h }) => {
    const { st, tele, m, a } = voiceNow(), q = tele ? tele.t : m.areas(st.artic), f = m.frame(a), rms = tele?.t.pressureRms ?? null;
    const n0 = q.phAreas.length, n1 = q.orAreas.length, L = 14, k = (w - 28) / (q.phLen + q.orLen), y = h * 0.58, dk = (h * 0.62) / 5;
    const s = [...Array.from(q.phAreas, (A, i) => ({ x: ((i + 0.5) / n0) * q.phLen, A })), ...Array.from(q.orAreas, (A, i) => ({ x: q.phLen + ((i + 0.5) / n1) * q.orLen, A }))].map((o, i) => ({ x: L + o.x * k, r: Math.max(1, Math.sqrt(Math.max(0, o.A) / Math.PI) * dk), v: rms ? pressureLevel(rms[i]) : 0 }));
    s.forEach((o, i) => {
      const x1 = s[i + 1]?.x ?? w - 14;
      ctx.fillStyle = glow(o.v, 0.32 + 0.6 * o.v);
      ctx.fillRect(o.x - (i ? 0 : 3), y - o.r, x1 - o.x + 0.8, o.r * 2);
    });
    line(ctx, s.map((o) => [o.x, y - o.r] as const), C.opal, 1.6);
    line(ctx, s.map((o) => [o.x, y + o.r] as const), C.opal, 1.6);
    const port = tele ? tele.t.velumPort : f.velumPort, open = port > 0.02, jx = L + q.phLen * k, ny = Math.max(20, y - h * 0.42), col = open ? C.violet : C.line;
    line(ctx, [[jx, y - 22], [jx, ny + 6], [jx + 8, ny], [Math.min(w - 60, jx + 11.4 * m.tract.scale * k * 0.62), ny]], col, open ? 5 : 2, { dash: open ? undefined : [3, 5], alpha: 0.9 });
    text(ctx, open ? `Nose open, ${port.toFixed(2)} cm²` : "Nose shut", jx - 8, ny + 4, { align: "right", colour: open ? C.violet : C.dim });
    let edge = -9;
    for (const [at, name] of [[0, "Folds"], [q.phLen, "Soft palate"], [f.teethS, "Teeth"], [q.phLen + q.orLen, "Lips"]] as const) {
      ctx.font = '500 12px "Alegreya Sans"';
      const tw = ctx.measureText(name).width, x = Math.min(w - tw - 4, Math.max(4, L + at * k - tw / 2));
      if (x < edge + 6) continue;
      edge = x + text(ctx, name, x, h - 6, { size: 12 });
    }
  });
  return <canvas ref={ref} role="img" aria-label="The airway unrolled into a tube, from the folds to the lips, lit by the pressure of the sound in it" />;
}

export function Folds() {
  const phase = useRef(0);
  const ref = useCanvas(({ ctx, w, h, dt }) => {
    const { tele } = voiceNow(), A = tele?.t.glottalArea, F = tele?.t.glottalFlow, n = A?.length ?? 0;
    phase.current = (phase.current + dt / 1.8) % 1;
    const i = n ? Math.floor(phase.current * n) % n : 0, max = n ? Math.max(0.02, ...A!) : 0.02, min = n ? Math.min(...A!) : 0, a = n ? A![i] : 0;
    const R = Math.max(22, Math.min(h * 0.43, w * 0.2)), cx = R + 12, cy = h / 2, len = R * 1.3, open = Math.min(1, a / Math.max(0.12, max)) * R * 0.4, chink = Math.min(R * 0.06, (min / 0.05) * R * 0.08);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, 7);
    ctx.fillStyle = "#3b1016";
    ctx.fill();
    ctx.clip();
    for (const s of [-1, 1]) {
      const e = (o: number, k: number) => { ctx.beginPath(); ctx.moveTo(cx + s * o, cy - len / 2); ctx.quadraticCurveTo(cx + s * (open + o + chink), cy, cx + s * (chink * 0.8 + o), cy + len / 2); ctx.lineTo(cx + s * R * k, cy + len / 2); ctx.quadraticCurveTo(cx + s * R * (k + 0.35), cy, cx + s * R * k * 0.2, cy - len / 2); ctx.closePath(); };
      e(R * 0.16, 0.7);
      ctx.fillStyle = "#8a2f3a";
      ctx.fill();
      e(0, 0.34);
      ctx.fillStyle = "#ecd3c2";
      ctx.fill();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, 7);
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 3;
    ctx.stroke();
    const x0 = cx + R + 20, x1 = w - 12;
    if (x1 - x0 < 50) return;
    if (!n) return void text(ctx, "Make a sound to see them vibrate.", (x0 + x1) / 2, h / 2, { align: "center", size: 14 });
    const bh = (h - 46) / 2, band = (v: ArrayLike<number>, y: number, c: string, name: string) => {
      const lo = Math.min(...Array.from(v)), hi = Math.max(...Array.from(v));
      text(ctx, name, x1, y - 3, { align: "right", size: 12 });
      seg(ctx, x0, y + bh, x1, y + bh, C.line);
      line(ctx, Array.from(v, (q, j) => [x0 + ((x1 - x0) * j) / (n - 1), y + bh - ((q - lo) / Math.max(1e-9, hi - lo)) * (bh - 3)] as const), c, 1.7);
    };
    band(A!, 14, C.opal, "Opening");
    band(F!, 14 + bh + 16, C.amber, "Air flow");
    const px = x0 + ((x1 - x0) * i) / (n - 1);
    seg(ctx, px, 12, px, h - 14, C.opal, 1, [2, 3], 0.6);
    let k = 0;
    for (let j = 0; j < n; j++) if (A![j] > min + 0.002) k++;
    text(ctx, `Open ${Math.round((k / n) * 100)} % of each cycle`, x0, h - 2, { size: 12 });
  });
  return <canvas ref={ref} role="img" aria-label="The vocal folds from above, slowed down, with their opening and the air through them" />;
}

/** The last few seconds of sound, as light: time runs left, pitch runs up. */
export function Spectrogram() {
  const s = useRef<{ c: HTMLCanvasElement; bins: Float32Array<ArrayBuffer> | null; acc: number } | null>(null), H = 128, W = 420;
  const ref = useCanvas(({ ctx, w, h, dt }) => {
    if (!s.current) {
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      s.current = { c, bins: null, acc: 0 };
    }
    const q = s.current, g = q.c.getContext("2d", { willReadFrequently: false })!, an = engine.analyserFast;
    q.acc += dt;
    const n = Math.min(6, Math.floor(q.acc / 0.012));
    if (n) {
      q.acc = 0;
      g.globalCompositeOperation = "copy";
      g.drawImage(q.c, -n, 0);
      g.globalCompositeOperation = "source-over";
      const col = g.createImageData(n, H);
      if (an) {
        if (q.bins?.length !== an.frequencyBinCount) q.bins = new Float32Array(an.frequencyBinCount);
        an.getFloatFrequencyData(q.bins);
      }
      const hz = an ? engine.sampleRate / an.fftSize : 1, c = [0, 0, 0];
      for (let y = 0; y < H; y++) {
        const a = 60 * Math.pow(200, 1 - (y + 1) / H), b = 60 * Math.pow(200, 1 - y / H);
        let d = -120;
        if (an) for (let k = Math.max(1, Math.floor(a / hz)); k <= Math.min(q.bins!.length - 1, Math.max(Math.ceil(b / hz) - 1, Math.floor(a / hz))); k++) d = Math.max(d, q.bins![k]);
        const v = Math.min(1, Math.max(0, (d + 98) / 66));
        glowColour(v, c);
        for (let x = 0; x < n; x++) col.data.set([c[0] * 255, c[1] * 255, c[2] * 255, Math.min(255, v * 420)], (y * n + x) * 4);
      }
      g.putImageData(col, W - n, 0);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(q.c, 34, 4, w - 40, h - 10);
    for (const f of [100, 300, 1000, 3000, 10000]) {
      const y = 4 + (1 - Math.log(f / 60) / Math.log(200)) * (h - 10);
      seg(ctx, 30, y, 34, y, C.dim);
      text(ctx, f < 1000 ? String(f) : `${f / 1000}k`, 27, y + 4, { align: "right", size: 12 });
    }
    if (!useStore.getState().started) text(ctx, "The sound is drawn here as it happens.", w / 2, h / 2, { align: "center", size: 14 });
  });
  return <canvas ref={ref} role="img" aria-label="Spectrogram of the last few seconds" />;
}

const TUBE_NAME: Record<string, string> = { bronchusL: "Left bronchus", bronchusR: "Right bronchus", trachea: "Windpipe", beak: "Beak", pharynx: "Throat", oral: "Mouth", nasal: "Nose", trunk: "Trunk" };
const still = new Map<string, CreatureTelemetry>();
export function creatureNow(id: string): { t: CreatureTelemetry; live: boolean } {
  const l = engine.latestCreature?.t;
  if (l && l.id === id) return { t: l, live: true };
  const params = useStore.getState().cparams[id], key = id + JSON.stringify(params ?? {});
  if (!still.has(key)) {
    if (still.size > 40) still.clear();
    still.set(key, creaturePreview(id, params));
  }
  return { t: still.get(key)!, live: false };
}
export function Airway() {
  const ref = useCanvas(({ ctx, w, h, now }) => {
    const id = useStore.getState().creature, { t, live } = creatureNow(id), rows = Object.entries(t.tubes);
    if (!rows.length) {
      // the whale's click goes back through one organ, off the air sac, and forward through the other
      const y0 = h * 0.34, y1 = h * 0.72, L = 24, R = w - 24, li = live ? Math.min(1, Math.abs(t.source.lips ?? 0)) : 0, ju = live ? Math.min(1, Math.abs(t.source.junk ?? 0)) : 0;
      line(ctx, [[R, y0], [L + 30, y0], [L, (y0 + y1) / 2]], C.amber, 1.5 + 5 * li, { alpha: 0.5 + 0.5 * li, glow: li * 14 });
      line(ctx, [[L, (y0 + y1) / 2], [L + 30, y1], [R, y1]], C.cobalt, 1.5 + 5 * ju, { alpha: 0.5 + 0.5 * ju, glow: ju * 14 });
      text(ctx, "← back through the spermaceti organ", w / 2, y0 - 9, { align: "center" });
      text(ctx, "forward through the junk, out to sea →", w / 2, y1 + 20, { align: "center" });
      text(ctx, "air sac", L, (y0 + y1) / 2 - 12, { size: 12 });
      return;
    }
    const max = Math.max(...rows.flatMap(([, d]) => Array.from(d.areas, (a) => Math.sqrt(Math.max(0, a))))), lh = (h - 6) / rows.length;
    rows.forEach(([key, d], i) => {
      const y = 3 + lh * (i + 0.5), n = d.areas.length, L = 104, k = (w - L - 12) / n;
      text(ctx, TUBE_NAME[key] ?? key, 8, y + 4);
      const r = (j: number) => Math.max(1, (Math.sqrt(Math.max(0, d.areas[j])) / max) * (lh - 8) * 0.5);
      for (let j = 0; j < n; j++) {
        const v = live ? pressureLevel(d.rms[j] * 0.6) : 0.06 + 0.04 * Math.sin(now / 500 - j * 0.3);
        ctx.fillStyle = glow(v, 0.35 + 0.6 * v);
        ctx.fillRect(L + j * k, y - r(j), k + 0.6, 2 * r(j));
      }
      for (const s of [-1, 1]) line(ctx, Array.from({ length: n }, (_, j) => [L + (j + 0.5) * k, y + s * r(j)] as const), C.opal, 1.3);
    });
  });
  return <canvas ref={ref} role="img" aria-label="The animal's airways unrolled, lit by the pressure of the sound in them" />;
}
export { NOTE };
