/**
 * A tune out of a MIDI file (.mid, .midi, .kar), read here on the device: each instrument's single
 * line of notes, which of them is most likely the melody, and the words when the file carries them.
 */
import type { Note } from "./tunes.ts";

export interface Line {
  name: string;
  /** what is sung: onset to onset, a rest given to the note before it */
  notes: Note[];
  /** the silence after each note, in beats, as the file has it: where a singer would breathe */
  rests: number[];
  bpm: number;
  /** the file's words, if they are sung to this line */
  words: string | null;
}
export interface TuneFile { title: string | null; lines: Line[]; words: string | null }

interface Struck { t: number; end: number; midi: number }
interface Word { t: number; text: string }

const MOST_NOTES = 1500, LEAD = /vocal|voice|melod|lead|sing|sung|solo|vox|choir|soprano/i;
const bad = (why: string) => new Error(why);

function text(b: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

/** Reads the file; throws an Error whose message can be shown. */
export function readTuneFile(bytes: Uint8Array): TuneFile {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // some files wrap the MIDI in a RIFF: look for its header near the start
  let at = -1;
  for (let i = 0; i < Math.min(64, bytes.length - 14); i++) if (d.getUint32(i) === 0x4d546864) { at = i; break; }
  if (at < 0) throw bad("That isn’t a MIDI file. Choose one ending in .mid, .midi or .kar.");
  const format = d.getUint16(at + 8), division = d.getInt16(at + 12);
  if (format > 1) throw bad("This kind of MIDI file holds separate patterns, not one song. Save it as a normal MIDI file and try again.");
  if (!division) throw bad("This MIDI file is damaged: it doesn’t say how long a beat is.");
  at += 8 + d.getUint32(at + 4);

  const tempos: { tick: number; us: number }[] = [], parts = new Map<string, { track: number; channel: number; notes: { a: number; b: number; midi: number }[] }>();
  const names: string[] = [], sung: { tick: number; text: string }[][] = [], typed: { tick: number; text: string }[][] = [];
  let title: string | null = null;
  for (let track = 0; at + 8 <= bytes.length; track++) {
    const id = d.getUint32(at), stop = Math.min(bytes.length, at + 8 + d.getUint32(at + 4));
    let p = at + 8, tick = 0, status = 0;
    at = stop;
    if (id !== 0x4d54726b) continue;
    const vary = () => {
      let v = 0;
      for (let k = 0; k < 4 && p < stop; k++) {
        const b = bytes[p++];
        v = (v << 7) | (b & 127);
        if (b < 128) break;
      }
      return v;
    };
    const held = new Map<number, number[]>();
    const note = (channel: number, midi: number, a: number, b: number) => {
      const key = `${track}/${channel}`;
      if (!parts.has(key)) parts.set(key, { track, channel, notes: [] });
      parts.get(key)!.notes.push({ a, b, midi });
    };
    while (p < stop) {
      tick += vary();
      if (p >= stop) break;
      if (bytes[p] >= 128) status = bytes[p++];
      if (status === 0xff) {
        const kind = bytes[p++], n = vary(), v = bytes.subarray(p, Math.min(stop, p + n));
        p += n;
        if (kind === 0x2f) break;
        if (kind === 0x51 && v.length === 3) tempos.push({ tick, us: (v[0] << 16) | (v[1] << 8) | v[2] });
        else if (kind === 3) names[track] = text(v).replace(/\0/g, "").replace(/^\\new\b/, "").replace(/^[:\s]+|[:\s]+$/g, "");
        else if (kind === 5) (sung[track] ??= []).push({ tick, text: text(v) });
        else if (kind === 1) {
          const s = text(v);
          if (/^@T/.test(s)) title ??= s.slice(2).trim() || null;
          else if (!s.startsWith("@")) (typed[track] ??= []).push({ tick, text: s });
        }
        status = 0;
      } else if (status === 0xf0 || status === 0xf7) {
        p += vary();
        status = 0;
      } else if (status >= 0x80 && status < 0xf0) {
        const kind = status & 0xf0, channel = status & 15, x = bytes[p++], y = kind === 0xc0 || kind === 0xd0 ? 0 : bytes[p++];
        if (kind !== 0x80 && kind !== 0x90) continue;
        const key = channel * 128 + (x & 127), from = held.get(key) ?? [];
        if (kind === 0x90 && y > 0) held.set(key, [...from, tick]);
        else if (from.length) (note(channel, x & 127, from.shift()!, tick), held.set(key, from));
      } else throw bad("This MIDI file is damaged and can’t be read.");
    }
    // a note never let go ends with its track
    for (const [key, from] of held) for (const a of from) note(key >> 7, key & 127, a, tick);
  }

  // ticks to seconds through every change of tempo
  tempos.sort((a, b) => a.tick - b.tick);
  const map: { tick: number; s: number; per: number }[] = [];
  if (division < 0) map.push({ tick: 0, s: 0, per: 1 / (-(division >> 8) * (division & 255)) });
  else {
    map.push({ tick: 0, s: 0, per: 0.5 / division });
    for (const t of tempos) {
      const m = map[map.length - 1], next = { tick: t.tick, s: m.s + (t.tick - m.tick) * m.per, per: Math.max(1, t.us) / 1e6 / division };
      if (t.tick === m.tick) map[map.length - 1] = next;
      else map.push(next);
    }
  }
  const spot = (tick: number) => {
    let lo = 0, hi = map.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (map[m].tick <= tick) lo = m; else hi = m - 1; }
    return map[lo];
  };
  const sec = (tick: number) => { const m = spot(tick); return m.s + (tick - m.tick) * m.per; };

  // karaoke files write the words as plain text; a few stray texts are only remarks
  // each track's words are a verse of their own: the first one is taken
  const events = sung.find((e) => e?.length >= 4) ?? typed.find((e) => e?.length >= 12) ?? [];
  events.sort((a, b) => a.tick - b.tick);
  const words: Word[] = events.map((e) => ({ t: sec(e.tick), text: e.text }));

  const found = [...parts.values()].filter((p) => p.channel !== 9).flatMap((p) => {
    const struck = p.notes.map((n) => ({ t: sec(n.a), end: Math.max(sec(n.b), sec(n.a) + 0.02), midi: n.midi })).sort((a, b) => a.t - b.t || b.midi - a.midi);
    const top = skyline(struck);
    if (top.length < 4) return [];
    const bpm = division < 0 ? 120 : 60 / (spot(p.notes.reduce((m, n) => Math.min(m, n.a), Infinity)).per * division);
    const hits = onNotes(top, words), fit = words.length ? hits.filter((h) => h >= 0).length / words.length : 0;
    const name = names[p.track] || `Part ${p.track + 1}`;
    const centre = top.map((n) => n.midi).sort((a, b) => a - b)[top.length >> 1];
    // one note at a time, a singer's range, a telling name, and above all words that fall on its notes
    const score = 2 * (top.length / struck.length) + (LEAD.test(name) ? 1.5 : 0) + (centre >= 55 && centre <= 80 ? 1 : 0) + Math.min(1, top.length / 60) + (fit > 0.7 ? 4 * fit : 0);
    return [{ score, name, line: toLine(name, top, Math.min(220, Math.max(40, bpm || 120)), fit > 0.7 ? words : null, hits) }];
  });
  if (!found.length) throw bad("There is no melody in this file: it needs at least four notes that aren’t drums.");
  found.sort((a, b) => b.score - a.score);
  // scores often write a part twice, once to be heard and once to be printed
  const tunes = new Set<string>(), lines = found.map((f) => f.line).filter((l) => { const k = JSON.stringify(l.notes.map((n) => [n[0], n[1]])); return !tunes.has(k) && tunes.add(k); }).slice(0, 12), seen = new Map<string, number>();
  for (const l of lines) {
    const n = (seen.get(l.name) ?? 0) + 1;
    seen.set(l.name, n);
    if (n > 1) l.name += ` (${n})`;
  }
  return { title, lines, words: words.length ? wordsText(words) : null };
}

