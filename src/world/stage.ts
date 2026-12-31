/**
 * The whole view: renderer, camera, light, the singers and what they stand in. It reads the voice
 * from the engine and the app's state each frame; the interface tells it only which mode is on and
 * how much of the window its panels cover.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { engine } from "../audio/AudioEngine.ts";
import { BEAT_SOUNDS, CREATURES, creaturePreview, type HumanArtic } from "../wasm/engine.ts";
import type { CreatureTelemetry } from "../wasm/types.ts";
import { VoiceModel } from "../voice/analysis.ts";
import { sameBody, type BodyMix } from "../voice/body.ts";
import { getModel } from "../voice/model.ts";
import { sungNow, tickSinging } from "../voice/singing.ts";
import { spokenWordNow } from "../voice/speech.ts";
import { useStore, type Mode } from "../voice/store.ts";
import { Animal, LOOKS } from "./animal.ts";
import { Chapel, plan, SUN, toWorld } from "./chapel.ts";
import { LensPass } from "./finish.ts";
import { clamp, damp } from "./geo.ts";
import { POINT_PX, type Tier } from "./glass.ts";
import { Rose, ROLE_COLOUR } from "./rose.ts";
import { Singer, type Handle, type Sound } from "./singer.ts";
import { Words } from "./words.ts";

/**
 * `need`: how far what matters reaches from the middle, across and up, as tangents seen from `dist`.
 * It always fits in the part of the window the panels leave free: by stepping back, or, where walls
 * and other singers are in the way (`lens`), by a wider lens.
 */
export interface View { target: THREE.Vector3; az: number; pol: number; dist: number; fov: number; need: [number, number]; lens?: boolean; min: number; max: number; swing: number }
/** one choir part as it sounds now */
export interface PartNow { body: BodyMix; artic: HumanArtic; sound: Sound | null; word: { key: unknown; text: string } | null; muted: boolean }

const H = plan.plinth * 100;
export const PART_TINTS = ["#ffb7c4", "#ffd27a", "#9fe3c4", "#9dbcff"];
const PART_WORDS = ["#ff8fa6", "#ffc04d", "#6fdcae", "#86a8ff"];
const soloAt = toWorld(plan.head[0], plan.head[1], plan.plinth);
const tableOrder = ["songbird", "seal", "alligator", "elephant", "cat", "spermwhale"];

