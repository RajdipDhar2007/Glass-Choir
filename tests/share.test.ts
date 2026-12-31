import { expect, test } from "bun:test";
import { initEngine } from "./harness.ts";

await initEngine();
Object.assign(globalThis, { location: { origin: "https://x.test", pathname: "/", hash: "" } });
const { openShared, pack, shareLink, unpack } = await import("../src/ui/share.ts");
const { useSing } = await import("../src/voice/singing.ts");
const { useStore } = await import("../src/voice/store.ts");
const { useChoir } = await import("../src/choir/choir.ts");
const { formatBeat, parseBeat } = await import("../src/wasm/engine.ts");

test("packs any words and gives them back", () => {
  const o = { w: "İçimde şarkı 你好 🎶 ñ", n: 1.5 };
  expect(unpack(pack(o))).toEqual(o);
  expect(pack(o)).toMatch(/^[\w-]+$/);
});
test("a song's link brings back its words, tune, key and setting", () => {
  useSing.getState().setLyrics("La luna sale");
  useSing.getState().setTempo(1.2);
  useSing.getState().setKey(-3);
  useChoir.getState().setStyle("round");
  useStore.getState().setMode("choir");
  const url = shareLink();
  useSing.getState().setLyrics("other");
  useSing.getState().setKey(0);
  useChoir.getState().setStyle("hymn");
  useStore.getState().setMode("play");
  expect(openShared(new URL(url).hash)).toBe(true);
  expect([useSing.getState().lyrics, useSing.getState().tempo, useSing.getState().key, useChoir.getState().style, useStore.getState().mode]).toEqual(["La luna sale", 1.2, -3, "round", "choir"]);
});
test("a beat's link brings back its steps", () => {
  const steps = parseBeat("B . t . | K . m:43 .");
  useStore.getState().setBeatSteps(steps);
  useStore.getState().setMode("beatbox");
  const url = shareLink();
  useStore.getState().setBeatSteps(parseBeat("B"));
  openShared(new URL(url).hash);
  expect(formatBeat(useStore.getState().beat.steps)).toBe(formatBeat(steps));
});
test("odd or hostile links change nothing they shouldn't", () => {
  for (const h of ["", "#s=", "#s=%%%", "#s=" + pack([1]), "#s=" + pack({ m: "__proto__" }), "#s=" + pack({ m: 3 })]) expect(openShared(h)).toBe(false);
  openShared("#s=" + pack({ m: "sing", w: 5, s: 99, k: "x", b: [9, -1], t: "nope", r: "constructor", l: "xx" }));
  expect(useSing.getState().tempo).toBe(1.2);
  expect(useStore.getState().body.female).toBeLessThanOrEqual(1);
});
