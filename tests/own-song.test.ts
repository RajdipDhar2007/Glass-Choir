/** Bringing your own song: reading the tune file, giving each line of words its notes, and keeping it on the device only. */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { initEngine } from "./harness.ts";
import { meta, midi, notes, tempo } from "./midi-maker.ts";

const box = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) },
  location: { origin: "https://x.test", pathname: "/", hash: "" },
});
// the files after this one start with no storage, as they would alone
afterAll(() => void delete (globalThis as { localStorage?: unknown }).localStorage);
await initEngine();
const { readTuneFile } = await import("../src/song/midi-file.ts");
const { cutToLines, fitWords } = await import("../src/song/fit.ts");
const { dropSong, findTune, keepSong, ownSong, phrasesOf, useOwn } = await import("../src/song/own.ts");
const { lyricsToSyllables, planSong } = await import("../src/wasm/engine.ts");
const { useSing } = await import("../src/voice/singing.ts");
const { useStore } = await import("../src/voice/store.ts");
const { shareLink, unpack } = await import("../src/ui/share.ts");
type Note = import("../src/song/tunes.ts").Note;

// "Mary had a little lamb", two lines with a beat's rest between
const MARY: [number, number, number][] = [[64, 0, 1], [62, 1, 1], [60, 2, 1], [62, 3, 1], [64, 4, 1], [64, 5, 1], [64, 6, 1], [62, 8, 1], [62, 9, 1], [62, 10, 2], [64, 12, 1], [67, 13, 1], [67, 14, 2]];
const WORDS = "Mary had a little lamb\nLittle lamb, little lamb";
const count = (s: string) => lyricsToSyllables(s, "en").length;

describe("reading a tune file", () => {
  test("the melody, its tempo and its rests", () => {
    const f = readTuneFile(midi([[tempo(0, 100)], [meta(0, 3, "Vocals"), ...notes(MARY)]]));
    expect(f.lines.length).toBe(1);
    const l = f.lines[0];
    expect(l.name).toBe("Vocals");
    expect(l.bpm).toBeCloseTo(100, 1);
    expect(l.notes.map((n) => n[0])).toEqual(MARY.map((n) => n[0]));
    expect(l.notes[6][1]).toBeCloseTo(2, 2);
    expect(l.rests[6]).toBeCloseTo(1, 2);
  });
  test("the sung part comes first, drums never, and a chord gives its top note", () => {
    const chords = Array.from({ length: 8 }, (_, i): [number, number, number][] => [[48, i * 2, 2], [52, i * 2, 2], [55, i * 2, 2]]).flat();
    const f = readTuneFile(midi([[tempo(0, 120)], [meta(0, 3, "Piano"), ...notes(chords, 1)], [meta(0, 3, "Drums"), ...notes(MARY, 9)], [meta(0, 3, "Lead"), ...notes(MARY, 2)]]));
    expect(f.lines.map((l) => l.name)).toEqual(["Lead", "Piano"]);
    expect(new Set(f.lines[1].notes.map((n) => n[0] % 12))).toEqual(new Set([55 % 12]));
  });
  test("a low part comes up whole octaves to the singers", () => {
    const l = readTuneFile(midi([notes(MARY.map(([m, t, d]) => [m - 24, t, d]))], 480, 0)).lines[0];
    expect(l.notes.map((n) => n[0])).toEqual(MARY.map((n) => n[0]));
  });
  test("a long break is cut by whole beats, and a change of tempo keeps the time", () => {
    const l = readTuneFile(midi([[tempo(0, 120), tempo(480 * 4, 60), ...notes([[60, 0, 1], [62, 1, 1], [64, 2, 1], [65, 3, 1], [67, 4, 1], [69, 5, 1], [71, 15, 1]])]], 480, 0)).lines[0];
    expect(l.notes[3][1]).toBeCloseTo(1, 2);
    expect(l.notes[4][1]).toBeCloseTo(2, 2); // a beat at half the speed
    expect(l.notes[5][1]).toBeLessThanOrEqual(4);
    expect(l.notes[5][1] % 1).toBeCloseTo(0, 2);
  });
  test("karaoke words come with their tune, and a note with none is held", () => {
    const syl = ["\\Ma", "ry ", "had ", "a ", "lit", "tle ", "lamb", "/Lit", "tle ", "lamb"];
    const on = [0, 1, 2, 3, 4, 5, 6, 8, 9, 12];
    const intro: [number, number, number][] = [[72, 0, 1], [71, 1, 1]];
    const tune = MARY.slice(0, 11).map(([m, t, d]): [number, number, number] => [m, t + 4, d]);
    tune[9] = [62, 14, 2];
    const f = readTuneFile(midi([[...notes([...intro, ...tune]), meta(0, 1, "@TMary"), ...syl.map((s, i) => meta((on[i] + 4) * 480, 5, s))]], 480, 0));
    expect(f.words).toBe("Mary had a little lamb\nLittle lamb");
    const l = f.lines[0];
    expect(f.title).toBe("Mary");
    expect(l.notes.length).toBe(11); // the intro isn't sung
    expect(l.notes.filter((n) => n[2]).length).toBe(1);
    expect(l.words).toBe(f.words);
  });
  test("two verses on tracks of their own aren't mixed, words with no spaces get them, and a part written twice is listed once", () => {
    const verse = (w: string) => [meta(0, 3, "\\new:mel"), ...w.split(" ").map((s, i) => meta(MARY[i][1] * 480, 5, s))];
    const f = readTuneFile(midi([[tempo(0, 100)], [...verse("Ma- ry had a lit- tle lamb"), ...notes(MARY, 0)], [meta(0, 3, "upper:"), ...notes(MARY, 1)], verse("And ev- ry where that Ma- ry")]));
    expect(f.words).toBe("Mary had a little lamb");
    expect(f.lines.map((l) => l.name)).toEqual(["mel"]);
  });
  test("files that aren't tunes say so, and damaged ones never hang", () => {
    expect(() => readTuneFile(new Uint8Array([1, 2, 3]))).toThrow("isn’t a MIDI file");
    expect(() => readTuneFile(new TextEncoder().encode("ID3 not a midi file at all, an mp3"))).toThrow("isn’t a MIDI file");
    expect(() => readTuneFile(midi([[tempo(0, 90)]]))).toThrow("no melody");
    const whole = midi([[tempo(0, 100), ...notes(MARY)]], 480, 0);
    let seed = 5;
    const roll = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 2000; k++) {
      const b = whole.slice(0, k % 3 ? whole.length : 14 + roll(whole.length - 14));
      for (let i = 0; i < 4; i++) b[14 + roll(b.length - 14)] = roll(256);
      try {
        for (const l of readTuneFile(b).lines) for (const [m, beats] of l.notes) if (!(Number.isFinite(m) && beats > 0 && Number.isFinite(beats))) throw new TypeError(`odd note ${m} ${beats}`);
      } catch (e) {
        expect(e).not.toBeInstanceOf(TypeError);
      }
    }
  });
});

