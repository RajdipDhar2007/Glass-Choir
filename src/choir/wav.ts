/** Files: 24-bit WAV, and a plain (uncompressed) zip to carry several. */
export function wav(channels: readonly Float32Array[], rate: number): Uint8Array<ArrayBuffer> {
  const n = channels[0].length, c = channels.length, bytes = n * c * 3, out = new Uint8Array(44 + bytes), v = new DataView(out.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  text(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, c, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * c * 3, true);
  v.setUint16(32, c * 3, true);
  v.setUint16(34, 24, true);
  text(36, "data");
  v.setUint32(40, bytes, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (const ch of channels) {
    const s = Math.round(Math.max(-1, Math.min(1, ch[i])) * 8388607);
    out[o++] = s & 255;
    out[o++] = (s >> 8) & 255;
    out[o++] = (s >> 16) & 255;
  }
  return out;
}

let crcTable: Uint32Array | null = null;
export function crc32(b: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: readonly { name: string; data: Uint8Array<ArrayBuffer> }[]): Blob {
  const parts: Uint8Array<ArrayBuffer>[] = [], dir: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), crc = crc32(f.data);
    const head = (central: boolean) => {
      const h = new Uint8Array((central ? 46 : 30) + name.length), v = new DataView(h.buffer), o = central ? 2 : 0;
      v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
      if (central) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true);
      v.setUint16(6 + o, 0x0800, true);
      v.setUint16(12 + o, 0x21, true);
      v.setUint32(14 + o, crc, true);
      v.setUint32(18 + o, f.data.length, true);
      v.setUint32(22 + o, f.data.length, true);
      v.setUint16(26 + o, name.length, true);
      if (central) v.setUint32(42, at, true);
      h.set(name, central ? 46 : 30);
      return h;
    };
    dir.push(head(true));
    const h = head(false);
    parts.push(h, f.data);
    at += h.length + f.data.length;
  }
  const size = dir.reduce((a, d) => a + d.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, files.length, true);
  v.setUint16(10, files.length, true);
  v.setUint32(12, size, true);
  v.setUint32(16, at, true);
  return new Blob([...parts, ...dir, end], { type: "application/zip" });
}

export function save(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
