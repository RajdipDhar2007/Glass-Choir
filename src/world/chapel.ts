/**
 * The chapel: stone modelled and path-traced in Blender, its light baked for noon and for
 * candlelight and mixed here; stained glass, sunbeams, dust and flames are live.
 */
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Tier } from "./glass.ts";
import PLAN from "./chapel.json";

/** chapel metres (z up) → world centimetres (y up) */
export const toWorld = (x: number, y: number, z: number) => new THREE.Vector3(x * 100, z * 100, -y * 100);
export const plan = PLAN as unknown as { flames: [number, number, number][]; head: [number, number]; choir: [number, number][]; table: [number, number, number]; rose: [number, number, number]; plinth: number; tableTop: number };
export const SUN = new THREE.Vector3(-Math.cos((32 * Math.PI) / 180), -Math.sin((32 * Math.PI) / 180), 0.27).normalize();
const base = import.meta.env.BASE_URL + "chapel/";

/** lights the stone catches from the singers themselves */
export const GLOWS = 5;

export class Chapel {
  readonly group = new THREE.Group();
  /** what moves in the air: hidden while the surroundings are photographed for reflections */
  readonly air = new THREE.Group();
  /** 1 = noon, 0 = candlelight */
  readonly day = { value: 1 };
  private readonly time = { value: 0 };
  private readonly flicker = { value: 1 };
  readonly glowAt = { value: Array.from({ length: GLOWS }, () => new THREE.Vector3(0, -1e5, 0)) };
  readonly glowColour = { value: Array.from({ length: GLOWS }, () => new THREE.Color(0)) };
  private readonly px = { value: 400 };
  /** how far the nave's crown of candles is winched up, out of the rose window's way (cm) */
  private readonly lift = { value: 0 };
  crownUp = false;
  /** how thick the sunbeams hang: thinner where the camera looks along them */
  readonly haze = { value: 1 };
  readonly panes: THREE.Mesh[] = [];
  windows!: THREE.Texture;