function pickTier(): Tier {
  const q = new URLSearchParams(location.search).get("quality");
  if (q === "low" || q === "mid" || q === "high") return q;
  const phone = matchMedia("(pointer: coarse)").matches, mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  if (phone) return mem <= 4 || navigator.hardwareConcurrency <= 4 ? "low" : "mid";
  return navigator.hardwareConcurrency <= 4 || mem <= 4 ? "mid" : "high";
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 4, 3200);
  readonly tier: Tier;
  readonly chapel = new Chapel();
  readonly rose: Rose;
  solo!: Singer;
  choir: Singer[] = [];
  readonly animals = new Map<string, Animal>();
  private composer: EffectComposer | null = null;
  private lens: LensPass | null = null;
  private readonly words = new Words();
  private readonly partWords = [0, 1, 2, 3].map(() => new Words(4));
  private readonly sun = new THREE.DirectionalLight(0xffe2b8, 4);
  private readonly candle = new THREE.PointLight(0xffa552, 0, 700, 1.1);
  private env: { solo: THREE.Texture | null; table: THREE.Texture | null } = { solo: null, table: null };
  private pmrem: THREE.PMREMGenerator | null = null;
  private view: View;
  private at = { target: new THREE.Vector3(), az: 0, pol: 1.4, dist: 600, fov: 50 };
  private user = { az: 0, pol: 0, zoom: 1 };
  private inset = { right: 0, bottom: 0, left: 0, top: 0 };
  private insetNow = { x: 0, y: 0 };
  private arrive = 1;
  /** the opening: the camera waits high in the nave until the visitor comes in */
  entered = false;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private scale = 1;
  private raf = 0;
  private last = 0;
  private t = 0;
  private slow = 0;
  private fast = 0;
  private dayTo = 1;
  private envDay = -1;
  private frameNo = 0;
  private disposed = false;
  private rest = new Map<string, CreatureTelemetry>();
  /** the choir's parts as they sound (set by the choir player) */
  parts: (() => (PartNow | null)[]) | null = null;
  partBodies: BodyMix[] = [{ female: 1, child: 0 }, { female: 1, child: 0.25 }, { female: 0.25, child: 0 }, { female: 0, child: 0 }];
  /** called after every frame is drawn, while its pixels can still be copied */
  readonly afterFrame = new Set<(dt: number) => void>();
  readonly still = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(readonly canvas: HTMLCanvasElement) {
    this.tier = pickTier();
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.tier === "low", powerPreference: "high-performance", stencil: false }));
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.05;
    r.transmissionResolutionScale = this.tier === "high" ? 0.8 : 0.5;
    this.scene.background = new THREE.Color(0x050507);
    this.sun.position.copy(SUN).multiplyScalar(-500).add(soloAt);
    this.sun.target.position.copy(soloAt);
    this.scene.add(this.sun, this.sun.target, this.candle, this.chapel.group, this.words.group, ...this.partWords.map((w) => w.group));
    this.candle.position.copy(soloAt).add(new THREE.Vector3(70, 45, -60));
    const role = new Map(BEAT_SOUNDS.map((b) => [b.id, b.role]));
    const shades: Record<string, string> = { tss: "#1f8fd6", "K": "#ffd24d", "^K": "#e87a1e", "P!": "#e0567c", kch: "#23b5a0" };
    this.rose = new Rose(BEAT_SOUNDS.map((b) => shades[b.id] ?? ROLE_COLOUR[role.get(b.id)!]), this.chapel.day);
    this.scene.add(this.rose.mesh);
    this.view = this.viewFor("sing");
    Object.assign(this.at, { target: toWorld(0, 1.5, 2.9), az: 0.05, pol: 1.52, dist: 690, fov: 52 });
    this.listen();
  }

  /** Loads everything; `progress` runs 0..1. */
  async load(progress: (p: number) => void): Promise<void> {
    let n = 0;
    const total = 24, step = () => progress(Math.min(1, ++n / total));
    const g = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const base = import.meta.env.BASE_URL + "models/";
    const get = (f: string) => g.loadAsync(base + f + ".glb").then((m) => (step(), m.scene));
    const [head, ...beasts] = await Promise.all([get("head"), ...tableOrder.map(get), this.chapel.load(g, this.tier, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), step)]);
    if (this.disposed) return;
    this.solo = new Singer(head as THREE.Object3D, "#8fdce6", this.tier);
    this.solo.group.position.copy(soloAt);
    this.scene.add(this.solo.group);
    this.choir = plan.choir.map(([x, y], i) => {
      const s = new Singer(head as THREE.Object3D, PART_TINTS[i], this.tier, -30);
      s.group.position.copy(toWorld(x, y, plan.plinth));
      s.group.rotation.y = -x * 0.32;
      this.scene.add(s.group);
      return s;
    });
    tableOrder.forEach((id, i) => {
      const a = new Animal(id, beasts[i] as THREE.Object3D, this.tier), [tx, ty, len] = plan.table;
      a.group.position.copy(toWorld(tx, ty + len / 2 - 0.42 - i * 0.455, plan.tableTop));
      // they face along the table, turned a little into the room
      a.group.rotation.y = -1.08;
      this.scene.add(a.group);
      this.animals.set(id, a);
    });
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.reflect();
    if (this.tier !== "low") {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.tier === "high" ? 4 : 2, depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.lens = new LensPass();
      this.composer.addPass(this.lens);
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.34, 0.55, 1.15));
      this.composer.addPass(new OutputPass());
    }
    this.resize();
    // compile every material before the curtain rises, so the first frames don't stutter
    this.place(0);
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    progress(1);
    this.last = performance.now();
    this.loop(this.last);
  }

  /** Photograph the chapel from where the glass stands, for its reflections. */
  private reflect(): void {
    const hide = [this.solo.group, ...this.choir.map((s) => s.group), ...[...this.animals.values()].map((a) => a.group), this.chapel.air, this.words.group];
    const was = hide.map((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    const before = this.scene.environment;
    this.scene.environment = null;
    const tone = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;
    for (const [k, p] of [["solo", soloAt.clone().add(new THREE.Vector3(0, 28, 0))], ["table", toWorld(plan.table[0] + 0.4, plan.table[1], 1.3)]] as const) {
      const rt = new THREE.WebGLCubeRenderTarget(this.tier === "low" ? 128 : 256, { type: THREE.HalfFloatType });
      const cam = new THREE.CubeCamera(6, 3000, rt);
      cam.position.copy(p);
      this.scene.add(cam);
      cam.update(this.renderer, this.scene);
      this.scene.remove(cam);
      this.env[k]?.dispose();
      this.env[k] = this.pmrem!.fromCubemap(rt.texture).texture;
      rt.dispose();
    }
    this.renderer.toneMapping = tone;
    hide.forEach((o, i) => (o.visible = was[i]));
    this.scene.environment = before;
    this.envDay = this.chapel.day.value;
    this.setEnv(useStore.getState().mode);
  }
  private setEnv(m: Mode): void {
    this.scene.environment = m === "bestiary" ? this.env.table : this.env.solo;
  }

  viewFor(m: Mode, creature = useStore.getState().creature): View {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    if (m === "choir") return { target: V(0, H + 24, -200), az: 0, pol: 1.5, dist: 275, fov: 40, need: [0.6, 0.2], lens: true, min: 0.45, max: 1.15, swing: 0.6 };
    if (m === "beatbox") return { target: V(0, H + 92, soloAt.z + 40), az: Math.PI - 0.07, pol: 1.845, dist: 205, fov: 52, need: [0.32, 0.385], lens: true, min: 0.7, max: 1.1, swing: 0.35 };
    if (m === "bestiary") {
      const a = this.animals.get(creature), l = LOOKS[creature];
      if (a && l) {
        const s = Math.max(l.size, 20), c = a.group.localToWorld(V(l.mid[0], l.mid[1] + s * 0.03, 0));
        return { target: c, az: -0.78, pol: 1.43, dist: s * 2.75, fov: 32, need: [0.215, 0.17], min: 0.55, max: 2.2, swing: 1.1 };
      }
    }
    // the mouth is what is played: close enough to take hold of its parts
    if (m === "play") return { target: V(0, H + 28, soloAt.z), az: 0, pol: 1.5, dist: 112, fov: 30, need: [0.13, 0.142], min: 0.45, max: 1.9, swing: 1.6 };
    return { target: V(0, H + 25.5, soloAt.z), az: 0, pol: 1.5, dist: 112, fov: 30, need: [0.17, 0.225], min: 0.45, max: 1.6, swing: 1.6 };
  }
  /** The view's distance and lens for the room there is. */
  private fit(v: View): { dist: number; fov: number } {
    const i = this.inset, fw = Math.max(0.2, 1 - (i.left + i.right) / this.w), fh = Math.max(0.2, 1 - (i.top + i.bottom) / this.h);
    const k = Math.max(v.need[1] / fh, v.need[0] / ((this.w / this.h) * fw)), deg = 360 / Math.PI;
    return v.lens ? { dist: v.dist, fov: Math.min(84, Math.atan(k) * deg) } : { dist: (v.dist * k) / Math.tan(v.fov / deg), fov: v.fov };
  }

  setMode(m: Mode): void {
    this.view = this.viewFor(m);
    this.user = { az: 0, pol: 0, zoom: 1 };
    this.arrive = 0;
    this.words.clear();
    this.setEnv(m);
  }
  enter(): void {
    if (this.entered) return;
    this.entered = true;
    this.arrive = 0;
  }
  setDay(day: boolean): void { this.dayTo = day ? 1 : 0; }
  /** How much of the window the panels cover, so the singer stands in what is left. */
  setInset(i: Partial<Stage["inset"]>): void { Object.assign(this.inset, i); }

  resize = (): void => {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(devicePixelRatio || 1, this.tier === "high" ? 2 : this.tier === "mid" ? 1.5 : 1.25) * this.scale;
    // a very large window is drawn a little softer rather than slower
    const most = this.tier === "high" ? 4.2e6 : 2e6;
    if (w * h * this.dpr ** 2 > most) this.dpr = Math.sqrt(most / (w * h));
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.dpr);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.view = this.viewFor(useStore.getState().mode);
    POINT_PX.value = (h * this.dpr) / 2;
  };

  private place(dt: number): void {
    const v = this.view, a = this.at, rate = this.still.matches ? 60 : 0.9 + 2.6 * this.arrive;
    this.arrive = Math.min(1, this.arrive + dt * 0.55);
    if (this.entered) {
      const e = (x: number, y: number) => damp(x, y, rate, dt);
      a.target.set(e(a.target.x, v.target.x), e(a.target.y, v.target.y), e(a.target.z, v.target.z));
      let az = v.az + this.user.az;
      // the short way round
      while (az - a.az > Math.PI) a.az += Math.PI * 2;
      while (az - a.az < -Math.PI) a.az -= Math.PI * 2;
      a.az = e(a.az, az);
      a.pol = e(a.pol, clamp(v.pol + this.user.pol, 0.75, 1.92));
      const f = this.fit(v);
      a.dist = e(a.dist, f.dist * this.user.zoom);
      a.fov = e(a.fov, f.fov);
    } else if (!this.still.matches) {
      a.az = 0.05 + Math.sin(this.t * 0.07) * 0.12;
      a.target.x = Math.sin(this.t * 0.05) * 20;
    }
    const c = this.camera, sp = Math.sin(a.pol);
    c.position.set(a.target.x + Math.sin(a.az) * sp * a.dist, Math.max(12, a.target.y + Math.cos(a.pol) * a.dist), a.target.z + Math.cos(a.az) * sp * a.dist);
    // stay inside the walls
    c.position.x = clamp(c.position.x, -372, 372);
    c.position.z = clamp(c.position.z, -800, 850);
    c.lookAt(a.target);
    c.fov = a.fov;
    const i = this.entered ? this.inset : { right: 0, bottom: 0, left: 0, top: 0 };
    this.insetNow.x = damp(this.insetNow.x, (i.right - i.left) / 2, 5, dt);
    this.insetNow.y = damp(this.insetNow.y, (i.bottom - i.top) / 2, 5, dt);
    c.setViewOffset(this.w, this.h, this.insetNow.x, this.insetNow.y, this.w, this.h);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    if (this.lens) {
      this.lens.u.near.value = c.near;
      this.lens.u.far.value = c.far;
      this.lens.u.focus.value = a.dist * (this.entered ? 1.12 : 3);
      this.lens.u.blur.value = damp(this.lens.u.blur.value, !this.entered ? 0 : useStore.getState().mode === "beatbox" ? 0.12 : useStore.getState().mode === "choir" ? 0.3 : 0.8, 2, dt);
    }
  }

  /** The solo singer's sound from live telemetry. */
  static sound(t: { pressureRms: ArrayLike<number>; flow: ArrayLike<number>; phLen: number; orLen: number; f0: number; voicing: number; glottalArea: ArrayLike<number>; outRms: number; noiseLevel: number; noiseNode: number }): Sound {
    let open = 0;
    for (let i = 0; i < t.glottalArea.length; i++) open += t.glottalArea[i];
    return { pressureRms: t.pressureRms, flow: t.flow, phLen: t.phLen, orLen: t.orLen, f0: t.f0, voicing: t.voicing, open: open / Math.max(1, t.glottalArea.length), out: t.outRms, noise: t.noiseLevel, noiseS: t.noiseNode };
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const real = (now - this.last) / 1000;
    if (real < 0.004) return;
    const dt = Math.min(0.05, real);
    this.last = now;
    this.t += dt;
    this.frameNo++;
    this.pace(real);
    const st = useStore.getState(), mode = st.mode;

    // ---- day and candlelight
    const d = this.chapel.day;
    if (Math.abs(d.value - this.dayTo) > 1e-3) {
      const s = Math.sign(this.dayTo - d.value) * dt * 0.55;
      d.value = Math.abs(this.dayTo - d.value) <= Math.abs(s) ? this.dayTo : d.value + s;
      if (Math.abs(d.value - this.envDay) > 0.24 || d.value === this.dayTo) this.reflect();
    }
    this.sun.intensity = 3.6 * d.value;
    this.candle.intensity = 9 * (1 - d.value) * (1 + 0.08 * Math.sin(this.t * 9) * Math.sin(this.t * 5.3));
    this.renderer.toneMappingExposure = 1.05 + 0.15 * (1 - d.value) + (mode === "bestiary" ? 0.35 : 0);
    this.chapel.update(this.still.matches ? 0 : this.t, (this.h * this.dpr) / 2, dt);
    this.chapel.crownUp = mode === "beatbox";
    this.chapel.haze.value = damp(this.chapel.haze.value, this.entered && mode === "choir" ? 0.4 : 1, 1.5, dt);

    // ---- the solo singer
    if (mode === "sing") tickSinging();
    const tele = engine.latest && sameBody(engine.latest.body, st.body) ? engine.latest : null;
    const a = tele ? VoiceModel.articFromArray(tele.t.artic) : st.artic;
    const model = getModel(st.body, st.started ? engine.sampleRate : 48000);
    const solo = this.solo, turned = mode === "beatbox" ? Math.PI - 0.62 : 0.92;
    solo.group.rotation.y = damp(solo.group.rotation.y, turned, 2.2, dt);
    const v = st.view;
    const far = mode === "bestiary" || mode === "beatbox";
    for (const s of [solo, ...this.choir]) {
      // light in a throat is drawn over everything: only for singers near enough to be looked into
      const near = s === solo ? mode !== "choir" && mode !== "bestiary" : !far;
      s.show(v.face, v.pressure && near, v.particles && near);
    }
    const soloSeen = mode !== "choir" && mode !== "bestiary";
    if (soloSeen || this.frameNo % 5 === 0) solo.update(model, a, model.frame(a), tele ? Stage.sound(tele.t) : null, soloSeen ? dt : dt * 5, this.still.matches ? 0 : 1);
    solo.setDay(d.value);
    const face = new THREE.Vector3(Math.sin(solo.group.rotation.y), 0, Math.cos(solo.group.rotation.y));
    this.words.update(!v.words ? null : mode === "sing" ? sungNow() : mode === "speak" ? spokenWordNow() : null, solo.lips, face, "#ffc65c", dt, 1.35);

    // ---- the choir
    const parts = mode === "choir" ? (this.parts?.() ?? null) : null;
    this.choir.forEach((s, i) => {
      s.setDay(d.value);
      if (mode === "bestiary" || mode === "beatbox") return;
      const every = mode === "choir" ? 1 : 6;
      if ((this.frameNo + i) % every) return;
      const p = parts?.[i] ?? null, body = p?.body ?? this.partBodies[i], m = getModel(body, 48000), art = p?.artic ?? restArtic(st.artic);
      s.update(m, art, m.frame(art), p && !p.muted ? p.sound : null, dt * every, this.still.matches ? 0 : 1);
      if (mode === "choir") {
        const f = new THREE.Vector3(Math.sin(s.group.rotation.y) * 0.3, 0.55, Math.cos(s.group.rotation.y) * 0.4);
        this.partWords[i].update((v.words && p?.word) || null, s.lips.clone().add(new THREE.Vector3(-13, 20, 6)), f, PART_WORDS[i], dt, 2);
      }
    });
    if (mode !== "choir") for (const w of this.partWords) w.clear(), w.update(null, solo.lips, face, "#fff", dt);

    // ---- the animals
    if (mode === "bestiary" || this.frameNo < 4) for (const [id, an] of this.animals) {
      an.setDay(d.value);
      const live = engine.latestCreature?.t.id === id && id === st.creature ? engine.latestCreature.t : null;
      if (!live && (this.frameNo + id.length) % 3) continue;
      an.update(live ?? this.resting(id), !!live, live ? dt : dt * 3);
    }

    // ---- the rose
    const step = tele && st.beat.playing ? tele.beatStep : -1;
    this.rose.update(this.t, dt, step, st.beat.playing);

    // ---- their voices light the stone
    const G = this.chapel.glowAt.value, C = this.chapel.glowColour.value;
    const put = (i: number, p: THREE.Vector3 | null, c: THREE.ColorRepresentation, v: number) => {
      if (p) G[i].copy(p);
      C[i].set(c).multiplyScalar(p ? v : 0);
    };
    if (mode === "choir") this.choir.forEach((s, i) => put(i, s.lips, PART_TINTS[i], s.loud * 0.5));
    else for (let i = 0; i < 4; i++) put(i, null, 0, 0);
    // a reading lamp over the table while the animals are looked at
    if (mode === "bestiary") put(3, toWorld(plan.table[0] + 0.9, plan.table[1], 1.75), "#ffd9a8", 0.55 + 0.2 * d.value);
    const an = this.animals.get(st.creature);
    if (mode === "bestiary" && an) put(4, an.group.localToWorld(new THREE.Vector3(...an.look.mouth, 0)), an.look.tint, an.loud * 0.45);
    else put(4, solo.lips, "#ffc48a", soloSeen ? solo.loud * 0.4 : 0);

    this.place(dt);
    if (this.composer) {
      this.lens!.u.time.value = this.still.matches ? 0 : this.t % 10;
      this.composer.render(dt);
    } else this.renderer.render(this.scene, this.camera);
    for (const f of this.afterFrame) f(dt);
  };

  private resting(id: string): CreatureTelemetry {
    const params = useStore.getState().cparams[id], key = id + JSON.stringify(params ?? {});
    let t = this.rest.get(key);
    if (!t) {
      if (this.rest.size > 40) this.rest.clear();
      this.rest.set(key, (t = creaturePreview(id, params)));
    }
    return t;
  }

  /** Falls to a coarser picture when frames run long, and climbs back when they don't. */
  private pace(dt: number): void {
    if (dt > 0.25 || document.hidden) return;
    if (dt > 1 / 38) (this.slow += dt), (this.fast = 0);
    else (this.fast += dt), (this.slow = Math.max(0, this.slow - dt * 0.7));
    if (this.slow > 1.4 && this.scale > 0.5) this.rescale(this.scale * 0.84);
    else if (this.fast > 14 && this.scale < 1 && this.climbs < 2) (this.climbs++, this.rescale(Math.min(1, this.scale / 0.84)));
  }
  private climbs = 0;
  private rescale(s: number): void {
    this.scale = s;
    this.slow = this.fast = 0;
    const v = this.view;
    this.resize();
    this.view = v;
  }

  // ------------------------------------------------------------------ pointer

  ray(x: number, y: number): THREE.Ray {
    const b = this.canvas.getBoundingClientRect(), r = new THREE.Raycaster();
    r.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2), this.camera);
    return r.ray;
  }
  screen(p: THREE.Vector3): { x: number; y: number; ahead: boolean } {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ahead: v.z < 1 };
  }
  handles(): (Handle & { x: number; y: number; ahead: boolean })[] {
    if (!this.solo) return [];
    return this.solo.handles.map((h) => ({ ...h, ...this.screen(this.solo.inner.localToWorld(h.at.clone())) }));
  }

  /** where the solo singer's face is in the picture, 0..1 each way */
  focus(): { x: number; y: number } {
    const p = this.screen(this.solo.group.position.clone().add(new THREE.Vector3(0, 27, 0)));
    return { x: p.x / this.w, y: p.y / this.h };
  }

  onRose: ((ring: number, step: number) => void) | null = null;
  onCreature: ((id: string) => void) | null = null;
  onPart: ((i: number) => void) | null = null;

  private listen(): void {
    const c = this.canvas, down = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch = 0;
    addEventListener("resize", this.resize);
    c.addEventListener("pointerdown", (e) => {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      pinch = 0;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", (e) => {
      const m = useStore.getState().mode, p = down.get(e.pointerId);
      if (!p) {
        if (e.pointerType === "mouse") this.hover(e.clientX, e.clientY, m);
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      moved += Math.abs(dx) + Math.abs(dy);
      p.x = e.clientX;
      p.y = e.clientY;
      if (down.size === 2) {
        const [a, b] = [...down.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.zoom(pinch / d);
        pinch = d;
        return;
      }
      if (!this.entered) return;
      this.user.az = clamp(this.user.az - dx * 0.006, -this.view.swing, this.view.swing);
      this.user.pol = clamp(this.user.pol - dy * 0.004, -0.5, 0.35);
    });
    const up = (e: PointerEvent) => {
      if (down.delete(e.pointerId) && moved < 8 && e.type === "pointerup" && this.entered) this.click(e.clientX, e.clientY);
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (this.entered) this.zoom(Math.exp(clamp(e.deltaY, -80, 80) * 0.0018));
    }, { passive: false });
    c.addEventListener("webglcontextlost", (e) => e.preventDefault());
  }
  private zoom(k: number): void {
    this.user.zoom = clamp(this.user.zoom * k, this.view.min, this.view.max);
  }
  /** Turn the camera from the keyboard. */
  turn(dx: number, dy: number): void {
    this.user.az = clamp(this.user.az + dx, -this.view.swing, this.view.swing);
    this.user.pol = clamp(this.user.pol + dy, -0.5, 0.35);
  }
  private beast(x: number, y: number): string | null {
    const r = this.ray(x, y);
    let best: string | null = null, bd = Infinity;
    for (const [id, a] of this.animals) {
      const l = a.look, c = a.group.localToWorld(new THREE.Vector3(...l.mid, 0)), q = r.distanceToPoint(c);
      const d = r.origin.distanceTo(c);
      if (q < l.size * 0.36 && d < bd) (bd = d), (best = id);
    }
    return best;
  }
  private part(x: number, y: number): number {
    const r = this.ray(x, y);
    return this.choir.findIndex((s) => r.distanceToPoint(s.group.position.clone().add(new THREE.Vector3(0, 24, 0))) < 18);
  }
  private hover(x: number, y: number, m: Mode): void {
    if (!this.entered) return;
    let on = false;
    if (m === "beatbox") {
      this.rose.hover = this.hitSolo(x, y) ? [-1, -1] : this.rose.pick(this.ray(x, y));
      on = this.rose.hover[0] !== -1;
    } else if (m === "bestiary") on = this.beast(x, y) !== null;
    else if (m === "choir") on = this.part(x, y) >= 0;
    this.canvas.style.cursor = on ? "pointer" : "grab";
  }
  private hitSolo(x: number, y: number): boolean {
    return this.ray(x, y).distanceToPoint(this.solo.group.position.clone().add(new THREE.Vector3(0, 27, 0))) < 11;
  }
  private click(x: number, y: number): void {
    const m = useStore.getState().mode;
    if (m === "beatbox" && !this.hitSolo(x, y)) {
      const [r, s] = this.rose.pick(this.ray(x, y));
      if (r !== -1) this.onRose?.(r, s);
    } else if (m === "bestiary") {
      const id = this.beast(x, y);
      if (id) this.onCreature?.(id);
    } else if (m === "choir") {
      const i = this.part(x, y);
      if (i >= 0) this.onPart?.(i);
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    removeEventListener("resize", this.resize);
    this.renderer.dispose();
  }
}

/** a waiting chorister: lips together, whatever the solo mouth is doing */
let waiting: HumanArtic | null = null;
function restArtic(a: HumanArtic): HumanArtic {
  return (waiting ??= { ...a, jaw: 0.15, lipAp: -0.05 });
}
export const creatureIds = CREATURES.map((c) => c.id);
