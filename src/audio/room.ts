/**
 * The building's own sound: impulse responses made here from first principles. Sound in stone comes
 * back first as a few clear echoes off the nearest walls, then as a dense wash whose high notes the
 * air and the plaster take away soonest.
 */
export type Room = "dry" | "chapel" | "nave";
export const ROOMS: Record<Room, { label: string; seconds: number; high: number; walls: number[]; wet: number; note: string }> = {
  dry: { label: "Close", seconds: 0, high: 0, walls: [], wet: 0, note: "The voice alone, as the engine makes it" },
  chapel: { label: "Chapel", seconds: 2.6, high: 0.9, walls: [0.011, 0.017, 0.023, 0.031, 0.044], wet: 0.3, note: "This chapel: stone walls, two and a half seconds of ring" },
  nave: { label: "Cathedral", seconds: 6.2, high: 1.7, walls: [0.027, 0.041, 0.058, 0.079, 0.11, 0.15], wet: 0.4, note: "A great nave: six seconds of ring" },
};

/** Two channels of response. `seconds`: time to fall by 60 dB in the low notes; `high`: in the top octaves. */
export function impulse(room: Room, rate: number, seed = 7): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const r = ROOMS[room], n = Math.max(1, Math.ceil((r.seconds * 0.92 + 0.05) * rate));
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
  const out = [new Float32Array(n), new Float32Array(n)] as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
  out.forEach((d, c) => {
    let low = 0, mid = 0, dc = 0;
    const start = Math.floor((r.walls[0] ?? 0) * rate), k1 = 1 - Math.exp((-2 * Math.PI * 700) / rate), k2 = 1 - Math.exp((-2 * Math.PI * 4200) / rate), kd = 1 - Math.exp((-2 * Math.PI * 90) / rate);
    let gl = 1, gm = 1, gh = 1;
    const dl = Math.pow(10, -3 / (r.seconds * rate)), dm = Math.pow(10, -3 / (((r.seconds + r.high) / 2) * rate)), dh = Math.pow(10, -3 / (r.high * rate));
    for (let i = start; i < n; i++) {
      const w = rnd(), t = (i - start) / rate;
      low += k1 * (w - low);
      mid += k2 * (w - mid);
      dc += kd * (low - dc);
      gl *= dl;
      gm *= dm;
      gh *= dh;
      // the wash builds over the first moments, as echoes of echoes fill in
      d[i] = ((low - dc) * 2.1 * gl + (mid - low) * 0.9 * gm + (w - mid) * 0.42 * gh) * (1 - Math.exp(-t / 0.018)) * Math.min(1, (n - i) / (rate * 0.05));
    }
    r.walls.forEach((t, i) => {
      const at = Math.floor(t * (1 + (c ? 0.07 : -0.05) * (i % 2 ? 1 : -1)) * rate);
      for (let k = 0; k < 40 && at + k < n; k++) d[at + k] += (rnd() * 0.5 + (k === 0 ? 1 : 0)) * Math.exp(-k / 7) * 0.62 * Math.pow(0.8, i);
    });
  });
  // unit energy, so changing the room changes the space and not the loudness
  let e = 0;
  for (const d of out) for (const v of d) e += v * v;
  const g = 1 / Math.sqrt(e / 2 || 1);
  for (const d of out) for (let i = 0; i < d.length; i++) d[i] *= g;
  return out;
}

export function roomBuffer(room: Room, ctx: BaseAudioContext): AudioBuffer {
  const [l, r] = impulse(room, ctx.sampleRate), b = ctx.createBuffer(2, l.length, ctx.sampleRate);
  b.copyToChannel(l, 0);
  b.copyToChannel(r, 1);
  return b;
}
