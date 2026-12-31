/** Songs the player brought: a tune from their own file and their own words, kept in this browser and nowhere else. */
import { create } from "zustand";
import type { Lang } from "../wasm/engine.ts";
import type { Line } from "./midi-file.ts";
import { isLatin, TUNES, type Note, type Tune } from "./tunes.ts";

const KEPT = "glass-choir-own-songs", MOST = 40;
export const isOwn = (id: string): boolean => id.startsWith("own:");
export type OwnSong = Tune & { lang: Lang; lyrics: string; rests: number[] };

/** Phrases for a tune no words have cut yet: at its rests, and at a long note when none comes. */
export function phrasesOf(notes: readonly Note[], rests: readonly number[]): Note[][] {
  const out: Note[][] = [];
  let cur: Note[] = [];
  notes.forEach((n, i) => {
    cur.push(n);
    if (notes[i + 1]?.[2]) return;
    const rest = rests[i] ?? 0;
    if (i === notes.length - 1 || (cur.length >= 4 && rest >= 0.5) || (cur.length >= 9 && (rest >= 0.25 || n[1] >= 1.5)) || cur.length >= 16) (out.push(cur), (cur = []));
  });
  return out;
}

export function ownSong(line: Pick<Line, "notes" | "rests" | "bpm">, name: string, lang: Lang, lyrics: string, by?: string): OwnSong {
  return { id: `own:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, name, lang, lyrics, bpm: line.bpm, rests: line.rests, octave: { male: -1, female: 0, child: 0 }, phrases: phrasesOf(line.notes, line.rests), ...(by ? { by } : {}) };
}

const num = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && v >= lo && v <= hi;
function sound(s: unknown): s is OwnSong {
  const o = s as OwnSong;
  return !!o && typeof o.id === "string" && isOwn(o.id) && typeof o.name === "string" && typeof o.lyrics === "string" && isLatin(o.lang) && num(o.bpm, 20, 400) && Array.isArray(o.rests) && Array.isArray(o.phrases) && o.phrases.length > 0
    && o.phrases.every((p) => Array.isArray(p) && p.length > 0 && p.every((n) => Array.isArray(n) && num(n[0], 0, 127) && num(n[1], 0.001, 1000)))
    && o.rests.length === o.phrases.reduce((n, p) => n + p.length, 0);
}
function kept(): OwnSong[] {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? "[]") as unknown;
    return Array.isArray(k) ? k.filter(sound).map((s) => ({ ...s, octave: { male: -1, female: 0, child: 0 } })) : [];
  } catch {
    return [];
  }
}

export const useOwn = create<{ songs: OwnSong[] }>(() => ({ songs: kept() }));

/** Keeps the songs; false when the browser won't (private window, no room): they then last until the page closes. */
function put(songs: OwnSong[]): boolean {
  useOwn.setState({ songs });
  try {
    localStorage.setItem(KEPT, JSON.stringify(songs));
    return true;
  } catch {
    return false;
  }
}
export const roomForMore = (): boolean => useOwn.getState().songs.length < MOST;
/** Adds a song, in the place of `old` when it is a changed one. */
export const keepSong = (s: OwnSong, old?: string): boolean => {
  const all = useOwn.getState().songs, i = all.findIndex((x) => x.id === old);
  return put(i < 0 ? [...all, s] : all.map((x, k) => (k === i ? s : x)));
};
export const dropSong = (id: string): boolean => put(useOwn.getState().songs.filter((s) => s.id !== id));

/** Any tune by its id: the songbook's, or the player's own. */
export const findTune = (id: unknown): Tune | undefined => TUNES.find((t) => t.id === id) ?? useOwn.getState().songs.find((t) => t.id === id);
export const everyTune = (): readonly Tune[] => [...TUNES, ...useOwn.getState().songs];
