/**
 * One part of the choir, sung ahead of time on its own thread: the same engine as the live voice,
 * as fast as the machine allows, with what its airway was doing kept beside the sound.
 */
import { scheduleRecords } from "../wasm/wire.ts";
import { decodeTelemetry, TELE_HEADER, TELE_LABELS, telemetryLength } from "../worklet/telemetry.ts";
import type { BodyMix, Gesture } from "../wasm/types.ts";

export interface RenderJob { module: WebAssembly.Module; gestures: Gesture[]; body: BodyMix; source: Record<string, number>; seconds: number; rate: number }
/** `pcm` from sample `at`; `tele`: whole frames of `stride` numbers (see `readFrame`), the first being frame `frame` */
export interface RenderPiece { at: number; pcm: Float32Array<ArrayBuffer>; tele: Float32Array<ArrayBuffer>; frame: number; stride: number; nodes: number; done: boolean; speed: number }

const SOURCE_KEYS = ["f0", "glide", "pressure", "breathiness", "tension", "fry", "roughness", "vibratoDepth", "vibratoRate", "drift", "voiced", "brightness"];
export const HEAD = 8, ARTICS = 17, QUANTUM = 128, EVERY = 6;

type X = { memory: WebAssembly.Memory } & Record<string, (...a: number[]) => number>;
const post = postMessage as (m: unknown, t?: Transferable[]) => void;

self.onmessage = (e: MessageEvent<RenderJob>) => {
  try {
    run(e.data);
  } catch (err) {
    post({ error: String(err) });
  }
};

function run(j: RenderJob): void {
  const x = new WebAssembly.Instance(j.module, {}).exports as unknown as X, h = x.engine_new(j.rate);
  x.engine_set_body(h, j.body.female, j.body.child, j.body.length ?? 1);
  const v = new Float64Array(x.memory.buffer, x.engine_values(h), 32).fill(NaN);
  for (const [k, val] of Object.entries(j.source)) {
    const i = SOURCE_KEYS.indexOf(k);
    if (i >= 0) v[i] = val;
  }
  x.engine_set_source(h);
  scheduleRecords(x, h, j.gestures, 0, true);
  const total = Math.ceil((j.seconds * j.rate) / QUANTUM) * QUANTUM, piece = QUANTUM * EVERY * 40;
  const began = performance.now();
  let stride = 0, nodes = 0;
  for (let at = 0; at < total; at += piece) {
    const n = Math.min(piece, total - at), pcm = new Float32Array(n), frames: Float32Array[] = [];
    for (let o = 0; o < n; o += QUANTUM) {
      pcm.set(new Float32Array(x.memory.buffer, x.engine_render(h, QUANTUM), QUANTUM), o);
      if ((o / QUANTUM) % EVERY === 0) {
        const p = x.engine_telemetry(h), len = telemetryLength(new Float64Array(x.memory.buffer, p, TELE_HEADER));
        const { t } = decodeTelemetry(new Float64Array(x.memory.buffer, p, len), new Uint8Array(x.memory.buffer, x.engine_tele_labels(h), TELE_LABELS));
        nodes = t.pressureRms.length;
        stride = HEAD + ARTICS + 2 * nodes;
        const f = new Float32Array(stride);
        let open = 0;
        for (const g of t.glottalArea) open += g;
        f.set([t.phLen, t.orLen, t.f0, t.voicing, open / Math.max(1, t.glottalArea.length), t.outRms, t.noiseLevel, t.noiseNode]);
        f.set(t.artic.subarray(0, ARTICS), HEAD);
        f.set(t.pressureRms, HEAD + ARTICS);
        f.set(t.flow, HEAD + ARTICS + nodes);
        frames.push(f);
      }
    }
    const tele = new Float32Array(frames.length * stride);
    frames.forEach((f, i) => tele.set(f, i * stride));
    const speed = (at + n) / j.rate / Math.max(1e-3, (performance.now() - began) / 1000);
    const m: RenderPiece = { at, pcm, tele, frame: at / (QUANTUM * EVERY), stride, nodes, done: at + n >= total, speed };
    post(m, [pcm.buffer, tele.buffer]);
  }
  x.engine_free(h);
}
