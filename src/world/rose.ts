/**
 * The rose window is the beat: ten rings of glass, one for each sound a beatboxer's mouth makes,
 * and sixteen petals for the sixteen steps of a bar. Lit petals sound as the light sweeps round.
 */
import * as THREE from "three";
import type { BeatStep, BeatRole } from "../wasm/types.ts";
import { plan, toWorld } from "./chapel.ts";
import { clamp } from "./geo.ts";

export const RINGS = 10, STEPS = 16;
const R0 = 0.2, R1 = 0.955, SCALLOP = 0.38;
export const ROLE_COLOUR: Record<BeatRole, string> = { kick: "#c21a2c", snare: "#f2a51e", hat: "#2f6fe0", perc: "#1f9a63", bass: "#8347c9" };

export class Rose {
  readonly mesh: THREE.Mesh;
  private readonly state: THREE.DataTexture;
  private readonly data = new Uint8Array(RINGS * STEPS * 4);
  private readonly hit = new Float32Array(RINGS * STEPS);
  private readonly u;
  private step = -1;
  private readonly radius = plan.rose[1] * 100;
  /** the cell under the pointer: [ring, step], or [-1, -1]; the hub is [-2, 0] */
  hover: [number, number] = [-1, -1];

  constructor(colours: string[], day: { value: number }) {
    this.state = new THREE.DataTexture(this.data, STEPS, RINGS);
    this.state.magFilter = this.state.minFilter = THREE.NearestFilter;
    this.u = {
      state: { value: this.state }, time: { value: 0 }, day, play: { value: 0 }, head: { value: -1 }, glow: { value: 1 },
      hover: { value: new THREE.Vector2(-1, -1) }, pal: { value: colours.map((c) => new THREE.Color(c)) },
    };
    const g = new THREE.CircleGeometry(this.radius + 3, 128);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: "varying vec2 p; void main(){ p = position.xy/" + this.radius.toFixed(1) + "; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `
        uniform sampler2D state; uniform float time; uniform float day; uniform float play; uniform float head; uniform float glow; uniform vec2 hover; uniform vec3 pal[${RINGS}]; varying vec2 p;
        float h2(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
        float vn(vec2 q){ vec2 i=floor(q), f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
        float lead(float d, float w){ float a = fwidth(d); return smoothstep(w-a, w+a, d); }
        void main(){
          float r = length(p), th = atan(p.x, p.y)/6.2831853; th = fract(th+1.);
          vec3 c = vec3(0.); float glass = 1.;
          if (r < ${R0}) {
            // the hub: a small rose that turns while the beat plays
            float a = th*8. + time*.12*play; float k = fract(a)-.5; float petal = .13+.045*cos(k*6.283);
            float d = min(abs(r-petal), abs(r-.062)); float spoke = abs(k)*r*.78/1.; bool inner = r < .062; bool leaf = r < petal;
            c = inner ? vec3(1.,.93,.78) : leaf ? vec3(.95,.62,.10)*(.8+.4*h2(vec2(floor(a),3.))) : vec3(.05,.16,.62);
            glass = lead(d,.0045); if (leaf && !inner) glass *= lead((.5-abs(k))*r*.78,.0045); glass *= lead(${R0}-r,.008);
            c *= .4+.45*play + (hover.x < -1.5 ? .6 : 0.);
          } else if (r > ${R1}) {
            float a = th*64.; float k = fract(a); c = mod(floor(a),2.) < 1. ? vec3(.93,.60,.10) : vec3(.62,.03,.06); c *= .55+.3*h2(vec2(floor(a),9.));
            glass = lead(min(k,1.-k)*r*.098,.0035)*lead(r-${R1},.006)*lead(1.-r,.004);
          } else {
            float s = th*16.+.5; float col = mod(floor(s),16.), k = fract(s)*2.-1.;
            float q = (r-${R0})/${(R1 - R0).toFixed(3)}*${RINGS}. - ${SCALLOP}*(1.-k*k) + ${SCALLOP}*step(r,0.);
            float ring = floor(q), f = fract(q); bool lost = ring < 0.; ring = clamp(ring, 0., ${RINGS - 1}.);
            vec4 st = texture2D(state, vec2((col+.5)/16., (ring+.5)/${RINGS}.)); vec3 base = pal[int(ring)];
            vec2 id = vec2(ring, col); float v = h2(id+4.); float streak = vn(p*vec2(22.,9.)+v*40.)*.5+vn(p*70.)*.25;
            float beat = 1.-abs(mod(col,4.))*.0; float quarter = mod(col,4.) < .5 ? 1. : .72;
            vec3 dimC = base*base*(.075+.10*v)*quarter + base*.022; vec3 lit = mix(base, vec3(1.,.96,.86), .07)*1.45;
            c = mix(dimC, lit, st.r)*(.72+.55*streak);
            float here = 1.-min(1., min(abs(col-head), 16.-abs(col-head))); c += (base*.30+vec3(.10,.08,.05))*here*play*step(-.5,head);
            c += (mix(base,vec3(1.,.9,.7),.4)*2.4)*st.g*(1.-.7*abs(f-.5));
            if (ring == hover.x && col == hover.y) c += base*.55+vec3(.12);
            if (lost) c = vec3(.75,.68,.5)*(.4+.2*v);
            float dr = min(f, 1.-f)*${((R1 - R0) / RINGS).toFixed(4)}, da = (1.-abs(k))*r*.196; float w = mod(col,4.) < .5 && k < 0. || mod(col,4.) > 2.5 && k > 0. ? .011 : .0062;
            glass = lead(dr,.0046)*lead(da,w)*lead(r-${R0},.006)*lead(${R1}-r,.006);
            c *= .7+.3*smoothstep(0.,.02,min(dr,da));
          }
          float back = mix(.34, 1.15, day);
          c = c*(back + (r<${R1}&&r>${R0} ? texture2D(state, vec2((mod(floor(th*16.+.5),16.)+.5)/16., .5)).r*0. : 0.))*glow;
          c = mix(vec3(.006), c, glass);
          gl_FragColor = vec4(c*1.7,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.position.copy(toWorld(0, plan.rose[2] - 0.2, plan.rose[0]));
    this.mesh.rotation.y = Math.PI;
    // lead profiles and a stone hub ring stand proud of the glass
    const stone = new THREE.MeshStandardMaterial({ color: 0x8b7a62, roughness: 0.9, envMapIntensity: 0.35 });
    for (const [r, w] of [[R0, 3.2], [R1, 2.4]] as const) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r * this.radius, w, 8, 96), stone);
      t.position.z = 1.5;
      this.mesh.add(t);
    }
    const bar = new THREE.CylinderGeometry(1.5, 1.5, (R1 - R0) * this.radius, 8);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(bar, stone), a = ((i * 4 - 0.5) / STEPS) * Math.PI * 2;
      b.position.set(Math.sin(a) * ((R0 + R1) / 2) * this.radius, Math.cos(a) * ((R0 + R1) / 2) * this.radius, 1.5);
      b.rotation.z = -a;
      this.mesh.add(b);
    }
  }

