/**
 * A tune and its words, harmonised for four voices. The melody (soprano) is given; the key is found
 * from its notes, a chord is chosen for every couple of beats by dynamic programming (does it hold
 * the melody's notes, does it follow well from the last one), and the alto, tenor and bass are
 * voiced by a second one that keeps each part in its range, moving little, never crossing, and out
 * of parallel fifths and octaves. "Hum" holds those chords on "oo"; a round gives everyone the
 * melody, entering at whichever distance clashes least.
 */
import type { SungNote, Syllable } from "../wasm/types.ts";

export type Style = "hymn" | "hum" | "round";
export interface Key { tonic: number; minor: boolean }
export interface Chord { root: number; pcs: number[]; name: string }
export interface PartLine { notes: SungNote[]; /** beats of rest before the first note */ lead: number }
export interface Arrangement { key: Key; chords: { chord: Chord; beat: number; beats: number }[]; parts: PartLine[]; /** a round: beats between entries */ entry: number }

/** lowest and highest note each part is asked for, and where it is happiest */
export const RANGES: readonly [number, number, number][] = [[59, 80, 69], [54, 73, 62], [47, 67, 57], [39, 60, 48]];
const NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const mod = (n: number) => ((n % 12) + 12) % 12;
export const keyName = (k: Key) => `${NAMES[k.tonic]} ${k.minor ? "minor" : "major"}`;

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** The key whose profile the melody's note lengths fit best (Krumhansl and Kessler's profiles). */
export function findKey(notes: readonly { midi: number; beats: number }[]): Key {
  const h = new Array<number>(12).fill(0);
  notes.forEach((n, i) => (h[mod(n.midi)] += n.beats * (i === notes.length - 1 ? 2.2 : i === 0 ? 1.3 : 1)));
  const corr = (p: number[], t: number) => {
    const mh = h.reduce((a, b) => a + b) / 12, mp = p.reduce((a, b) => a + b) / 12;
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < 12; i++) {
      const x = h[mod(i + t)] - mh, y = p[i] - mp;
      a += x * y;
      b += x * x;
      c += y * y;
    }
    return a / (Math.sqrt(b * c) || 1);
  };
  let best: Key = { tonic: 0, minor: false }, s = -Infinity;
  for (let t = 0; t < 12; t++) for (const minor of [false, true]) {
    // the last note is nearly always home
    const v = corr(minor ? MINOR : MAJOR, t) + (notes.length && mod(notes[notes.length - 1].midi) === t ? 0.12 : 0);
    if (v > s) (s = v), (best = { tonic: t, minor });
  }
  return best;
}

interface Degree { at: number; third: number; fifth: number; cost: number; fn: "T" | "S" | "D"; n: string }
const DEG_MAJOR: Degree[] = [
  { at: 0, third: 4, fifth: 7, cost: 0, fn: "T", n: "I" }, { at: 2, third: 3, fifth: 7, cost: 0.35, fn: "S", n: "ii" }, { at: 4, third: 3, fifth: 7, cost: 0.9, fn: "T", n: "iii" },
  { at: 5, third: 4, fifth: 7, cost: 0.1, fn: "S", n: "IV" }, { at: 7, third: 4, fifth: 7, cost: 0.05, fn: "D", n: "V" }, { at: 9, third: 3, fifth: 7, cost: 0.25, fn: "T", n: "vi" },
];
const DEG_MINOR: Degree[] = [
  { at: 0, third: 3, fifth: 7, cost: 0, fn: "T", n: "i" }, { at: 3, third: 4, fifth: 7, cost: 0.35, fn: "T", n: "III" }, { at: 5, third: 3, fifth: 7, cost: 0.1, fn: "S", n: "iv" },
  { at: 7, third: 4, fifth: 7, cost: 0.15, fn: "D", n: "V" }, { at: 7, third: 3, fifth: 7, cost: 0.5, fn: "D", n: "v" }, { at: 8, third: 4, fifth: 7, cost: 0.2, fn: "S", n: "VI" }, { at: 10, third: 4, fifth: 7, cost: 0.4, fn: "D", n: "VII" },
];

interface Slot { from: number; to: number; beat: number; beats: number; phraseEnd: boolean }
/** The melody cut into spans that share a chord: about two beats, and a new one at each phrase. */
export function slots(notes: readonly SungNote[], span = 2): Slot[] {
  const out: Slot[] = [];
  let beat = 0, from = 0, len = 0;
  notes.forEach((n, i) => {
    len += n.beats;
    const next = notes[i + 1];
    if (!next || n.syl.phraseEnd || len + next.beats > span + 1e-6 || len >= span - 1e-6) {
      out.push({ from, to: i + 1, beat, beats: len, phraseEnd: !next || !!n.syl.phraseEnd });
      beat += len;
      from = i + 1;
      len = 0;
    }
  });
  return out;
}