/** One note at a time: the top of every chord, and no accompaniment from under a held note. */
function skyline(struck: Struck[]): Struck[] {
  const out: Struck[] = [];
  for (const n of struck) {
    const last = out[out.length - 1];
    if (last && n.t - last.t < 0.035) {
      if (n.midi > last.midi) out[out.length - 1] = { ...n, t: last.t };
      continue;
    }
    if (last && n.midi < last.midi && last.end - n.t > 0.4 * (last.end - last.t)) continue;
    if (last && last.end > n.t) last.end = n.t;
    out.push({ ...n });
  }
  return out;
}

/** the note each word is sung on, by when they fall (−1: none) */
function onNotes(notes: Struck[], words: Word[]): number[] {
  let k = 0;
  return words.map((w) => {
    while (k + 1 < notes.length && Math.abs(notes[k + 1].t - w.t) <= Math.abs(notes[k].t - w.t)) k++;
    return Math.abs(notes[k].t - w.t) < 0.13 ? k : -1;
  });
}

function toLine(name: string, top: Struck[], bpm: number, words: Word[] | null, hits: number[]): Line {
  const beat = 60 / bpm;
  let sings: (n: number) => boolean = () => true;
  if (words) {
    const on = new Set(hits);
    sings = (n) => on.has(n);
    // what is played with no words, before the singing or after a rest, isn't sung
    let going = false;
    const kept: number[] = [];
    top.forEach((n, i) => {
      if (sings(i)) going = true;
      else if (i > 0 && n.t - top[i - 1].end > 0.4 * beat) going = false;
      if (going) kept.push(i);
    });
    const first = kept.map((i) => on.has(i));
    top = kept.map((i) => top[i]);
    sings = (n) => first[n];
  }
  top = top.slice(0, MOST_NOTES);
  // whole octaves, to where the singers' voices lie
  const all = top.map((n) => n.midi), mid = (Math.min(...all) + Math.max(...all)) / 2, up = 12 * Math.round((66 - mid) / 12);
  const at = (t: number) => Math.round((t / beat) * 1000) / 1000;
  const notes: Note[] = [], rests: number[] = [];
  top.forEach((n, i) => {
    const next = top[i + 1], rest = next ? Math.max(0, at(next.t) - at(n.end)) : 2;
    let beats = Math.max(0.05, next ? at(next.t) - at(n.t) : at(n.end) - at(n.t) + 1);
    // an instrumental break isn't held: whole beats go, so what follows still falls on the beat
    if (next && rest > 2) beats = Math.max(0.05, beats - Math.ceil(rest - 2));
    beats = Math.round(beats * 1000) / 1000;
    notes.push(sings(i) || !i ? [n.midi + up, beats] : [n.midi + up, beats, 1]);
    rests.push(Math.round(rest * 1000) / 1000);
  });
  return { name, notes, rests, bpm: Math.round(bpm * 100) / 100, words: words && wordsText(words) };
}

/** The file's syllables as lines of words: "/" and "\" (karaoke) or line ends begin a new line, "-" joins. */
function wordsText(words: Word[]): string {
  const spaced = words.filter((w) => /^ | $/.test(w.text.replace(/[\r\n]/g, ""))).length > words.length / 5;
  let out = "";
  words.forEach((w, i) => {
    let s = w.text.replace(/\0/g, "").replace(/\r\n?/g, "\n").replace(/^[/\\]/, "\n");
    if (/-\s*$/.test(s)) s = s.replace(/-\s*$/, "");
    else if (!spaced) s += " ";
    // no line ends in the file: a long wait is one
    if (i && w.t - words[i - 1].t > 2.2 && !/\n\s*$/.test(out) && !s.startsWith("\n")) out += "\n";
    out += s;
  });
  return out.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}
