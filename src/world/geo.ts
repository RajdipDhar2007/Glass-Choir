/** Small moving meshes: rings of points joined into a skin, rebuilt in place every frame. */
import * as THREE from "three";

export type Table = readonly (readonly [number, number])[];
export interface P2 { x: number; y: number }

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Ease towards a target at `rate` per second, whatever the frame rate. */
export const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

export function table(t: Table, x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return mix(t[i - 1][1], t[i][1], (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
  return t[t.length - 1][1];
}

/** `rings` × `sides` points, skinned; both ends are drawn to a point when `caps`. */
export class Loft {
  readonly geometry = new THREE.BufferGeometry();
  readonly pos: Float32Array;
  readonly col: Float32Array | null;
  private readonly p: THREE.BufferAttribute;

  constructor(readonly rings: number, readonly sides: number, o: { caps?: boolean; colour?: boolean } = {}) {
    const n = rings * sides + (o.caps ? 2 : 0);
    this.pos = new Float32Array(n * 3);
    this.p = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("position", this.p);
    this.geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < rings; i++) for (let j = 0; j < sides; j++) uv.set([j / sides, i / (rings - 1)], (i * sides + j) * 2);
    this.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    this.col = o.colour ? new Float32Array(n * 3) : null;
    if (this.col) this.geometry.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const ix: number[] = [];
    for (let i = 0; i < rings - 1; i++)
      for (let j = 0; j < sides; j++) {
        const a = i * sides + j, b = i * sides + ((j + 1) % sides);
        ix.push(a, b, a + sides, b, b + sides, a + sides);
      }
    if (o.caps) {
      const s = rings * sides, e = s + 1, l = (rings - 1) * sides;
      for (let j = 0; j < sides; j++) ix.push(s, (j + 1) % sides, j, e, l + j, l + ((j + 1) % sides));
    }
    this.geometry.setIndex(ix);
    // the parts move inside the head: never culled on a stale sphere
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  }

  set(i: number, j: number, x: number, y: number, z: number): void {
    const o = (i * this.sides + j) * 3;
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
  }

  tint(i: number, r: number, g: number, b: number): void {
    for (let j = 0; j < this.sides; j++) this.col!.set([r, g, b], (i * this.sides + j) * 3);
  }

  cap(end: 0 | 1, x: number, y: number, z: number): void {
    this.pos.set([x, y, z], (this.rings * this.sides + end) * 3);
  }

  done(normals = true): void {
    this.p.needsUpdate = true;
    if (this.col) this.geometry.attributes.color.needsUpdate = true;
    if (normals) this.geometry.computeVertexNormals();
  }

  /** A tube of radius `r` along a line in the midline plane (engine x forward, y up). */
  wire(line: readonly P2[], r: number, xs = 0): void {
    const n = line.length;
    for (let i = 0; i < this.rings; i++) {
      const u = (i / (this.rings - 1)) * (n - 1), k = Math.min(n - 2, Math.floor(u)), t = u - k;
      const a = line[k], b = line[k + 1], x = mix(a.x, b.x, t), y = mix(a.y, b.y, t);
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d;
      for (let j = 0; j < this.sides; j++) {
        const q = (j / this.sides) * Math.PI * 2, c = Math.cos(q) * r, s = Math.sin(q) * r;
        this.set(i, j, xs + s, y + ny * c, x + nx * c);
      }
    }
    this.done();
  }

  /** A flat closed outline in the midline plane given a rounded width of `half` to each side. */
  slab(outline: readonly P2[], half: number): void {
    let cx = 0, cy = 0;
    for (const p of outline) (cx += p.x), (cy += p.y);
    cx /= outline.length;
    cy /= outline.length;
    const m = outline.length;
    for (let i = 0; i < this.rings; i++) {
      const u = -Math.cos((i / (this.rings - 1)) * Math.PI), k = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u), 5)));
      for (let j = 0; j < this.sides; j++) {
        const v = (j / this.sides) * m, a = Math.floor(v) % m, b = (a + 1) % m, t = v - Math.floor(v);
        this.set(i, j, u * half, cy + (mix(outline[a].y, outline[b].y, t) - cy) * k, cx + (mix(outline[a].x, outline[b].x, t) - cx) * k);
      }
    }
    this.done();
  }
}
