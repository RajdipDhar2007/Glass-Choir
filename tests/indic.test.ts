// Hindi and Bengali through the wasm calls the pages make: words on the notes, and Speak.
import { expect, test } from "bun:test";
import { initEngine } from "./harness.ts";

await initEngine();
const { lyricsToSyllables, planPhrases, speakPhrases } = await import("../src/wasm/engine.ts");
const { wordSpans } = await import("../src/voice/words.ts");
const { hasIndic, readAsEnglish } = await import("../src/voice/speech.ts");

test("Hindi and Bengali words become syllables with any chip", () => {
  for (const lang of ["en", "hi", "bn", "tr", "es", "fi"] as const) {
    expect(lyricsToSyllables("नमस्ते भारत।", lang).map((s) => s.text)).toEqual(["न", "म", "स्ते", "भा", "रत"]);
    expect(lyricsToSyllables("আমার সোনার বাংলা।", lang).map((s) => s.text)).toEqual(["আ", "মার", "সো", "নার", "বাং", "লা"]);
    expect(lyricsToSyllables("আমার।", lang)[1].phraseEnd).toBe(true);
  }
});

test("Speak reads them word by word, numbers and English words too", () => {
  for (const [text, words, last] of [
    ["आप कैसे हैं?", ["आप", "कैसे", "हैं"], "question"],
    ["आज २५ लोग।", ["आज", "पच्चीस", "लोग"], "statement"],
    ["তুমি কি hello বলবে?", ["তুমি", "কি", "hello", "বলবে"], "question"],
  ] as const) {
    const p = speakPhrases(text, "hi");
    expect(p.flatMap((q) => q.words)).toEqual([...words]);
    expect(p[p.length - 1].intonation).toBe(last);
    const plan = planPhrases(p, { body: { female: 0, child: 0 }, t0: 0, lang: "hi" });
    expect(wordSpans(p, plan).map((w) => w.text)).toEqual([...words]);
    // at a talker's pace: neither gabbled nor dragged
    expect(plan.end / words.length).toBeGreaterThan(0.18);
    expect(plan.end / words.length).toBeLessThan(0.75);
  }
});

test("they are not read as English", () => {
  expect(hasIndic("hello")).toBe(false);
  expect(readAsEnglish("नमस्ते", "en", false)).toBe(false);
  expect(readAsEnglish("hello", "en", false)).toBe(true);
});
