/** Writes small MIDI files for the tests of bringing your own song. */
export type Ev = [tick: number, ...bytes: number[]];
const vary = (v: number): number[] => (v < 128 ? [v] : [...vary(v >> 7).map((b) => b | 128), v & 127]);
const four = (v: number) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255];
export const meta = (tick: number, kind: number, s: string | number[]): Ev => {
  const b = typeof s === "string" ? [...new TextEncoder().encode(s)] : s;
  return [tick, 0xff, kind, ...vary(b.length), ...b];
};
export const tempo = (tick: number, bpm: number): Ev => meta(tick, 0x51, four(Math.round(6e7 / bpm)).slice(1));
/** notes as [midi, start, length] in beats */
export const notes = (list: [number, number, number][], channel = 0, per = 480): Ev[] => list.flatMap(([m, t, d]): Ev[] => [[Math.round(t * per), 0x90 | channel, m, 90], [Math.round((t + d) * per), 0x80 | channel, m, 0]]);
export function midi(tracks: Ev[][], per = 480, format = 1): Uint8Array {
  const out = [0x4d, 0x54, 0x68, 0x64, ...four(6), 0, format, tracks.length >> 8, tracks.length & 255, per >> 8, per & 255];
  for (const t of tracks) {
    const body: number[] = [];
    let at = 0;
    // at one tick, what ends comes before what begins
    for (const [tick, ...b] of [...t].sort((x, y) => x[0] - y[0] || (x[1] & 0xf0) - (y[1] & 0xf0))) (body.push(...vary(tick - at), ...b), (at = tick));
    body.push(0, 0xff, 0x2f, 0);
    out.push(0x4d, 0x54, 0x72, 0x6b, ...four(body.length), ...body);
  }
  return new Uint8Array(out);
}
