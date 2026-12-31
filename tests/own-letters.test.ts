import { expect, test } from "bun:test";
import { initEngine } from "./harness.ts";

await initEngine();
const { readSyllables } = await import("../src/voice/speech.ts");
const { planPhrases } = await import("../src/wasm/engine.ts");
const { wordSpans } = await import("../src/voice/words.ts");

test("Speak reads Russian, Korean and Japanese from the song reader's syllables", () => {
  for (const [text, words, last] of [["Привет, мир. Как дела?", ["Привет", "мир", "Как", "дела"], "question"], ["안녕하세요", ["안녕하세요"], "statement"], ["こんにちは！", ["こんにちは"], "statement"]] as const) {
    const p = readSyllables(text);
    expect(p.flatMap((q) => q.words)).toEqual([...words]);
    expect(p[p.length - 1].intonation).toBe(last);
    for (const q of p) expect(q.segments.filter((s) => s.wordEnd).length).toBe(q.words.length);
    const plan = planPhrases(p, { body: { female: 0, child: 0 }, t0: 0 });
    expect(plan.end).toBeGreaterThan(0.4);
    expect(wordSpans(p, plan).map((w) => w.text)).toEqual([...words]);
  }
  expect(readSyllables("...")).toEqual([]);
});
