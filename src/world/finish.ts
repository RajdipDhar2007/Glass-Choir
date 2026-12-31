/** The lens: the far end of the chapel falls softly out of focus, then a little halation, grain and vignette. */
import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";

export class LensPass extends Pass {
  readonly u = {
    img: { value: null as THREE.Texture | null }, depth: { value: null as THREE.Texture | null }, px: { value: new THREE.Vector2() },
    near: { value: 1 }, far: { value: 3000 }, focus: { value: 120 }, blur: { value: 1 }, time: { value: 0 },
  };
  private readonly quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: this.u,
    depthTest: false,
    depthWrite: false,
    vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy,0.,1.); }",
    fragmentShader: `
      #include <packing>
      uniform sampler2D img; uniform sampler2D depth; uniform vec2 px; uniform float near; uniform float far; uniform float focus; uniform float blur; uniform float time; varying vec2 v;
      float dist(vec2 u){ return -perspectiveDepthToViewZ(texture2D(depth,u).x, near, far); }
      float coc(float d){ return clamp((1.-focus/d)*1.25-.12, 0., 1.)*blur; }
      void main(){
        float c0 = coc(dist(v)); vec4 sum = texture2D(img,v); float w = 1.; vec3 L = vec3(.2126,.7152,.0722);
        if (c0 > .02) {
          // a brilliant point counts for less the brighter it is, or its few hits would show as speckle
          w = 1./(1.+dot(sum.rgb,L)*1.5); sum *= w;
          float r = c0*px.y*.0105; float a0 = fract(sin(dot(v,vec2(12.98,78.23)))*43758.5)*6.283;
          for (int i=0;i<26;i++){ float t = (float(i)+.5)/26., a = a0+float(i)*2.39996; vec2 o = vec2(cos(a),sin(a))*sqrt(t)*r/px; float c = coc(dist(v+o)); float k = min(1.,c/max(c0,.001)); vec4 s = min(texture2D(img,v+o),vec4(9.)); k /= 1.+dot(s.rgb,L)*1.5; sum += s*k; w += k; }
        }
        vec3 c = min((sum/w).rgb, vec3(5.));
        float l = dot(c,vec3(.2126,.7152,.0722)); c = max(mix(vec3(l),c,1.16),0.); c *= pow(max(l,1e-4)/.18,.16);
        vec2 q = v-.5; c *= 1.-dot(q,q)*.62;
        c += (fract(sin(dot(v*px+time,vec2(12.9898,78.233)))*43758.5453)-.5)*.012*(c+.05);
        gl_FragColor = vec4(c,1.);
      }`,
  }));

  override render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    this.u.img.value = read.texture;
    this.u.depth.value = read.depthTexture;
    this.u.px.value.set(read.width, read.height);
    r.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(r);
  }
}