  setSteps(steps: readonly (BeatStep | null)[], ids: readonly string[]): void {
    for (let r = 0; r < RINGS; r++) for (let s = 0; s < STEPS; s++) this.data[(r * STEPS + s) * 4] = steps[s]?.id === ids[r] ? 255 : 0;
    this.state.needsUpdate = true;
  }

  /** Where a ray meets the window: a cell, the hub, or nothing. */
  pick(ray: THREE.Ray): [number, number] {
    const m = this.mesh.matrixWorld.clone().invert(), l = ray.clone().applyMatrix4(m);
    if (Math.abs(l.direction.z) < 1e-4) return [-1, -1];
    const t = -l.origin.z / l.direction.z;
    if (t < 0) return [-1, -1];
    const x = (l.origin.x + l.direction.x * t) / this.radius, y = (l.origin.y + l.direction.y * t) / this.radius, r = Math.hypot(x, y);
    if (r < R0) return [-2, 0];
    if (r > R1) return [-1, -1];
    const s = ((Math.atan2(x, y) / (2 * Math.PI) + 1) % 1) * STEPS + 0.5, k = (s % 1) * 2 - 1;
    const q = ((r - R0) / (R1 - R0)) * RINGS - SCALLOP * (1 - k * k);
    return q < 0 ? [-1, -1] : [clamp(Math.floor(q), 0, RINGS - 1), Math.floor(s) % STEPS];
  }

  /** `step`: the one sounding (−1 when stopped). */
  update(t: number, dt: number, step: number, playing: boolean): void {
    if (step !== this.step) {
      this.step = step;
      if (step >= 0) for (let r = 0; r < RINGS; r++) if (this.data[(r * STEPS + step) * 4]) this.hit[r * STEPS + step] = 1;
    }
    let any = false;
    for (let i = 0; i < this.hit.length; i++) if (this.hit[i] > 0) {
      this.hit[i] = Math.max(0, this.hit[i] - dt * 3.4);
      this.data[i * 4 + 1] = this.hit[i] * 255;
      any = true;
    }
    if (any) this.state.needsUpdate = true;
    this.u.time.value = t;
    this.u.play.value += ((playing ? 1 : 0) - this.u.play.value) * Math.min(1, dt * 5);
    this.u.head.value = step;
    this.u.hover.value.set(...this.hover);
  }
}
