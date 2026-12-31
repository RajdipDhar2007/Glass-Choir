/**
 * Anyone's words onto a tune: the lyrics' lines go onto the tune's phrases in turn (round the
 * tune again if there are more lines), and each line is fitted to its phrase's notes without
 * changing the phrase's length in beats:
 *  - more syllables than notes: the longest note splits in two (same pitch) until there are enough
 *  - fewer: each syllable takes a run of notes, its vowel held from one pitch to the next (a
 *    melisma, as "-" does in Sing), the extra notes going to the line's last syllables; with less
 *    than half a note's worth of syllables, the shortest neighbouring notes merge first
 * A line too long for one phrase splits at a word end; a line of a word or two joins the next.
 */
import type { Syllable, SungNote } from "../wasm/types.ts";
import type { Note, Tune } from "./tunes.ts";

/** the tune's typical phrase, in notes: the line length the lyrics are cut to */
export function phraseSize(tune: Tune): number {
  return Math.max(1, Math.round(tune.phrases.reduce((n, p) => n + p.length, 0) / tune.phrases.length));
}

/** The lyrics' syllables in lines of about `size` (as indices into `syls`). */
export function lines(syls: Syllable[], size: number): number[][] {
  const raw: number[][] = [];
  let cur: number[] = [];
  for (let i = 0; i < syls.length; i++) {
    cur.push(i);
    if (syls[i].phraseEnd) {
      raw.push(cur);
      cur = [];
    }
  }
  if (cur.length) raw.push(cur);
  const short = (p: number[]) => p.length < size / 3;
  const fits = (a: number[], b: number[]) => a.length + b.length <= 1.5 * size;
  // "Oh, yeah, baby": a line of a word or two joins the next one (the last joins the one before)
  const merged: number[][] = [];
  for (const p of raw) {
    const prev = merged[merged.length - 1];
    if (prev && short(prev) && fits(prev, p)) prev.push(...p);
    else merged.push([...p]);
  }
  if (merged.length > 1) {
    const last = merged[merged.length - 1], prev = merged[merged.length - 2];
    if (short(last) && fits(prev, last)) prev.push(...merged.pop()!);
  }
  // a long line: cut at the word ends nearest equal parts (never before a held vowel)
  const out: number[][] = [];
  for (const p of merged) {
    if (p.length <= 1.5 * size) {
      out.push(p);
      continue;
    }
    const k = Math.ceil(p.length / size);
    let start = 0;
    for (let c = 1; c < k; c++) {
      const target = Math.round((c * p.length) / k);
      let cut = -1;
      for (let i = start + 1; i < p.length; i++) if (syls[p[i - 1]].wordEnd && !syls[p[i]].melisma && (cut < 0 || Math.abs(i - target) < Math.abs(cut - target))) cut = i;
      if (cut < 0) break;
      out.push(p.slice(start, cut));
      start = cut;
    }
    out.push(p.slice(start));
  }
  return out;
}

/**
 * One line onto one phrase's notes (see the file's comment). The last note ends the phrase, and
 * only it. `from[k]` is the line's syllable note k sings (a held vowel: the syllable it holds).
 */
export function fitLine(line: Syllable[], phrase: readonly Note[]): { notes: SungNote[]; from: number[] } {
  const n = line.length;
  if (!n) return { notes: [], from: [] };
  const notes = phrase.map(([midi, beats]) => ({ midi, beats }));
  while (notes.length < n) {
    let k = 0;
    for (let i = 1; i < notes.length; i++) if (notes[i].beats > notes[k].beats) k = i;
    const half = notes[k].beats / 2;
    notes.splice(k, 1, { midi: notes[k].midi, beats: half }, { midi: notes[k].midi, beats: half });
  }
  // merge the shortest neighbours, keeping the first's pitch (the phrase's last note keeps its own)
  while (notes.length > 2 * n) {
    let k = 0;
    const last = notes.length > 2 ? notes.length - 2 : notes.length - 1;
    for (let i = 1; i < last; i++) if (notes[i].beats + notes[i + 1].beats < notes[k].beats + notes[k + 1].beats) k = i;
    notes.splice(k, 2, { midi: notes[k].midi, beats: notes[k].beats + notes[k + 1].beats });
  }
  const m = notes.length;
  // note j sings syllable at(j); counted from the end, so spare notes go to the last syllables
  const at = (j: number) => n - 1 - Math.floor(((m - 1 - j) * n) / m);
  const out = notes.map((note, j) => {
    const s = line[at(j)];
    const held = j > 0 && at(j - 1) === at(j);
    const syl: Syllable = held
      ? { text: "~", onset: [], nucleus: s.nucleus, coda: [], melisma: true, wordEnd: s.wordEnd, phraseEnd: false, ...(s.offglideShare !== undefined ? { offglideShare: s.offglideShare } : {}) }
      : { ...s, phraseEnd: false };
    if (j === m - 1) syl.phraseEnd = true;
    return { midi: note.midi, beats: note.beats, syl };
  });
  return { notes: out, from: notes.map((_, j) => at(j)) };
}

/**
 * The whole song: every line on its phrase, `shift` semitones from the tune's pitch. `from[k]` is
 * the index in `syls` of the syllable note k sings.
 */
export function fitSong(tune: Tune, syls: Syllable[], shift = 0): { notes: SungNote[]; from: number[] } {
  const notes: SungNote[] = [], from: number[] = [];
  lines(syls, phraseSize(tune)).forEach((line, k) => {
    const f = fitLine(line.map((i) => syls[i]), tune.phrases[k % tune.phrases.length]);
    for (const n of f.notes) notes.push({ ...n, midi: n.midi + shift });
    for (const j of f.from) from.push(line[j]);
  });
  return { notes, from };
}