const MOVE: Record<string, number> = { TT: 0.3, TS: 0, TD: 0.05, SD: -0.15, ST: 0.12, SS: 0.35, DT: -0.35, DS: 0.6, DD: 0.3 };

function chooseChords(notes: readonly SungNote[], sl: readonly Slot[], key: Key): Chord[] {
  const degs = key.minor ? DEG_MINOR : DEG_MAJOR, last = sl.length - 1;
  const local = (s: Slot, d: Degree, i: number) => {
    let c = d.cost;
    for (let k = s.from; k < s.to; k++) {
      const p = mod(notes[k].midi - key.tonic - d.at), w = notes[k].beats * (k === s.from ? 1.6 : 1) * 1.5;
      c += p === 0 || p === d.third || p === d.fifth ? 0 : p === 10 || p === 11 ? w * 0.75 : w;
    }
    if (i === 0 && d.at !== 0) c += 0.5;
    if (i === last && d.at !== 0) c += 4;
    if (s.phraseEnd && i !== last) c += d.at === 0 ? 0 : d.fn === "D" ? 0.05 : 0.5;
    return c;
  };
  let cost = degs.map((d) => local(sl[0], d, 0));
  const back: number[][] = [];
  for (let i = 1; i < sl.length; i++) {
    const b: number[] = [];
    cost = degs.map((d, j) => {
      let m = Infinity;
      degs.forEach((e, k) => {
        const v = cost[k] + (j === k ? 0.42 : MOVE[e.fn + d.fn]) + (i === last && e.fn === "D" ? -0.6 : 0);
        if (v < m) (m = v), (b[j] = k);
      });
      return m + local(sl[i], d, i);
    });
    back.push(b);
  }
  let j = cost.indexOf(Math.min(...cost));
  const path = [j];
  for (let i = back.length - 1; i >= 0; i--) path.unshift((j = back[i][j]));
  return path.map((k) => {
    const d = degs[k], root = mod(key.tonic + d.at);
    return { root, pcs: [root, mod(root + d.third), mod(root + d.fifth)], name: NAMES[root] + (d.third === 3 ? "m" : "") };
  });
}

type Voicing = [number, number, number];
function voicings(ch: Chord, top: number): { v: Voicing; cost: number }[] {
  const tones = (r: number) => {
    const out: number[] = [];
    for (let m = RANGES[r][0]; m <= RANGES[r][1]; m++) if (ch.pcs.includes(mod(m))) out.push(m);
    return out;
  };
  const out: { v: Voicing; cost: number }[] = [];
  for (const b of tones(3)) {
    const inv = ch.pcs.indexOf(mod(b));
    if (inv === 2) continue;
    for (const t of tones(2)) {
      if (t < b || t - b > 19) continue;
      for (const a of tones(1)) {
        if (a < t || a - t > 12 || a > top || top - a > 14) continue;
        const have = new Set([mod(a), mod(t), mod(b), mod(top)]);
        const third = ch.pcs[1], thirds = [a, t, b, top].filter((n) => mod(n) === third).length;
        let c = inv === 1 ? 0.9 : 0;
        if (!have.has(ch.pcs[0])) c += 5;
        if (!thirds) c += 3;
        if (!have.has(ch.pcs[2])) c += 0.5;
        if (thirds > 1) c += 0.8 * (thirds - 1);
        if (a === t || t === b || a === top) c += 0.7;
        c += Math.abs(a - RANGES[1][2]) * 0.05 + Math.abs(t - RANGES[2][2]) * 0.05 + Math.abs(b - RANGES[3][2]) * 0.035;
        out.push({ v: [a, t, b], cost: c });
      }
    }
  }
  return out;
}

