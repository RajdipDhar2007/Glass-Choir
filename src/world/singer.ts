/**
 * One glass singer: a hollow bust whose mouth follows the engine's articulators, and inside it the
 * airway the engine is actually simulating (tongue, soft palate, folds, windpipe), moving and
 * glowing with the pressure in it. Engine axes (x forward, y up) become z forward, y up here.
 */
import * as THREE from "three";
import type { HumanArtic, HumanFrame } from "../wasm/types.ts";
import type { VoiceModel } from "../voice/analysis.ts";
import type { BodyMix } from "../wasm/types.ts";
import { bodyWeights } from "../voice/body.ts";
import { clamp, damp, Loft, mix, smooth, table, type P2, type Table } from "./geo.ts";
import { Air, gilt, POINT_PX, organ, rimMaterial, sealMaterial, shellMaterial, thick, type Tier } from "./glass.ts";

/** what a singer needs of the sound each frame (from live telemetry, or recorded with a choir part) */
export interface Sound {
  pressureRms: ArrayLike<number>;
  flow: ArrayLike<number>;
  phLen: number;
  orLen: number;
  f0: number;
  voicing: number;
  /** glottal area waveform's latest mean, cm² */
  open: number;
  out: number;
  noise: number;
  noiseS: number;
}

const TONGUE_W: Table = [[0, 1.5], [0.15, 1.9], [0.35, 2.3], [0.6, 2.35], [0.8, 2.05], [0.92, 1.4], [0.975, 0.9], [1, 0.5]];
const TONGUE_H: Table = [[0, 1.3], [0.35, 1.0], [0.7, 0.75], [0.9, 0.45], [1, 0.2]];
const TONGUE_T: Table = [[0, 1.5], [0.4, 1.7], [0.7, 1.15], [0.9, 0.62], [1, 0.26]];

const RAMP: [number, number, number, number][] = [[0, 0.02, 0.03, 0.07], [0.22, 0.05, 0.16, 0.42], [0.45, 0.62, 0.22, 0.10], [0.7, 1.0, 0.56, 0.12], [1, 1.0, 0.92, 0.66]];
export function glowColour(v: number, out: number[] = [0, 0, 0]): number[] {
  let i = 1;
  while (i < RAMP.length - 1 && v > RAMP[i][0]) i++;
  const a = RAMP[i - 1], b = RAMP[i], t = clamp((v - a[0]) / (b[0] - a[0]));
  for (let k = 0; k < 3; k++) out[k] = mix(a[k + 1], b[k + 1], t);
  return out;
}
export const pressureLevel = (rms: number) => (rms > 0 ? clamp((Math.log10(rms) - 1.6) / 2) : 0);

export type HandleId = "tongue" | "tip" | "jaw" | "lips" | "velum" | "larynx";
export interface Handle { id: HandleId; at: THREE.Vector3; label: string }

const MOTES = 170;

export class Singer {
  /** stands on its plinth: the bust's foot is at the group's origin */
  readonly group = new THREE.Group();
  /** engine centimetres: everything inside */
  readonly inner = new THREE.Group();
  private readonly bust: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly shell: THREE.MeshPhysicalMaterial;
  private readonly rimMat: THREE.ShaderMaterial;
  private readonly faces: THREE.Mesh[] = [];
  private readonly face = new THREE.Group();
  private readonly tongue = new Loft(53, 22, { caps: true });
  private readonly velum = new Loft(15, 26);
  private readonly epi = new Loft(13, 20);
  private readonly airway = new Air(96, POINT_PX, 0.9);
  private readonly wall = new Loft(80, 7);
  private readonly pipe = new Loft(26, 20);
  private readonly folds: THREE.Mesh[] = [];
  private readonly larynx = new THREE.Group();
  private readonly motes: THREE.Points;
  private readonly moteS = new Float32Array(MOTES);
  private readonly moteU = new Float32Array(MOTES * 2);
  private readonly moteGlow: Float32Array;
  private readonly breath: THREE.Points;
  private readonly breathV: Float32Array;
  private readonly breathLife: Float32Array;
  private clock = 0;
  private level = 0;
  private slow = 0;
  private body: BodyMix | null = null;
  private lift = 0;
  handles: Handle[] = [];
  /** where the lips are, in the world (words appear there) */
  readonly lips = new THREE.Vector3();
  /** the singer's loudness, smoothed 0..1 */
  get loud(): number { return this.level; }

