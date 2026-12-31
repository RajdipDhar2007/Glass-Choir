/** Words of light: what is being sung leaves the lips and drifts up into the vault. */
import * as THREE from "three";

interface Puff { mesh: THREE.Sprite; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; age: number; held: boolean; key: unknown; wide: number }

export class Words {
  readonly group = new THREE.Group();
  private readonly pool: Puff[] = [];

  constructor(n = 7) {
    for (let i = 0; i < n; i++) {
      const c = document.createElement("canvas");
      c.width = 768;
      c.height = 160;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
      mesh.visible = false;
      mesh.renderOrder = 20;
      mesh.center.set(0, 0.5);
      this.group.add(mesh);
      this.pool.push({ mesh, ctx: c.getContext("2d")!, tex, age: 9, held: false, key: null, wide: 1 });
    }
  }

  /** `now`: the syllable sounding; `at`: the lips; `dir`: where the face looks (world). */
  update(now: { key: unknown; text: string } | null, at: THREE.Vector3, dir: THREE.Vector3, colour: string, dt: number, size = 1): void {
    const top = this.pool.find((p) => p.held);
    if (top && (!now || now.key !== top.key)) top.held = false;
    if (now && (!top || top.key !== now.key)) {
      const p = this.pool.reduce((a, b) => (b.age > a.age ? b : a));
      p.key = now.key;
      p.held = true;
      p.age = 0;
      const c = p.ctx, w = c.canvas.width, h = c.canvas.height, text = now.text === "~" ? "" : now.text;
      c.clearRect(0, 0, w, h);
      let px = 96;
      c.font = `500 ${px}px Grenze, serif`;
      const m = c.measureText(text).width;
      if (m > w - 40) (px *= (w - 40) / m), (c.font = `500 ${px}px Grenze, serif`);
      p.wide = Math.min(w - 40, m) / w;
      c.textBaseline = "middle";
      c.shadowColor = colour;
      c.shadowBlur = 26;
      c.fillStyle = colour;
      c.fillText(text, 20, h / 2);
      c.shadowBlur = 8;
      c.fillStyle = "#fff4dc";
      c.fillText(text, 20, h / 2);
      p.tex.needsUpdate = true;
      p.mesh.position.copy(at).addScaledVector(dir, 2.5);
      p.mesh.userData.dir = dir.clone();
    }
    for (const p of this.pool) {
      if (!p.held) p.age += dt / 1.7;
      p.mesh.visible = p.age < 1;
      if (!p.mesh.visible) continue;
      const d = p.mesh.userData.dir as THREE.Vector3;
      p.mesh.position.addScaledVector(d, dt * (p.held ? 1.2 : 9)).add(new THREE.Vector3(0, dt * (p.held ? 0.5 : 9 + p.age * 16), 0));
      const s = size * (1 + p.age * 0.35);
      p.mesh.scale.set(28 * s, 5.83 * s, 1);
      p.mesh.material.opacity = (1 - p.age) ** 1.4;
    }
  }

  clear(): void {
    for (const p of this.pool) (p.age = 9), (p.held = false), (p.key = null);
  }
}