  async load(gltf: GLTFLoader, tier: Tier, aniso: number, progress: () => void): Promise<void> {
    const tl = new THREE.TextureLoader();
    const tex = async (n: string, srgb: boolean, tile = true) => {
      const t = await tl.loadAsync(base + n);
      t.flipY = false;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      if (tile) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      progress();
      return t;
    };
    const keys = ["ashlar", "plain", "floor", "wood"] as const;
    const [model, windows, ...rest] = await Promise.all([
      gltf.loadAsync(import.meta.env.BASE_URL + "models/chapel.glb").then((m) => (progress(), m)),
      tex(tier === "low" ? "windows-small.webp" : "windows.webp", true, false),
      ...keys.flatMap((k) => [tex(`${k}.webp`, true), tex(`${k}-nr.webp`, false)]),
      ...["walls", "trim", "floor"].flatMap((k) => [tex(`${k}-day.webp`, false, false), tex(`${k}-night.webp`, false, false)]),
    ]);
    this.windows = windows;
    const map = Object.fromEntries(keys.map((k, i) => [k, { map: rest[i * 2], nr: rest[i * 2 + 1] }]));
    const light = Object.fromEntries(["walls", "trim", "floor"].map((k, i) => [k, { day: rest[8 + i * 2], night: rest[9 + i * 2] }]));

    const made = new Map<string, THREE.Material>();
    const stone = (group: string, key: string): THREE.Material => {
      const id = group + key, had = made.get(id);
      if (had) return had;
      const t = map[key as "plain"], L = light[group];
      const m = new THREE.MeshStandardMaterial({ map: t?.map ?? null, roughness: 1, envMapIntensity: key === "floor" ? 0.75 : key === "wood" ? 0.45 : 0.12 });
      if (key === "ashlar") m.color.setScalar(1.12);
      if (key === "plain") m.color.setRGB(1.3, 1.28, 1.22);
      if (key === "wood") m.color.setRGB(1.05, 0.92, 0.84);
      if (key === "metal") Object.assign(m, { color: new THREE.Color(0xc7923a), metalness: 1, roughness: 0.3, envMapIntensity: 1.3 });
      if (key === "wax") Object.assign(m, { color: new THREE.Color(0xf1e6cc), roughness: 0.5, emissive: new THREE.Color(0xff9a3c), emissiveIntensity: 0.12 });
      m.lightMap = L.day;
      L.day.channel = 1;
      if (t) m.normalMap = t.nr;
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { nightMap: { value: L.night }, day: this.day, flicker: this.flicker, glowAt: this.glowAt, glowColour: this.glowColour, lift: this.lift });
        const none = (c: string) => c.replaceAll("NUM_DIR_LIGHTS", "0").replaceAll("NUM_POINT_LIGHTS", "0").replaceAll("NUM_SPOT_LIGHTS", "0");
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; uniform float lift;").replace("#include <project_vertex>", "#include <project_vertex>\nvW = (modelMatrix*vec4(transformed,1.)).xyz;" + (group === "trim" ? "\nif (lift > 0. && length(vW.xz-vec2(0.,550.)) < 105. && vW.y > 390. && vW.y < 900.) { vW.y += lift*(1.-smoothstep(440.,900.,vW.y)); mvPosition = viewMatrix*vec4(vW,1.); gl_Position = projectionMatrix*mvPosition; }" : ""));
        s.fragmentShader = s.fragmentShader
          .replace("#include <common>", `#include <common>\nvarying vec3 vW; uniform sampler2D nightMap; uniform float day; uniform float flicker; uniform vec3 glowAt[${GLOWS}]; uniform vec3 glowColour[${GLOWS}];`)
          // one picture carries the normal (red, green) and the roughness (blue)
          .replace("#include <roughnessmap_fragment>", t ? `float roughnessFactor = clamp(texture2D(normalMap, vNormalMapUv).b*${key === "floor" ? "1.05-.12" : key === "wood" ? ".9" : "1.05"}, .08, 1.);` : "float roughnessFactor = roughness;")
          .replace("#include <normal_fragment_maps>", t ? "vec2 nxy = texture2D(normalMap, vNormalMapUv).xy*2.-1.; vec3 mapN = vec3(nxy*1.1, sqrt(max(0.,1.-dot(nxy,nxy)))); normal = normalize(tbn*mapN);" : "")
          // the light here is all baked: the live sun is only for the glass
          .replace("#include <lights_fragment_begin>", none(THREE.ShaderChunk.lights_fragment_begin))
          .replace("#include <lights_fragment_maps>", `
            vec3 dl = texture2D(lightMap, vLightMapUv).rgb, nl = texture2D(nightMap, vLightMapUv).rgb;
            vec3 baked = dl*dl*26.*.45*day + nl*nl*1.5*(1.-day)*flicker;
            for (int i=0;i<${GLOWS};i++){ vec3 d = glowAt[i]-vW; float r2 = dot(d,d); vec3 wn = inverseTransformDirection(normal, viewMatrix); baked += glowColour[i]*max(0.,dot(wn,d)/sqrt(r2))*2500./(r2+900.); }
            irradiance += baked*PI;
            #if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
              float seen = clamp(dot(baked,vec3(.333))*1.1+.06, 0., 1.);
              radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )*seen;
            #endif`);
      };
      made.set(id, m);
      return m;
    };
    model.scene.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    model.scene.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    for (const m of meshes) {
      const owner = [m.name, m.parent?.name ?? ""].join(" ");
      const pane = owner.match(/pane_(\d+)/);
      if (pane) {
        m.material = this.paneMaterial();
        m.name = `pane_${pane[1]}`;
        this.panes.push(m);
      } else {
        const g = ["walls", "trim", "floor"].find((k) => owner.includes(k))!;
        m.material = stone(g, (m.material as THREE.Material).name.replace(/_$/, ""));
      }
      m.matrixAutoUpdate = false;
    }
    model.scene.scale.setScalar(100);
    this.group.add(model.scene);
    this.flames(tier);
    this.beams(tier);
    this.dust(tier === "low" ? 500 : tier === "mid" ? 1400 : 2600);
    this.group.add(this.air);
  }

  private pm: THREE.ShaderMaterial | null = null;
  private paneMaterial(): THREE.ShaderMaterial {
    return (this.pm ??= new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { map: { value: this.windows }, day: this.day, time: this.time },
      vertexShader: "varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }",
      // brighter towards the sun's side of the chapel, a slow drift of cloud across it; at night a little moon and candle
      fragmentShader: `uniform sampler2D map; uniform float day; uniform float time; varying vec2 vUv; varying vec3 vW;
        void main(){ vec3 c = texture2D(map, vUv).rgb; float cloud = .9+.1*sin(time*.11+vW.y*.004+vW.z*.003);
          float sunny = mix(1.,1.5,smoothstep(100.,380.,vW.x));
          vec3 d = c*(1.9*sunny*cloud); vec3 n = c*vec3(.16,.2,.42)*.55 + c*vec3(.10,.05,.02);
          gl_FragColor = vec4(mix(n,d,day),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
  }

  private flames(tier: Tier): void {
    const n = plan.flames.length, g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = new Float32Array(n * 4);
    plan.flames.forEach((p, i) => at.set([...toWorld(...p).toArray(), Math.random() * 50], i * 4));
    g.setAttribute("at", new THREE.InstancedBufferAttribute(at, 4));
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: this.time, day: this.day, lift: this.lift },
      vertexShader: `attribute vec4 at; uniform float lift; uniform float time; varying vec2 q; varying float ph; varying float halo;
        void main(){ ph = at.w; halo = 0.; q = position.xy; vec3 c = at.xyz; if (length(c.xz-vec2(0.,550.)) < 105. && c.y > 400.) c.y += lift*.99; vec4 m = viewMatrix*vec4(c,1.);
          vec3 up = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz), side = normalize(cross(up, vec3(0.,0.,1.)));
          float s = .5+.5*sin(time*7.+ph)*.3; m.xyz += side*position.x*5.5 + up*(position.y*11.-3.4);
          gl_Position = projectionMatrix*m; }`,
      fragmentShader: `uniform float time; uniform float day; varying vec2 q; varying float ph;
        void main(){ float y = q.y*11.-3.4, x = q.x*5.5; float w = sin(time*9.+ph+y*1.3)*.10*max(y,0.)*.35 + sin(time*4.3+ph*2.)*.05*max(y,0.);
          float h = 3.6+.35*sin(time*6.+ph*3.)+.2*sin(time*17.+ph); float t = clamp((y+.35)/h,0.,1.); float r = .62*sqrt(max(0.,t+.08))*pow(1.-t,.75)*1.9;
          float d = abs(x-w)/max(r,.02); float body = (1.-smoothstep(.55,1.,d))*step(-.35,y)*step(y,h);
          vec3 c = mix(vec3(1.,.42,.08), vec3(1.,.86,.52), smoothstep(1.,.2,d)*(1.-t*.5)); c = mix(c, vec3(.12,.25,1.), smoothstep(.18,.0,t)*.55);
          float glow = exp(-(x*x+(y-1.2)*(y-1.2))*.22)*.16;
          float k = mix(1.,.55,day); gl_FragColor = vec4((c*body*3.4 + vec3(1.,.5,.16)*glow)*k,1.); }`,
    });
    const f = new THREE.Mesh(g, m);
    f.frustumCulled = false;
    f.renderOrder = 3;
    this.air.add(f);
    void tier;
  }

  /** Sunlight through each south window, coloured by the glass it came through, hanging in the dusty air. */
  private beams(tier: Tier): void {
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { map: { value: this.windows }, day: this.day, time: this.time, haze: this.haze },
      vertexShader: "attribute vec2 guv; attribute float run; varying vec2 g; varying float r; varying vec3 vW; void main(){ g = guv; r = run; vW = position; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform sampler2D map; uniform float day; uniform float time; uniform float haze; varying vec2 g; varying float r; varying vec3 vW;
        float n3(vec3 p){ return sin(p.x*1.7+sin(p.y*2.1+time*.21))*sin(p.y*1.3+sin(p.z*1.9-time*.17))*sin(p.z*1.1+p.x*.7+time*.13); }
        void main(){ vec3 c = texture2D(map, g, 4.5+r*1.5).rgb; float dusty = .62+.38*n3(vW*.022)+.2*n3(vW*.06);
          float f = smoothstep(0.,.06,r)*(1.-smoothstep(.45,1.,r)); gl_FragColor = vec4(c*max(0.,dusty)*f*.145*day*haze,1.); }`,
    });
    const slices = tier === "low" ? 3 : 7, pos: number[] = [], guv: number[] = [], run: number[] = [], ix: number[] = [];
    for (const p of this.panes) {
      const id = Number(p.name.split("_")[1]);
      if (id < 4 || id > 7) continue;
      const box = new THREE.Box3().setFromObject(p), col = id % 7, row = Math.floor(id / 7);
      for (let i = 0; i < slices; i++) {
        const u = (i + 0.5) / slices, half = Math.abs(u - 0.5) * 2, z = THREE.MathUtils.lerp(box.max.z, box.min.z, u);
        const y0 = box.min.y, y1 = box.min.y + (box.max.y - box.min.y) * (0.7 + 0.3 * Math.sqrt(1 - half * half)), b = pos.length / 3;
        for (const r of [0, 0.5, 1]) for (const y of [y0, y1]) {
          pos.push(box.min.x + SUN.x * r * 900, y + SUN.y * r * 900, z + SUN.z * r * 900);
          guv.push((col + u) / 7, (row + 1 - (y - y0) / (box.max.y - y0)) / 2);
          run.push(r);
        }
        for (const o of [0, 2]) ix.push(b + o, b + o + 2, b + o + 1, b + o + 1, b + o + 2, b + o + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("guv", new THREE.Float32BufferAttribute(guv, 2));
    g.setAttribute("run", new THREE.Float32BufferAttribute(run, 1));
    g.setIndex(ix);
    const b = new THREE.Mesh(g, m);
    b.frustumCulled = false;
    b.renderOrder = 2;
    this.air.add(b);
  }

  /** Dust, each mote lit by whatever pane of glass the sun reaches it through. */
  private dust(n: number): void {
    const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) p.set([(Math.random() - 0.5) * 760, Math.random() * 520, -560 + Math.random() * 1440], i * 3);
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { map: { value: this.windows }, day: this.day, time: this.time, px: this.px, sun: { value: SUN } },
      vertexShader: `uniform sampler2D map; uniform float day; uniform float time; uniform float px; uniform vec3 sun; varying vec3 c;
        void main(){ vec3 p = position; float s = fract(sin(dot(position.xy,vec2(12.9,78.2)))*43758.5);
          p += vec3(sin(time*.13+s*40.),sin(time*.1+s*70.),cos(time*.11+s*20.))*18.; p.y = mod(p.y-time*(1.+s*2.),520.);
          float t = (400.-p.x)/-sun.x; vec3 w = p-sun*t; float z = -w.z+900.; float bay = floor(z/350.); float u = (z-bay*350.-175.)/150.+.5, v = (w.y-210.)/420.;
          c = vec3(.012,.013,.016)*(day+.25)+vec3(.03,.014,.005)*(1.-day);
          if (u>0.&&u<1.&&v>0.&&v<1.&&bay>=0.&&bay<4.) { float id = 4.+bay; float col = mod(id,7.), row = floor(id/7.); c += textureLod(map, vec2((col+u)/7.,(row+1.-v)/2.), 2.).rgb*day*1.3; }
          vec4 m = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*m; float z2 = -m.z; gl_PointSize = clamp((.35+s*.5)*px*projectionMatrix[1][1]/z2, 1., 7.); c *= smoothstep(20.,90.,z2)*(.5+s)*smoothstep(.0,1.2,(.35+s*.5)*px*projectionMatrix[1][1]/z2); }`,
      fragmentShader: "varying vec3 c; void main(){ float d = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(c*(1.-smoothstep(.3,1.,d)),1.); }",
    });
    const d = new THREE.Points(g, m);
    d.frustumCulled = false;
    d.renderOrder = 4;
    this.air.add(d);
  }

  update(t: number, px: number, dt = 0.016): void {
    this.lift.value += ((this.crownUp ? 185 : 0) - this.lift.value) * Math.min(1, dt * 1.1);
    this.time.value = t;
    this.px.value = px;
    this.flicker.value = 1 + 0.05 * Math.sin(t * 7.1) * Math.sin(t * 3.3) + 0.03 * Math.sin(t * 13.7);
  }
}