  constructor(gltf: THREE.Object3D, readonly tint: THREE.ColorRepresentation, tier: Tier, order = 0) {
    const at = (n: string) => {
      const o = gltf.getObjectByName(n) as THREE.Mesh;
      if (!o) throw new Error(`head model: no ${n}`);
      const m = o.clone();
      m.morphTargetInfluences = new Array(Object.keys(m.morphTargetDictionary ?? {}).length).fill(0);
      return m;
    };
    this.shell = shellMaterial(tint, tier, { thickness: 2.4, depth: 6 });
    this.rimMat = rimMaterial(tint);
    this.bust = at("bust");
    this.bust.material = thick(this.shell, this.bust);
    this.bust.renderOrder = 5;
    this.rim = at("bust");
    this.rim.material = this.rimMat;
    this.rim.renderOrder = 6;
    this.rim.morphTargetInfluences = this.bust.morphTargetInfluences;
    const enamel = new THREE.MeshPhysicalMaterial({ color: 0xf6efe0, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0xf6efe0, emissiveIntensity: 0.22 });
    const gum = organ(0xd98790, { rough: 0.35, glow: 0.12 });
    for (const [n, m] of [["teethUpper", enamel], ["teethLower", enamel], ["gumsUpper", gum], ["gumsLower", gum]] as const) {
      const t = at(n);
      t.material = m;
      this.faces.push(t);
    }
    const seal = at("bust");
    seal.material = sealMaterial();
    seal.renderOrder = -40;
    seal.morphTargetInfluences = this.bust.morphTargetInfluences;
    this.face.add(this.bust, this.rim, seal, ...this.faces);
    const mesh = (l: Loft, m: THREE.Material, order = 0) => {
      const o = new THREE.Mesh(l.geometry, m);
      o.frustumCulled = false;
      o.renderOrder = order;
      this.inner.add(o);
      return o;
    };
    mesh(this.tongue, organ(0xb3182b, { rough: 0.38, bump: true, glow: 0.09 }));
    const opal = organ(0xe9dcc6, { rough: 0.3 });
    mesh(this.velum, opal);
    mesh(this.epi, opal);
    mesh(this.wall, gilt());
    this.inner.add(this.airway.points);
    // ---- larynx: two folds that open and close (slowed a hundredfold), in an emerald cage
    const green = organ(0x1e8a5a, { rough: 0.25, glow: 0.12 });
    const wedge = new THREE.BufferGeometry();
    {
      // a fold: triangular in section, from the front commissure (z = 1) back to the arytenoid (z = -1)
      const v: number[] = [], ix: number[] = [], N = 10;
      for (let i = 0; i <= N; i++) {
        const z = 1 - (2 * i) / N, w = 0.55 + 0.25 * Math.sin((i / N) * Math.PI);
        v.push(0, 0, z, 0.1, 0.16, z, w, 0.12, z, w, -0.5, z, 0.12, -0.2, z);
        if (i) for (let j = 0; j < 5; j++) {
          const a = (i - 1) * 5 + j, b = (i - 1) * 5 + ((j + 1) % 5);
          ix.push(a, b, a + 5, b, b + 5, a + 5);
        }
      }
      wedge.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
      wedge.setIndex(ix);
      wedge.computeVertexNormals();
    }
    const foldMat = organ(0xf3d9c4, { rough: 0.2, glow: 0.22 });
    for (const s of [1, -1]) {
      const f = new THREE.Mesh(wedge, foldMat);
      f.scale.x = s;
      this.folds.push(f);
      this.larynx.add(f);
      const plate = new THREE.Shape([[-1.15, -0.95], [0.9, -0.75], [1.25, 0.35], [1.0, 1.0], [0.1, 0.85], [-1.0, 1.1], [-1.25, 1.75], [-1.42, 1.7], [-1.25, 0.2], [-1.4, -1.45], [-1.22, -1.5]].map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ExtrudeGeometry(plate, { depth: 0.12, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 6 });
      g.rotateY(-Math.PI / 2);
      const p = new THREE.Mesh(g, green);
      p.position.set(s * 0.72 + 0.06, 0, 0.25);
      p.rotation.y = s * 0.5;
      this.larynx.add(p);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.2, 10, 40), green);
    ring.rotation.x = Math.PI / 2 - 0.12;
    ring.position.set(0, -1.75, -0.15);
    this.larynx.add(ring);
    this.inner.add(this.larynx);
    mesh(this.pipe, new THREE.MeshBasicMaterial({ color: 0x6b3a12, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0.35 }), 8).name = "pipeGlow";
    const hoop = new THREE.TorusGeometry(0.98, 0.13, 8, 30, Math.PI * 1.5);
    hoop.rotateX(Math.PI / 2);
    hoop.rotateY(-Math.PI / 4 - Math.PI);
    const hoops = new THREE.InstancedMesh(hoop, green, 12), M = new THREE.Matrix4();
    for (let i = 0; i < 12; i++) hoops.setMatrixAt(i, M.makeTranslation(0, -2.75 - i * 0.82, -0.2 - i * 0.045));
    this.inner.add(hoops);

    // ---- air: motes carried along the tract at the speed the engine says, and breath past the lips
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3));
    this.moteGlow = new Float32Array(MOTES);
    mg.setAttribute("glow", new THREE.BufferAttribute(this.moteGlow, 1));
    for (let i = 0; i < MOTES; i++) {
      this.moteS[i] = Math.random();
      this.moteU[i * 2] = Math.random() * 2 - 1;
      this.moteU[i * 2 + 1] = Math.random() * 2 - 1;
    }
    const pts = (g: THREE.BufferGeometry, size: number, col: number, outside: boolean) => {
      const p = new THREE.Points(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: outside, blending: THREE.AdditiveBlending,
        uniforms: { size: { value: size }, col: { value: new THREE.Color(col) }, px: POINT_PX },
        vertexShader: "attribute float glow; varying float g; uniform float size; uniform float px; void main(){ g = glow; vec4 m = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*m; gl_PointSize = clamp(size*px*projectionMatrix[1][1]/-m.z, 0., 64.); }",
        fragmentShader: "varying float g; uniform vec3 col; void main(){ float d = length(gl_PointCoord-.5)*2.; float a = exp(-d*d*4.)*(1.-smoothstep(.8,1.,d)); gl_FragColor = vec4(col*g*a, 1.); }",
      }));
      p.frustumCulled = false;
      p.renderOrder = 9;
      this.inner.add(p);
      return p;
    };
    this.motes = pts(mg, 0.2, 0xffe2a8, false);
    const bg = new THREE.BufferGeometry(), B = 150;
    bg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(B * 3).fill(-1e3), 3));
    bg.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(B), 1));
    this.breathV = new Float32Array(B * 3);
    this.breathLife = new Float32Array(B);
    this.breath = pts(bg, 1.7, 0xbfd6ff, true);
    this.inner.add(this.face);
    this.group.add(this.inner);
    // singers standing behind are drawn first, or their outlines would show through the one in front
    this.group.traverse((o) => (o.renderOrder += order));
  }

  /** the glass picks up more or less light: day, or candles */
  setDay(day: number): void {
    this.rimMat.uniforms.day.value = day;
  }

  /** what is drawn: the glass, the airway's light, the moving air */
  show(face: boolean, airway: boolean, air: boolean): void {
    this.face.visible = face;
    this.airway.points.visible = airway;
    this.motes.visible = this.breath.visible = air;
  }

  setBody(b: BodyMix, scale: number): void {
    this.body = b;
    this.face.scale.setScalar(scale);
    this.larynx.scale.setScalar(scale);
    this.lift = 19 * scale;
    this.inner.position.y = this.lift;
    const w = Object.fromEntries(bodyWeights(b));
    this.morph("female", w.female);
    this.morph("child", w.child);
  }

  private morph(name: string, v: number): void {
    for (const m of [this.bust, ...this.faces]) {
      const i = m.morphTargetDictionary?.[name];
      if (i !== undefined) m.morphTargetInfluences![i] = v;
    }
  }

  /** The mouth's skin follows the articulators: the lip opening on the glass is the engine's own aperture. */
  private pose(a: HumanArtic, s: Sound | null): void {
    const jaw = clamp(a.jaw / 3.28, 0, 0.9);
    const round = clamp(1 - a.lipWidth * 1.25);
    const funnel = clamp(round * 0.7 * smooth(0.05, 0.9, a.lipAp));
    const pucker = clamp(round * 0.55 + a.lipProt * 0.38);
    const want = clamp(a.lipAp, 0, 2.6) - (3.44 * jaw + 1.37 * funnel - 0.1 * pucker);
    const wide = smooth(0.72, 1, a.lipWidth);
    this.morph("jawOpen", jaw);
    this.morph("mouthClose", want < 0 ? clamp(-want / 4.05) : 0);
    this.morph("mouthUpperUp", want > 0 ? clamp(want / 1.5) * 0.9 : 0);
    this.morph("mouthLowerDown", want > 0 ? clamp(want / 1.5) : 0);
    this.morph("mouthFunnel", funnel);
    this.morph("mouthPucker", pucker);
    this.morph("mouthSmile", wide * 0.42);
    this.morph("mouthStretch", wide * 0.35);
    this.morph("mouthRollLower", clamp(a.labiodental) * 0.8);
    this.morph("mouthPress", clamp(-a.lipAp / 0.35) * 0.7);
    // held breath behind closed lips rounds the cheeks
    const held = s && a.lipAp < 0.05 ? clamp((s.pressureRms[s.pressureRms.length - 2] ?? 0) / 5000) : 0;
    this.morph("cheekPuff", held * 0.5);
    const high = s && s.voicing > 0.3 ? smooth(1.5, 3.2, Math.log2(s.f0 / 70)) : 0;
    this.morph("browUp", high * 0.55 * clamp(this.level * 2));
    this.morph("eyeOpen", 0);
  }

  /**
   * Move everything to this moment. `frame` is the engine's anatomy for `a`; `sound` is null when
   * the voice is silent and the air only glimmers.
   */
  update(model: VoiceModel, a: HumanArtic, f: HumanFrame, s: Sound | null, dt: number, sway = 1): void {
    this.clock += dt;
    const k = model.tract.scale;
    if (this.body !== model.body) this.setBody(model.body, k);
    this.level = damp(this.level, s ? clamp(Math.sqrt(s.out) * 1.9) : 0, s && s.out > 0.001 ? 18 : 5, dt);
    this.slow = damp(this.slow, this.level, 1.6, dt);
    this.rimMat.uniforms.level.value = this.level * 0.55;
    this.pose(a, s);

    // ---- tongue
    const T = f.tongue, n = T.length;
    for (let i = 0; i < 53; i++) {
      const u = i / 52, q = Math.min(n - 1, Math.round(u * (n - 1)));
      const p = T[q], p0 = T[Math.max(0, q - 1)], p1 = T[Math.min(n - 1, q + 1)];
      const d = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1, nx = -(p1.y - p0.y) / d, ny = (p1.x - p0.x) / d;
      const W = table(TONGUE_W, u) * k * 0.92, H = table(TONGUE_H, u) * k, D = table(TONGUE_T, u) * k;
      for (let j = 0; j < 22; j++) {
        const q2 = (j / 22) * Math.PI * 2, x = Math.sin(q2), top = Math.cos(q2);
        const groove = -0.2 * k * Math.exp(-((x / 0.2) ** 2)) * smooth(0.12, 0.3, u) * (1 - smooth(0.86, 0.98, u)) * (top > 0 ? 1 : 0);
        const o = top >= 0 ? -H * x * x + groove : -H - D * Math.pow(-top, 0.7);
        this.tongue.set(i, j, W * x, p.y + ny * o, p.x + nx * o);
      }
    }
    const a0 = T[0], a1 = T[n - 1];
    this.tongue.cap(0, 0, a0.y - 0.5 * k, a0.x + 0.6 * k);
    this.tongue.cap(1, 0, a1.y - 0.12 * k, a1.x + 0.08 * k);
    this.tongue.done();
    this.velum.slab(f.velum, 1.45 * k);
    if (f.epiglottis.length > 2) this.epi.slab(f.epiglottis, 0.95 * k);
    this.wall.wire(f.outer, 0.055 * k);

    // ---- the airway, lit by the pressure in it
    const g = f.grid, m = g.length, c = [0, 0, 0], flick = 0.92 + 0.08 * Math.sin(this.clock * 31);
    const nodes = s ? s.pressureRms.length : 0, L = s ? s.phLen + s.orLen : 1;
    const gap = f.length / 95;
    for (let i = 0; i < 96; i++) {
      const u = (i / 95) * (m - 1), e = g[Math.floor(u)], n = g[Math.min(m - 1, Math.floor(u) + 1)], t = u - Math.floor(u);
      const area = mix(e.area, n.area, t), wide = Math.sqrt(Math.max(0.01, area) / Math.PI);
      let v = 0.13 + 0.03 * Math.sin(this.clock * 1.3 - i * 0.13);
      if (s && nodes) v = Math.max(v, pressureLevel(s.pressureRms[clamp(Math.floor((mix(e.s, n.s, t) / L) * nodes), 0, nodes - 1)]) * flick);
      glowColour(v, c);
      this.airway.set(i, 0, mix(e.mid.y, n.mid.y, t), mix(e.mid.x, n.mid.x, t), clamp(wide, 0.12, 1.5 * k), c, 0.7 + v * 1.5, gap);
    }
    this.airway.done();

    // ---- folds and windpipe
    const G = f.glottis;
    this.larynx.position.set(0, G.y, G.x);
    const beat = s && s.voicing > 0.05 ? 0.5 + 0.5 * Math.sin(this.clock * Math.PI * 2 * (s.f0 / 100)) : 0.5;
    const open = s ? clamp(s.open * 1.6, 0, 0.45) * 0.4 + 0.16 * s.voicing * beat : 0.2 + 0.03 * Math.sin(this.clock * 1.3);
    this.folds[0].position.x = open * 0.35;
    this.folds[1].position.x = -open * 0.35;
    this.folds[0].rotation.y = -open * 0.5;
    this.folds[1].rotation.y = open * 0.5;
    this.pipe.wire([{ x: G.x, y: G.y - 0.3 * k }, { x: G.x - 0.2 * k, y: G.y - 4 * k }, { x: G.x - 0.7 * k, y: -12.6 * k }], 0.8 * k * (1 + 0.02 * this.level));

    // ---- motes ride the flow
    const pos = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    const total = f.length;
    for (let i = 0; i < MOTES; i++) {
      const e = g[Math.min(m - 1, Math.floor(this.moteS[i] * m))];
      const nn = nodes ? clamp(Math.floor(this.moteS[i] * nodes), 0, nodes - 1) : 0;
      const U = s ? Math.abs(s.flow[nn] ?? 0) : 0;
      const speed = s ? clamp(1.2 + (U / Math.max(0.15, e.area)) * 0.012, 0, 26) : 0.5;
      this.moteS[i] += (speed * dt) / total;
      if (this.moteS[i] >= 1) {
        this.moteS[i] -= 1;
        this.moteU[i * 2] = Math.random() * 2 - 1;
      }
      const h = e.d * 0.42, w = clamp(e.area / (Math.PI * Math.max(0.05, h)), 0, 1.6 * k) * 0.8, d = Math.hypot(e.outer.x - e.inner.x, e.outer.y - e.inner.y) || 1;
      const v = this.moteU[i * 2] * h, z = this.moteU[i * 2 + 1] * w;
      pos.setXYZ(i, z, e.mid.y + ((e.outer.y - e.inner.y) / d) * v, e.mid.x + ((e.outer.x - e.inner.x) / d) * v);
      this.moteGlow[i] = (s ? 0.35 + 0.9 * this.level + clamp(speed / 26) * 0.6 : 0.22) * smooth(0, 0.05, this.moteS[i]);
    }
    pos.needsUpdate = true;
    this.motes.geometry.attributes.glow.needsUpdate = true;

    // ---- breath leaves the lips
    const lip = { x: (f.upperLip[6].x + f.lowerLip[6].x) / 2, y: (f.upperLip[6].y + f.lowerLip[6].y) / 2 };
    const B = this.breath.geometry.attributes.position as THREE.BufferAttribute, bg = this.breath.geometry.attributes.glow as THREE.BufferAttribute;
    let born = s && f.lipArea > 0.05 ? (this.level * 26 + clamp(s.noise / 40) * 60) * dt + Math.random() : 0;
    const jet = 9 + 20 * clamp(1.2 - f.lipArea / 3) + this.level * 12;
    for (let i = 0; i < this.breathLife.length; i++) {
      if (this.breathLife[i] <= 0) {
        if (born < 1) { bg.setX(i, 0); continue; }
        born--;
        this.breathLife[i] = 1;
        B.setXYZ(i, (Math.random() - 0.5) * 0.9, lip.y + (Math.random() - 0.5) * 0.4, lip.x + 0.4);
        this.breathV.set([(Math.random() - 0.5) * 5, (Math.random() - 0.4) * 4, jet * (0.6 + Math.random() * 0.7)], i * 3);
      }
      this.breathLife[i] -= dt * 1.1;
      const o = i * 3, drag = Math.exp(-dt * 1.6);
      this.breathV[o] *= drag;
      this.breathV[o + 1] = this.breathV[o + 1] * drag + dt * 2.2;
      this.breathV[o + 2] *= drag;
      B.setXYZ(i, B.getX(i) + this.breathV[o] * dt, B.getY(i) + this.breathV[o + 1] * dt, B.getZ(i) + this.breathV[o + 2] * dt);
      const l = this.breathLife[i];
      bg.setX(i, Math.max(0, l * (1 - l) * 4) * 0.085);
    }
    B.needsUpdate = bg.needsUpdate = true;

    // ---- the singer breathes, and leans into a phrase
    const t = this.clock;
    this.inner.rotation.set((Math.sin(t * 0.61) * 0.012 - this.slow * 0.05) * sway, (Math.sin(t * 0.43 + 1) * 0.03 + Math.sin(t * 0.9) * 0.02 * this.slow) * sway, Math.sin(t * 0.52 + 2) * 0.012 * sway);

    const V = (x: number, y: number) => new THREE.Vector3(0, y, x);
    const jawDrop = a.jaw * k;
    this.handles = [
      { id: "tongue", at: V(f.tongueCenter.x, f.tongueCenter.y), label: "Tongue" },
      { id: "tip", at: V(f.tip.x, f.tip.y), label: "Tongue tip" },
      { id: "jaw", at: V(6.3 * k, 4.4 * k - jawDrop * 1.05), label: "Jaw" },
      { id: "lips", at: V(lip.x + 0.5 * k, lip.y), label: "Lips" },
      { id: "velum", at: V(f.velum[f.velum.length >> 1].x, f.velum[f.velum.length >> 1].y), label: "Soft palate" },
      { id: "larynx", at: V(G.x + 1.2 * k, G.y), label: "Larynx" },
    ];
    this.lips.set(0, lip.y, lip.x + 1);
    this.inner.localToWorld(this.lips);
  }

  /** A ray into the head, landed on the midline plane, in the engine's own coordinates. */
  toEngine(ray: THREE.Ray): P2 | null {
    this.inner.updateWorldMatrix(true, false);
    const inv = this.inner.matrixWorld.clone().invert(), r = ray.clone().applyMatrix4(inv);
    // seen nearly face on, the plane is edge on: the drag then only moves things up and down
    if (Math.abs(r.direction.x) < 0.22) return { x: NaN, y: r.at(-r.origin.z / r.direction.z + 6 / Math.abs(r.direction.z), new THREE.Vector3()).y };
    const t = -r.origin.x / r.direction.x;
    if (t < 0) return null;
    const p = r.at(t, new THREE.Vector3());
    return { x: p.z, y: p.y };
  }
}
