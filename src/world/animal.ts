/** A glass animal with its own airway inside, lit by the pressure the engine simulates there. */
import * as THREE from "three";
import type { CreatureTelemetry } from "../wasm/types.ts";
import { clamp, damp, mix } from "./geo.ts";
import { Air, POINT_PX, rimMaterial, sealMaterial, shellMaterial, thick, type Tier } from "./glass.ts";
import { glowColour, pressureLevel } from "./singer.ts";

type Path = [number, number][];
interface Look {
  tint: string;
  /** airway centrelines, in the model's own centimetres (facing +x) */
  tubes: Record<string, Path>;
  /** where a voice starts, keyed by the creature's source names */
  sources: Record<string, [number, number]>;
  /** drawn wider than life, so a thin windpipe can be seen */
  wide: number;
  mouth: [number, number];
  /** centre and size to frame */
  mid: [number, number];
  size: number;
}
export const LOOKS: Record<string, Look> = {
  songbird: { tint: "#ff9a7a", wide: 0.5, mouth: [9.9, 8.8], mid: [0.5, 5.8], size: 20, sources: { left: [3.9, 4.0], right: [4.0, 4.7] },
    tubes: { bronchusL: [[2.8, 3.1], [3.9, 4.0]], bronchusR: [[2.6, 5.0], [4.0, 4.7]], trachea: [[4.1, 4.3], [5.9, 5.2], [7.2, 6.9], [7.9, 8.6]], beak: [[8.0, 8.75], [9.8, 8.8]] } },
  seal: { tint: "#a9dcf2", wide: 0.13, mouth: [15, 9.9], mid: [1, 6], size: 30, sources: { glottis: [9, 8] },
    tubes: { trachea: [[3.5, 5], [6.5, 6.4], [9, 8]], pharynx: [[9, 8], [11.4, 9.7]], oral: [[11.4, 9.7], [13.2, 10], [14.8, 9.8]] } },
  alligator: { tint: "#7fd89a", wide: 0.12, mouth: [20, 1.4], mid: [2, 2.4], size: 40, sources: { glottis: [11.5, 2.1] },
    tubes: { trachea: [[2, 1.9], [7, 2], [11.5, 2.1]], pharynx: [[11.5, 2.1], [14.4, 2.2]], oral: [[14.4, 2.2], [17, 1.6], [19.7, 1.1]], nasal: [[14.4, 3], [17, 2.5], [19.6, 1.8]] } },
  elephant: { tint: "#c9b3f0", wide: 0.075, mouth: [5.5, 20.9], mid: [0, 11], size: 26, sources: { glottis: [6.2, 15.3], lips: [10, 17.3] },
    tubes: { trachea: [[1.5, 12.6], [4, 14], [6.2, 15.3]], pharynx: [[6.2, 15.3], [8.8, 16.6]], oral: [[8.8, 16.6], [10.2, 14.6]], trunk: [[10, 17.3], [11.5, 17.3], [12.2, 18.7], [11.2, 20.8], [9.0, 21.5], [5.7, 20.9]] } },
  cat: { tint: "#ffc46b", wide: 0.42, mouth: [9.3, 14.9], mid: [1, 10], size: 23, sources: { glottis: [5.3, 12.2] },
    tubes: { trachea: [[3.6, 7.6], [4.5, 9.8], [5.3, 12.2]], pharynx: [[5.3, 12.2], [6.5, 14.7]], oral: [[6.5, 14.7], [7.9, 15.1], [9.1, 14.9]] } },
  spermwhale: { tint: "#8fc4ff", wide: 0.5, mouth: [17, 7], mid: [0, 6.6], size: 35, sources: { lips: [15.6, 8.6] },
    tubes: { "path:lips": [[15.6, 8.6], [12, 8.7], [8, 7.7]], "path:junk": [[8, 7.7], [11, 6.6], [16.5, 6.9]] } },
};
const SEG = 56;