describe("words on it", () => {
  const line = readTuneFile(midi([[tempo(0, 100), ...notes(MARY)]], 480, 0)).lines[0];
  test("each line of words gets its own notes, cut at the rest", () => {
    expect(cutToLines(line.notes, line.rests, [7, 6])).toEqual([[0, 7], [7, 13]]);
    // a syllable more or fewer doesn't move the cut
    expect(cutToLines(line.notes, line.rests, [8, 5])[0]).toEqual([0, 7]);
    expect(cutToLines(line.notes, line.rests, [6, 6])[0]).toEqual([0, 7]);
  });
  test("every syllable is sung once, in order, at the tune's pitches", () => {
    const syls = lyricsToSyllables(WORDS, "en"), f = fitWords(ownSong(line, "Mary", "en", WORDS), WORDS, syls, count);
    expect(f.notes.map((n) => n.midi)).toEqual(MARY.map((n) => n[0]));
    expect(f.notes.filter((n) => !n.syl.melisma).map((n) => n.syl.text)).toEqual(syls.map((s) => s.text));
    expect(f.from).toEqual(syls.map((_, i) => i));
    expect(f.notes[6].syl.phraseEnd).toBe(true);
    expect(planSong(f.notes, { body: { female: 1, child: 0 }, bpm: 100, t0: 0, vibrato: 20 }).gestures.length).toBeGreaterThan(20);
  });
  test("fewer lines end early, more go round again, and a shift moves them all", () => {
    const fit = (w: string, shift = 0) => fitWords(ownSong(line, "Mary", "en", w), w, lyricsToSyllables(w, "en"), count, shift);
    expect(fit("Mary had a little lamb").notes.length).toBe(7);
    const twice = fit(`${WORDS}\n${WORDS}`);
    expect(twice.notes.length).toBe(26);
    expect(twice.notes[13].midi).toBe(64);
    expect(fit(WORDS, -12).notes[0].midi).toBe(52);
  });
  test("a long song is cut quickly", () => {
    const many: Note[] = Array.from({ length: 1500 }, (_, i) => [60 + (i % 7), 1]), t = performance.now();
    const cuts = cutToLines(many, many.map((_, i) => (i % 10 === 9 ? 1 : 0)), Array(150).fill(10));
    expect(cuts.every(([a, b]) => b - a === 10)).toBe(true);
    expect(performance.now() - t).toBeLessThan(1500);
  });
  test("phrases for no words: at the rests, none empty, nothing lost", () => {
    const p = phrasesOf(line.notes, line.rests);
    expect(p.map((x) => x.length)).toEqual([7, 6]);
    expect(p.flat()).toEqual(line.notes);
  });
});

describe("keeping it", () => {
  const line = readTuneFile(midi([[tempo(0, 100), ...notes(MARY)]], 480, 0)).lines[0];
  beforeEach(() => useOwn.getState().songs.forEach((s) => dropSong(s.id)));
  test("it is kept in this browser, found by its id, and brings its words", () => {
    const s = ownSong(line, "Mary", "en", WORDS);
    expect(keepSong(s)).toBe(true);
    expect(JSON.parse(box.get("glass-choir-own-songs")!)[0].name).toBe("Mary");
    expect(findTune(s.id)?.name).toBe("Mary");
    useSing.getState().setLyrics("my own words");
    useSing.getState().setTune(s.id);
    expect(useSing.getState().lyrics).toBe(WORDS);
    useSing.getState().setTune("dreamy");
    expect(useSing.getState().lyrics).toBe("my own words");
    const t = ownSong(line, "Lamb", "en", WORDS);
    keepSong(t, s.id);
    expect(useOwn.getState().songs.map((x) => x.name)).toEqual(["Lamb"]);
  });
  test("a shared link holds neither its tune nor its words", () => {
    const s = ownSong(line, "Mary", "en", WORDS);
    keepSong(s);
    useSing.getState().setTune(s.id);
    for (const mode of ["sing", "choir"] as const) {
      useStore.getState().setMode(mode);
      const o = unpack(new URL(shareLink()).hash.slice(3))!;
      expect(o.m).toBe(mode);
      expect("w" in o || "t" in o).toBe(false);
      expect(JSON.stringify(o)).not.toContain("lamb");
    }
    useSing.getState().setTune("dreamy");
    expect("w" in unpack(new URL(shareLink()).hash.slice(3))!).toBe(true);
  });
});
