import { describe, expect, test } from "bun:test";
import { initEngine } from "./harness.ts";

await initEngine();
const { arrange, clash, findKey, RANGES, sopranoShift } = await import("../src/choir/arrange.ts");
const { crc32, wav, zip } = await import("../src/choir/wav.ts");
const { impulse, ROOMS } = await import("../src/audio/room.ts");
const { TUNES } = await import("../src/song/tunes.ts");
const { fitSong } = await import("../src/song/fit.ts");
const { lyricsToSyllables } = await import("../src/wasm/engine.ts");
const pc = (m: number) => ((m % 12) + 12) % 12;
const WORDS = "Hello there, I am a voice made of air.";
const oo = lyricsToSyllables("oo", "en")[0];
const song = (t: (typeof TUNES)[number]) => {
  const { notes } = fitSong(t, lyricsToSyllables(WORDS, "en")), by = sopranoShift(notes);
  return notes.map((n) => ({ ...n, midi: n.midi + by }));
};

describe("the choir's harmony", () => {
  test("finds the key of plain scales", () => {
    const run = (ms: number[]) => findKey(ms.map((midi, i) => ({ midi, beats: i === 0 || i === ms.length - 1 ? 2 : 1 })));
    expect(run([60, 62, 64, 65, 67, 69, 71, 72])).toEqual({ tonic: 0, minor: false });
    expect(run([67, 71, 74, 72, 69, 66, 67])).toEqual({ tonic: 7, minor: false });
    expect(run([57, 60, 64, 62, 59, 56, 57])).toEqual({ tonic: 9, minor: true });
  });
  for (const style of ["hymn", "hum", "round"] as const) test(`${style}: every tune has four singable parts of one length`, () => {
    for (const t of TUNES) {
      const a = arrange(song(t), style, oo);
      expect(a.parts.length).toBe(4);
      const total = a.parts.map((p) => p.notes.reduce((x, n) => x + n.beats, 0));
      if (style !== "round") for (const x of total) expect(Math.abs(x - total[0])).toBeLessThan(1e-6);
      a.parts.forEach((p, i) => {
        for (const n of p.notes) {
          expect(Number.isFinite(n.midi)).toBe(true);
          expect(n.midi).toBeGreaterThanOrEqual(RANGES[i][0] - 5);
          expect(n.midi).toBeLessThanOrEqual(RANGES[i][1] + 5);
        }
      });
      // voices keep their order: nobody sings above the part over them where chords start
      if (style === "hum" || style === "hymn") {
        const at = (p: number, b: number) => {
          let x = 0;
          for (const n of a.parts[p].notes) if ((x += n.beats) > b + 1e-6) return n.midi;
          return null;
        };
        let crossed = 0, seen = 0;
        for (const c of a.chords) for (let p = 1; p < 3; p++) {
          const u = at(p, c.beat), v = at(p + 1, c.beat);
          if (u !== null && v !== null) (seen++, u < v && crossed++);
        }
        expect(crossed / Math.max(1, seen)).toBeLessThan(0.02);
      }
    }
  });
  test("the lower parts sing notes of the chord", () => {
    const a = arrange(song(TUNES[0]), "hum", oo);
    for (const c of a.chords) for (let p = 1; p < 4; p++) {
      let x = 0;
      const n = a.parts[p].notes.find((q) => (x += q.beats) > c.beat + 1e-6);
      if (n) expect(c.chord.pcs.map(pc)).toContain(pc(n.midi));
    }
  });
  test("a round enters where it clashes least; the soprano's line is put in reach", () => {
    const n = [60, 62, 64, 65, 67, 65, 64, 62].map((midi) => ({ midi, beats: 1 }));
    expect(clash(n, 2)).toBeGreaterThanOrEqual(0);
    const by = sopranoShift(n);
    for (const { midi } of n) (expect(midi + by).toBeGreaterThanOrEqual(RANGES[0][0]), expect(midi + by).toBeLessThanOrEqual(RANGES[0][1]));
  });
});

describe("files", () => {
  test("WAV: 24-bit, right header, samples intact, clipped safely", () => {
    const b = wav([new Float32Array([0, 0.5, -0.5, 2]), new Float32Array([0, -0.25, 1, -2])], 48000), v = new DataView(b.buffer);
    expect(new TextDecoder().decode(b.slice(0, 4))).toBe("RIFF");
    expect(v.getUint32(4, true)).toBe(b.length - 8);
    expect([v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true)]).toEqual([2, 48000, 24]);
    const at = (i: number) => ((v.getUint8(44 + i * 3) | (v.getUint8(45 + i * 3) << 8) | (v.getInt8(46 + i * 3) << 16)) / 8388607);
    expect(at(2)).toBeCloseTo(0.5, 5);
    expect(at(3)).toBeCloseTo(-0.25, 5);
    expect(at(6)).toBeCloseTo(1, 5);
    expect(at(7)).toBeCloseTo(-1, 5);
  });
  test("zip: checksums and offsets", async () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const z = new Uint8Array(await zip([{ name: "a.txt", data: new TextEncoder().encode("one") }, { name: "b.txt", data: new TextEncoder().encode("two!") }]).arrayBuffer()), v = new DataView(z.buffer), e = z.length - 22;
    expect(v.getUint32(e, true)).toBe(0x06054b50);
    expect(v.getUint16(e + 10, true)).toBe(2);
    let c = v.getUint32(e + 16, true);
    for (const [name, text] of [["a.txt", "one"], ["b.txt", "two!"]]) {
      expect(v.getUint32(c, true)).toBe(0x02014b50);
      const l = v.getUint32(c + 42, true), n = v.getUint16(l + 26, true), x = v.getUint16(l + 28, true), size = v.getUint32(l + 18, true);
      expect(new TextDecoder().decode(z.slice(l + 30, l + 30 + n))).toBe(name);
      expect(new TextDecoder().decode(z.slice(l + 30 + n + x, l + 30 + n + x + size))).toBe(text);
      c += 46 + v.getUint16(c + 28, true) + v.getUint16(c + 30, true) + v.getUint16(c + 32, true);
    }
  });
});

test("rooms fade by 60 dB in about their stated time, left unlike right", () => {
  for (const room of ["chapel", "nave"] as const) {
    const r = 48000, [L, R] = impulse(room, r), rms = (t: number) => Math.sqrt(L.slice(t * r, (t + 0.1) * r).reduce((s, x) => s + x * x, 0) / (0.1 * r));
    expect(L.every(Number.isFinite)).toBe(true);
    const a = 0.3, b = ROOMS[room].seconds * 0.75, t60 = (-60 * (b - a)) / (20 * Math.log10(rms(b) / rms(a)));
    expect(t60).toBeGreaterThan(ROOMS[room].seconds * 0.7);
    expect(t60).toBeLessThan(ROOMS[room].seconds * 1.3);
    let same = 0;
    for (let i = 0; i < L.length; i++) if (L[i] === R[i] && L[i]) same++;
    expect(same / L.length).toBeLessThan(0.05);
  }
});
