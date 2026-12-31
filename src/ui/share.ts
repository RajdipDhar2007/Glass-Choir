/** A link that holds what is on the page: the words, the tune, the beat. Nothing is sent anywhere. */
import { engine } from "../audio/AudioEngine.ts";
import { ROOMS, type Room } from "../audio/room.ts";
import { useChoir } from "../choir/choir.ts";
import { isOwn } from "../song/own.ts";
import { isLatin, TUNES } from "../song/tunes.ts";
import { useSing } from "../voice/singing.ts";
import { useSpeech } from "../voice/speech.ts";
import { useStore, type Mode } from "../voice/store.ts";
import { creatureById, formatBeat, parseBeat, type Lang } from "../wasm/engine.ts";

export const MODES: readonly Mode[] = ["play", "speak", "sing", "choir", "bestiary", "beatbox"];
const TAG = "#s=";

export const pack = (o: unknown): string => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function unpack(s: string): Record<string, unknown> | null {
  try {
    const o = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))) as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function shareLink(): string {
  const st = useStore.getState(), g = useSing.getState(), m = st.mode;
  // a song the player brought stays on their device: neither its tune nor its words go in a link
  const song = { ...(isOwn(g.tune) ? {} : { w: g.lyrics.slice(0, 1200), t: g.tune }), l: g.lang, d: g.dialect, s: g.tempo, k: g.key };
  const o: Record<string, unknown> = { m, b: [st.body.female, st.body.child].map((x) => Math.round(x * 100) / 100), r: engine.room };
  if (m === "sing") Object.assign(o, song);
  if (m === "choir") Object.assign(o, song, { y: useChoir.getState().style });
  if (m === "speak") Object.assign(o, { w: useSpeech.getState().text.slice(0, 1200), i: useSpeech.getState().ipa, v: useSpeech.getState().rate, l: g.lang, d: g.dialect });
  if (m === "bestiary") o.c = st.creature;
  if (m === "beatbox") Object.assign(o, { p: formatBeat(st.beat.steps), q: st.beat.bpm, g: st.beat.swing });
  return `${location.origin}${location.pathname}${TAG}${pack(o)}`;
}

/** Puts a shared link's contents on the page. Everything in it is checked: a link can come from anyone. */
export function openShared(hash = location.hash): boolean {
  const o = hash.startsWith(TAG) ? unpack(hash.slice(TAG.length)) : null;
  if (!o || !MODES.includes(o.m as Mode)) return false;
  const m = o.m as Mode, st = useStore.getState(), g = useSing.getState(), num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && v >= lo && v <= hi ? v : null), words = typeof o.w === "string" ? o.w.slice(0, 1200) : null;
  const b = Array.isArray(o.b) ? o.b.map((v) => num(v, 0, 1)) : [];
  if (b.length === 2 && b[0] !== null && b[1] !== null) st.setBody({ female: b[0], child: b[1] });
  if (typeof o.r === "string" && Object.hasOwn(ROOMS, o.r)) engine.setRoom(o.r as Room);
  if (typeof o.l === "string" && isLatin(o.l as Lang)) g.setLang(o.l as Lang);
  if (o.d === "neutro" || o.d === "rioplatense" || o.d === "castellano") g.setDialect(o.d);
  if (m === "sing" || m === "choir") {
    if (words !== null) g.setLyrics(words);
    if (TUNES.some((t) => t.id === o.t)) g.setTune(o.t as string);
    const s = num(o.s, 0.5, 1.5), k = num(o.k, -12, 12);
    if (s !== null) g.setTempo(s);
    if (k !== null) g.setKey(Math.round(k));
    if (o.y === "hymn" || o.y === "hum" || o.y === "round") useChoir.getState().setStyle(o.y);
  }
  if (m === "speak" && words !== null) useSpeech.getState().edit({ text: words, ipa: o.i === true, rate: num(o.v, 0.5, 1.8) ?? 1 });
  if (m === "bestiary" && typeof o.c === "string" && creatureById(o.c)) st.setCreature(o.c);
  if (m === "beatbox") {
    const steps = typeof o.p === "string" ? parseBeat(o.p.slice(0, 400)) : [];
    if (steps.length) st.setBeatSteps(steps);
    st.setBeatTempo({ bpm: num(o.q, 60, 240) ?? 100, swing: num(o.g, 0, 0.6) ?? 0 });
  }
  st.setMode(m);
  return true;
}
