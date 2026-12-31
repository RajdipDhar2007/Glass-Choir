/** The materials the singers are made of. */
import * as THREE from "three";

export type Tier = "low" | "mid" | "high";

/** Fine waves and seeds in hand-blown glass, as a tangent-space normal map. */
function blownNormal(size = 256): THREE.DataTexture {
  const h = new Float32Array(size * size);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const waves = Array.from({ length: 26 }, () => ({ a: Math.round(rnd() * 5 - 2.5), b: Math.round(rnd() * 9 - 4.5), p: rnd() * 6.283, k: 0.3 + rnd() }));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const w of waves) v += w.k * Math.sin(((x * w.a + y * w.b) / size) * 6.2832 + w.p);
      h[y * size + x] = v;
    }
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (i: number, j: number) => h[((j + size) % size) * size + ((i + size) % size)];
      const nx = (at(x - 1, y) - at(x + 1, y)) * 0.9, ny = (at(x, y - 1) - at(x, y + 1)) * 0.9, l = Math.hypot(nx, ny, 1);
      d.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, (1 / l) * 127 + 128, 255], (y * size + x) * 4);
    }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
let blown: THREE.DataTexture | null = null;
export const blownGlass = () => (blown ??= blownNormal());

/** The clear outer glass. `tint` is the colour light picks up on its way through. */
export function shellMaterial(tint: THREE.ColorRepresentation, tier: Tier, o: { thickness?: number; depth?: number } = {}): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.035,
    metalness: 0,
    ior: 1.52,
    transmission: 1,
    thickness: o.thickness ?? 2.4,
    attenuationColor: new THREE.Color(tint),
    attenuationDistance: o.depth ?? 6,
    specularIntensity: 1,
    envMapIntensity: 1.7,
    iridescence: tier === "low" ? 0 : 0.22,
    iridescenceIOR: 1.35,
    iridescenceThicknessRange: [180, 420],
  });
  if (tier === "low") {
    // no second render of the scene for phones that can't afford one: a tinted, mirror-edged film
    m.transmission = 0;
    m.transparent = true;
    m.opacity = 0.46;
    m.color = new THREE.Color(tint).lerp(new THREE.Color(0xffffff), 0.35);
  }
  // what glows inside is drawn over the glass afterwards, so the shell leaves no depth
  m.depthWrite = false;
  return m;
}

/** Models are stored in small whole numbers and scaled up by their node: the glass's thickness must not be. */
export const thick = (m: THREE.MeshPhysicalMaterial, mesh: THREE.Object3D) => ((m.thickness /= mesh.scale.x || 1), m);

/**
 * What a thin shell of glass adds to the picture beside what it refracts: a dark edge where the eye
 * looks along the wall, a bright line inside it, and the faint milkiness that catches the sun and
 * lets a face be read. Drawn over the shell as light plus shade.
 */
export function rimMaterial(tint: THREE.ColorRepresentation): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { tint: { value: new THREE.Color(tint) }, level: { value: 0 }, day: { value: 1 }, sun: { value: SUNWARD } },
    vertexShader: `
      #include <common>
      #include <morphtarget_pars_vertex>
      varying vec3 vN; varying vec3 vV; varying vec3 vL; uniform vec3 sun;
      void main(){
        #include <beginnormal_vertex>
        #include <morphinstance_vertex>
        #include <morphnormal_vertex>
        #include <begin_vertex>
        #include <morphtarget_vertex>
        vec4 mv = modelViewMatrix * vec4(transformed,1.);
        vN = normalize(normalMatrix*objectNormal); vV = normalize(-mv.xyz); vL = normalize((viewMatrix*vec4(sun,0.)).xyz);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      uniform vec3 tint; uniform float level; uniform float day; varying vec3 vN; varying vec3 vV; varying vec3 vL;
      void main(){
        vec3 n = normalize(vN), v = normalize(vV); float f = 1.-clamp(dot(n,v),0.,1.);
        float wrap = pow(clamp(dot(n,vL)*.55+.45,0.,1.),2.2), back = pow(clamp(dot(-n,vL)*.5+.5,0.,1.),3.);
        float line = smoothstep(.80,.93,f)*(1.-smoothstep(.95,1.,f)), shade = smoothstep(.45,.98,f)*.5;
        vec3 sunny = mix(vec3(.95,.62,.34), vec3(1.05,.92,.74), day);
        vec3 c = sunny*mix(tint,vec3(1.),.35)*(wrap*.20+back*.05+pow(f,3.)*.16) + mix(tint,vec3(1.),.6)*sunny*line*.34 + tint*level*(pow(f,1.7)*.55+.05);
        gl_FragColor = vec4(c, shade);
      }`,
  });
}
/** towards the sun, in the world (set by the chapel) */
export const SUNWARD = new THREE.Vector3(0.82, 0.51, -0.26);
/** The shell's depth, laid down before any outline is drawn: what stands behind is seen only through the glass, and the lens knows the glass is near. */
export const sealMaterial = () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });

/** Wet, coloured, solid glass for the parts inside. */
export function organ(colour: THREE.ColorRepresentation, o: { rough?: number; glow?: number; bump?: boolean } = {}): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: colour, roughness: o.rough ?? 0.32, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1, emissive: colour, emissiveIntensity: o.glow ?? 0.05, side: THREE.DoubleSide });
  if (o.bump) {
    m.normalMap = blownGlass().clone();
    m.normalMap.repeat.set(3, 6);
    m.normalMap.needsUpdate = true;
    m.normalScale.set(0.22, 0.22);
  }
  return m;
}
export const gilt = () => new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.28, envMapIntensity: 1.5 });

/** half the drawing buffer's height, for sizing points of light in centimetres */
export const POINT_PX = { value: 400 };

/** Glowing air: soft overlapping lights along a passage, each as wide as the passage is there. */
export class Air {
  readonly points: THREE.Points;
  private readonly pos: THREE.BufferAttribute;
  private readonly col: THREE.BufferAttribute;
  private readonly size: THREE.BufferAttribute;
  constructor(n: number, px: { value: number }, gain = 1) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", (this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3)));
    g.setAttribute("tone", (this.col = new THREE.BufferAttribute(new Float32Array(n * 3), 3)));
    g.setAttribute("size", (this.size = new THREE.BufferAttribute(new Float32Array(n), 1)));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { px, gain: { value: gain } },
      vertexShader: "attribute vec3 tone; attribute float size; uniform float px; varying vec3 c; void main(){ c = tone; vec4 m = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*m; gl_PointSize = clamp(size*2.6*length(modelViewMatrix[0].xyz)*px*projectionMatrix[1][1]/-m.z, 1., 400.); }",
      fragmentShader: "uniform float gain; varying vec3 c; void main(){ float d = length(gl_PointCoord-.5)*2.; float a = exp(-d*d*4.6)*(1.-smoothstep(.75,1.,d)); gl_FragColor = vec4(c*gain*a,1.); }",
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
  }
  /** `r`: half the passage's width; the light is evened out for how much its neighbours overlap (`gap` apart) */
  set(i: number, x: number, y: number, z: number, r: number, c: readonly number[], v: number, gap: number): void {
    const k = (v * gap) / Math.max(gap, r * 1.6);
    this.pos.setXYZ(i, x, y, z);
    this.col.setXYZ(i, c[0] * k, c[1] * k, c[2] * k);
    this.size.setX(i, r);
  }
  done(): void {
    this.pos.needsUpdate = this.col.needsUpdate = this.size.needsUpdate = true;
  }
}