export class Animal {
  readonly group = new THREE.Group();
  readonly look: Look;
  private readonly rim: THREE.ShaderMaterial;
  private readonly tubes: { key: string; air: Air; path: THREE.CatmullRomCurve3 }[] = [];
  private readonly lamps: { key: string; mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> }[] = [];
  private level = 0;
  private clock = Math.random() * 9;
  private readonly waves: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];
  private wave = 0;

  constructor(readonly id: string, model: THREE.Object3D, tier: Tier) {
    this.look = LOOKS[id];
    this.rim = rimMaterial(this.look.tint);
    const glass = shellMaterial(this.look.tint, tier, { thickness: this.look.size * 0.09, depth: this.look.size * 0.8 });
    const seal = sealMaterial();
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const add = (mat: THREE.Material, order: number) => {
        const c = new THREE.Mesh(m.geometry, mat);
        m.updateWorldMatrix(true, false);
        c.applyMatrix4(m.matrixWorld);
        c.renderOrder = order;
        this.group.add(c);
      };
      add(thick(glass, m), 5);
      add(this.rim, 6);
      add(seal, -40);
    });
    for (const [key, p] of Object.entries(this.look.tubes)) {
      const air = new Air(SEG, POINT_PX, 1.1);
      this.group.add(air.points);
      const path = new THREE.CatmullRomCurve3(p.map(([x, y]) => new THREE.Vector3(x, y, key === "bronchusL" ? 0.5 : key === "bronchusR" ? -0.5 : 0)));
      this.tubes.push({ key, air, path });
    }
    for (const [key, [x, y]] of Object.entries(this.look.sources)) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(this.look.size * 0.013, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.position.set(x, y, 0);
      s.renderOrder = 9;
      this.group.add(s);
      this.lamps.push({ key, mesh: s });
    }
    for (let i = 0; i < 5; i++) {
      const w = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), new THREE.MeshBasicMaterial({ color: this.look.tint, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      w.position.set(...this.look.mouth, 0);
      w.rotation.y = Math.PI / 2;
      w.renderOrder = 9;
      w.userData.age = 9;
      this.waves.push(w);
      this.group.add(w);
    }
  }

  get loud(): number { return this.level; }
  setDay(d: number): void { this.rim.uniforms.day.value = d; }

  /** `t`: live or resting telemetry; `live` when it is the voice being heard. */
  update(t: CreatureTelemetry | null, live: boolean, dt: number): void {
    this.clock += dt;
    const out = live && t ? clamp(Math.sqrt(t.outRms) * 1.9) : 0;
    this.level = damp(this.level, out, out > this.level ? 20 : 5, dt);
    this.rim.uniforms.level.value = this.level * 0.6;
    const c = [0, 0, 0], p = new THREE.Vector3();
    for (const tube of this.tubes) {
      const path = tube.key.startsWith("path:"), d = t?.tubes[tube.key], n = d?.areas.length ?? 0;
      const lamp = path ? clamp(Math.abs(t?.source[tube.key.slice(5)] ?? t?.source.lips ?? 0)) : 0;
      for (let i = 0; i < SEG; i++) {
        const u = i / (SEG - 1), k = n ? clamp(Math.floor(u * n), 0, n - 1) : 0;
        tube.path.getPoint(u, p);
        const r = path ? 0.42 : clamp(Math.sqrt((d?.areas[k] ?? 0.3) / Math.PI) * this.look.wide, this.look.size * 0.0045, this.look.size * 0.034);
        let v = 0.16 + 0.05 * Math.sin(this.clock * 1.6 - u * 5);
        if (live && path) v = Math.max(v, this.level * 1.3 * (0.5 + 0.5 * Math.sin(this.clock * 60 - u * 9)), lamp * 0.9);
        else if (live && d) v = Math.max(v, pressureLevel(d.rms[k]));
        glowColour(v, c);
        tube.air.set(i, p.x, p.y, p.z, r, c, 0.8 + v * 1.7, tube.path.getLength() / SEG);
      }
      tube.air.done();
    }
    for (const l of this.lamps) {
      const raw = Math.abs(t?.source[l.key] ?? 0), v = live ? clamp(this.level * 1.2 + (raw > 0 ? 0.2 * clamp(raw) : 0)) : 0.1;
      l.mesh.material.color.setRGB(1 * mix(0.25, 2, v), 0.75 * mix(0.25, 2, v), 0.4 * mix(0.25, 2, v));
      l.mesh.scale.setScalar(1 + v * 0.9);
    }
    // rings of sound leave the mouth while it calls
    this.wave += dt * (2 + this.level * 5);
    if (live && this.level > 0.06 && this.wave > 1) {
      this.wave = 0;
      const w = this.waves.find((x) => x.userData.age > 1);
      if (w) { w.userData.age = 0; w.userData.gain = this.level; }
    }
    for (const w of this.waves) {
      w.userData.age += dt * 1.2;
      const a = w.userData.age as number;
      w.visible = a < 1;
      w.scale.setScalar(0.5 + a * this.look.size * 0.36);
      w.position.x = this.look.mouth[0] + a * this.look.size * 0.5 * (this.id === "elephant" ? -0.6 : 1);
      w.material.opacity = Math.max(0, 1 - a) ** 2 * 0.35 * ((w.userData.gain as number) ?? 0);
    }
  }
}