/**
 * A song on its own words, exactly as written: a syllable to each note, held over the notes marked so.
 * null when the words don't come to the song's syllables (typed over, or read without the dictionary).
 */
export function asWritten(tune: Tune, syls: Syllable[], shift = 0): { notes: SungNote[]; from: number[] } | null {
  const written = tune.phrases.flat();
  if (written.filter((n) => !n[2]).length !== syls.length) return null;
  let at = -1;
  const from = written.map((n) => (n[2] ? at : ++at));
  const notes = written.map(([midi, beats, hold], i): SungNote => {
    const s = syls[from[i]], end = from[i + 1] !== from[i];
    // the breath, if there is one, comes after the last note the syllable is held on
    return {
      midi: midi + shift, beats,
      syl: hold
        ? { text: "~", onset: [], nucleus: s.nucleus, coda: [], melisma: true, wordEnd: s.wordEnd, phraseEnd: end && s.phraseEnd, ...(s.offglideShare !== undefined ? { offglideShare: s.offglideShare } : {}) }
        : { ...s, phraseEnd: end && s.phraseEnd },
    };
  });
  return { notes, from };
}

/**
 * Where each line of words falls on a tune that came without them: one [start, end) of notes per
 * line, in order, chosen so a line gets about a note per syllable and ends where the tune rests.
 * Notes left over at the end aren't sung.
 */
export function cutToLines(notes: readonly Note[], rests: readonly number[], counts: readonly number[]): [number, number][] {
  const N = notes.length, L = counts.length, own = [0];
  for (const n of notes) own.push(own[own.length - 1] + (n[2] ? 0 : 1));
  // ending a line after note j: free at a rest, dearer the less the tune pauses there
  const pause = notes.map((n, j) => (j === N - 1 || rests[j] >= 0.5 ? 0 : rests[j] >= 0.2 ? 0.8 : n[1] >= 1.5 ? 1.4 : 3.2));
  let cost = new Float64Array(N + 1).fill(Infinity);
  cost[0] = 0;
  const from: Int32Array[] = [];
  for (let l = 0; l < L; l++) {
    const next = new Float64Array(N + 1).fill(Infinity), back = new Int32Array(N + 1).fill(-1), c = counts[l], most = 2 * c + 6;
    for (let a = 0; a < N; a++) {
      if (cost[a] === Infinity) continue;
      for (let b = a + 1; b <= N && own[b] - own[a] <= most; b++) {
        if (b < N && notes[b][2]) continue;
        const m = own[b] - own[a], v = cost[a] + (m < c ? 1.6 * (c - m) : m - c) + pause[b - 1];
        if (v < next[b]) (next[b] = v), (back[b] = a);
      }
    }
    cost = next;
    from.push(back);
  }
  let end = 0;
  for (let b = 1; b <= N; b++) if (cost[b] < (end ? cost[end] : Infinity)) end = b;
  if (!end) return [];
  const out: [number, number][] = [];
  for (let l = L - 1; l >= 0; l--) {
    const a = from[l][end];
    out.unshift([a, end]);
    end = a;
  }
  return out;
}

/** The player's own song: line by line (`counts`: the syllables in each), round again when there are more words than tune. */
function fitOwn(tune: Tune, syls: Syllable[], counts: number[], shift: number): { notes: SungNote[]; from: number[]; cuts: [number, number][] } | null {
  if (!counts.length || counts.reduce((a, b) => a + b, 0) !== syls.length) return null;
  let flat = tune.phrases.flat(), rests = tune.rests!;
  const once = flat.filter((n) => !n[2]).length, rounds = Math.min(12, Math.ceil(syls.length / (once * 1.3)));
  if (rounds > 1) (flat = Array.from({ length: rounds }, () => flat).flat()), (rests = Array.from({ length: rounds }, () => rests).flat());
  const cuts = cutToLines(flat, rests, counts);
  if (cuts.length !== counts.length) return null;
  const notes: SungNote[] = [], from: number[] = [];
  let at = 0;
  cuts.forEach(([a, b], l) => {
    const phrase = flat.slice(a, b), line = syls.slice(at, at + counts[l]).map((s, i) => (i === counts[l] - 1 ? { ...s, phraseEnd: true } : s));
    const f = asWritten({ ...tune, phrases: [phrase] }, line, shift) ?? fitLine(line, phrase.map(([m, x]): Note => [m + shift, x]));
    notes.push(...f.notes);
    from.push(...f.from.map((i) => i + at));
    at += counts[l];
  });
  return { notes, from, cuts };
}

/**
 * Words onto a tune, whichever kind it is. `count` gives the syllables in one line of `text`; `syls`
 * are the whole text's. `cuts`: for the player's own song, the notes each line of words was given.
 */
export function fitWords(tune: Tune, text: string, syls: Syllable[], count: (line: string) => number, shift = 0): { notes: SungNote[]; from: number[]; cuts?: [number, number][] } {
  if (tune.rests) {
    const own = fitOwn(tune, syls, text.split("\n").map(count).filter((n) => n > 0), shift);
    if (own) return own;
  }
  return (text === tune.lyrics && asWritten(tune, syls, shift)) || fitSong(tune, syls, shift);
}

/** The words a tune is sung on when none are given: "la" on every note that isn't held. */
export function la(tune: Tune): string {
  return tune.phrases.map((p) => p.filter((n) => !n[2]).map(() => "la").join(" ")).join("\n");
}
