/** The songbook: every song's words and notes agree, sit where the voices can sing, and plan. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { initEngine } from "./harness.ts";

await initEngine();
const { EnglishG2P, lyricsToSyllables, planSong } = await import("../src/wasm/engine.ts");
const { TUNES } = await import("../src/song/tunes.ts");
const { arrange, RANGES, sopranoShift } = await import("../src/choir/arrange.ts");
const { asWritten } = await import("../src/song/fit.ts");
new EnglishG2P().setDictionaryText(gunzipSync(new Uint8Array(readFileSync(new URL("../public/data/cmudict.txt.gz", import.meta.url)))).toString());
const book = TUNES.filter((t) => /^(en|hi|bn):/.test(t.id));

test("a full book in English, Hindi and Bengali, none twice", () => {
  for (const [l, least] of [["en", 50], ["hi", 22], ["bn", 50]] as const) expect(book.filter((t) => t.lang === l).length, l).toBeGreaterThan(least);
  expect(new Set(book.map((t) => t.lyrics)).size).toBe(book.length);
  expect(new Set(book.map((t) => JSON.stringify(t.phrases.map((p) => p.map((n) => n[0] - t.phrases[0][0][0]))))).size).toBeGreaterThan(book.length - 6);
});

test("the Hindi songs are the tunes people know: how their first lines go, from Sa", () => {
  // semitones from the tonic, a number to each note; taken from published notation and checked against recordings
  const opens: [string, number, number[]][] = [
    ["hi:om-jai-jagdish", 0, [0, 0, 0, 0, -1, 0, 2]],
    ["hi:jai-ganesh", 0, [0, 0, 2, 4, 4, 4]],
    ["hi:raghupati", 7, [7, 7, 7, 6, 7, 5, 4, 5, 9, 11, 12]],
    ["hi:hanuman-chalisa", 0, [0, 0, 2, 2, 5, 4, 5, 7, 5, 4, 2, 4]],
    ["hi:achyutam", 0, [0, 2, 4, 4, 5, 4, 2, 0, 2, 2, 4, 2]],
  ];
  for (const [id, sa, want] of opens) {
    const p = book.find((t) => t.id === id)!.phrases[0].map((n) => n[0]);
    expect(p.map((m) => m - p[0] + sa), id).toEqual(want);
  }
  // no tune made up for famous words
  expect(book.filter((t) => t.lang === "hi" && "raga" in t).length).toBe(0);
});

test("every line of words is a phrase, a syllable to each note, and each song plans from start to end", () => {
  for (const t of book) {
    const lines = t.lyrics!.split("\n");
    expect(lines.length, t.id).toBe(t.phrases.length);
    lines.forEach((l, i) => {
      expect(lyricsToSyllables(l, t.lang as "en").length, `${t.id}: ${l}`).toBe(t.phrases[i].filter((n) => !n[2]).length);
      expect(t.phrases[i][0][2], `${t.id}: ${l}`).toBeUndefined();
    });
    const midi = t.phrases.flat().map((n) => n[0]), beats = t.phrases.flat().map((n) => n[1]);
    expect(Math.min(...midi), t.id).toBeGreaterThanOrEqual(52);
    expect(Math.max(...midi), t.id).toBeLessThanOrEqual(78);
    expect(Math.min(...beats) * (60 / t.bpm), t.id).toBeGreaterThan(0.05);
    const w = asWritten(t, lyricsToSyllables(t.lyrics!, t.lang as "en"))!;
    expect(w, t.id).not.toBeNull();
    expect(w.notes.filter((n) => n.syl.phraseEnd).length, t.id).toBeGreaterThanOrEqual(1);
    const plan = planSong(w.notes, { body: { female: 1, child: 0 }, bpm: t.bpm, t0: 0.3, vibrato: 20 }), seconds = beats.reduce((a, b) => a + b, 0) * (60 / t.bpm);
    expect(plan.end, t.id).toBeGreaterThan(seconds);
    expect(plan.end, t.id).toBeLessThan(seconds + 3);
    expect(seconds, t.id).toBeGreaterThan(5);
    expect(seconds, t.id).toBeLessThan(120);
  }
});

for (const style of ["hymn", "hum", "round"] as const) test(`the choir can sing every song as a ${style}`, () => {
  const oo = lyricsToSyllables("oo", "en")[0];
  for (const t of book) {
    const { notes } = asWritten(t, lyricsToSyllables(t.lyrics!, t.lang as "en"))!, by = sopranoShift(notes), a = arrange(notes.map((n) => ({ ...n, midi: n.midi + by })), style, oo);
    expect(a.parts.length, t.id).toBe(4);
    a.parts.forEach((p, i) => {
      for (const n of p.notes) {
        expect(n.beats, t.id).toBeGreaterThan(0);
        expect(n.midi, `${t.id} part ${i}`).toBeGreaterThanOrEqual(RANGES[i][0] - 7);
        expect(n.midi, `${t.id} part ${i}`).toBeLessThanOrEqual(RANGES[i][1] + (style === "round" ? 8 : 5));
      }
      expect(planSong(p.notes, { body: { female: 1, child: 0 }, bpm: t.bpm, t0: 0.3, vibrato: 20 }).end, t.id).toBeGreaterThan(5);
    });
  }
}, 60000);