function voice(chords: readonly Chord[], sl: readonly Slot[], notes: readonly SungNote[]): Voicing[] {
  const top = sl.map((s) => Math.min(...notes.slice(s.from, s.to).map((n) => n.midi)));
  const opts = chords.map((c, i) => {
    const o = voicings(c, top[i]);
    // a melody dipping under the alto's floor: let the parts follow it down
    return o.length ? o : [{ v: [top[i], Math.min(top[i], 55), 48].map((n, k) => nearest(n, c.pcs, k)) as Voicing, cost: 6 }];
  });
  let cost = opts[0].map((o) => o.cost);
  const back: number[][] = [];
  for (let i = 1; i < opts.length; i++) {
    const b: number[] = [], s0 = notes[sl[i - 1].to - 1].midi, s1 = notes[sl[i].from].midi, same = chords[i].name === chords[i - 1].name;
    cost = opts[i].map((o, j) => {
      let m = Infinity;
      opts[i - 1].forEach((p, k) => {
        const x = [s0, ...p.v], y = [s1, ...o.v];
        let c = cost[k];
        for (let q = 1; q < 4; q++) {
          const d = Math.abs(y[q] - x[q]);
          c += d * (q === 3 ? 0.07 : 0.16) + (d > 7 ? 1 : 0) + (d === 6 ? 0.4 : 0);
        }
        if (!same) for (let q = 0; q < 4; q++) for (let r = q + 1; r < 4; r++) {
          const g = mod(x[q] - x[r]), h = mod(y[q] - y[r]);
          if (g === h && (g === 0 || g === 7) && y[q] !== x[q] && y[r] !== x[r] && Math.sign(y[q] - x[q]) === Math.sign(y[r] - x[r])) c += 2.2;
        }
        if (c < m) (m = c), (b[j] = k);
      });
      return m + o.cost;
    });
    back.push(b);
  }
  let j = cost.indexOf(Math.min(...cost));
  const path = [j];
  for (let i = back.length - 1; i >= 0; i--) path.unshift((j = back[i][j]));
  return path.map((k, i) => opts[i][k].v);
}
function nearest(n: number, pcs: readonly number[], k: number): number {
  for (let d = 0; d < 7; d++) for (const m of [n - d, n + d]) if (pcs.includes(mod(m)) && (k || m <= n)) return m;
  return n;
}

/** Semitones to move a melody so a soprano is comfortable. */
export function sopranoShift(notes: readonly { midi: number; beats: number }[]): number {
  const m = notes.map((n) => n.midi), lo = Math.min(...m), hi = Math.max(...m), mean = notes.reduce((a, n) => a + n.midi * n.beats, 0) / notes.reduce((a, n) => a + n.beats, 0);
  let s = Math.round(68 - mean);
  if (hi + s > RANGES[0][1]) s = RANGES[0][1] - hi;
  if (lo + s < 57) s = Math.min(RANGES[0][1] - hi, 57 - lo);
  return s;
}

const ROUGH = [0, 2, 1, 0.15, 0, 0.35, 1.3, 0, 0.2, 0.1, 0.8, 1.6];
/** How much a melody clashes with itself `by` beats later. */
export function clash(notes: readonly { midi: number; beats: number }[], by: number): number {
  const at = (b: number) => {
    let t = 0;
    for (const n of notes) if (b < (t += n.beats)) return n.midi;
    return null;
  };
  const total = notes.reduce((a, n) => a + n.beats, 0);
  let c = 0, k = 0;
  for (let b = by; b < total; b += 0.5) {
    const x = at(b), y = at(b - by);
    if (x === null || y === null) continue;
    c += ROUGH[mod(Math.abs(x - y))] * (b % 1 ? 0.6 : 1);
    k++;
  }
  return k ? c / k : 9;
}

/**
 * Four parts, top down. `oo`: the syllable hummed parts hold. The melody arrives already at the
 * pitch the soprano sings it.
 */
export function arrange(melody: readonly SungNote[], style: Style, oo: Syllable): Arrangement {
  const key = findKey(melody), sl = slots(melody), chords = chooseChords(melody, sl, key), named = sl.map((s, i) => ({ chord: chords[i], beat: s.beat, beats: s.beats }));
  if (style === "round") {
    const total = melody.reduce((a, n) => a + n.beats, 0);
    let entry = 4, best = Infinity;
    for (let by = 2; by <= Math.min(16, Math.max(2, total * 0.6)); by++) {
      const c = clash(melody, by) + (by < 4 ? 0.25 : 0) + (by % 2 ? 0.12 : 0) + by * 0.008;
      if (c < best) (best = c), (entry = by);
    }
    const oct = [0, 0, -12, -12];
    return { key, chords: named, entry, parts: oct.map((o, i) => ({ lead: i * entry, notes: melody.map((n) => ({ ...n, midi: n.midi + o })) })) };
  }
  const v = voice(chords, sl, melody);
  const parts: PartLine[] = [{ lead: 0, notes: melody.map((n) => ({ ...n })) }];
  for (let p = 0; p < 3; p++) {
    const notes: SungNote[] = [];
    sl.forEach((s, i) => {
      if (style === "hum") {
        const start = i === 0 || sl[i - 1].phraseEnd;
        notes.push({ midi: v[i][p], beats: s.beats, syl: start ? { ...oo, phraseEnd: s.phraseEnd } : { text: "~", onset: [], nucleus: oo.nucleus, coda: [], melisma: true, wordEnd: true, phraseEnd: s.phraseEnd } });
      } else for (let k = s.from; k < s.to; k++) notes.push({ midi: v[i][p], beats: melody[k].beats, syl: melody[k].syl });
    });
    parts.push({ lead: 0, notes });
  }
  return { key, chords: named, parts, entry: 0 };
}
