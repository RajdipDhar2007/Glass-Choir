import { useRef } from "react";
import { ARTIC_KEYS, DEFAULT_SOURCE, NEUTRAL } from "../wasm/engine.ts";
import { sameBody, type BodyMix } from "../voice/body.ts";
import { useStore } from "../voice/store.ts";
import type { VoiceModel } from "../voice/analysis.ts";
import { C, line, noteName, text, useCanvas } from "./draw.ts";
import { voiceNow } from "./instruments.tsx";
import { Chip, KnobPages, Main, Section, useSpace, type KnobSpec } from "./parts.tsx";
import { SingerSection } from "./Singer.tsx";

export const pct = (v: number) => ({ value: String(Math.round(v * 100)), unit: "%" });
const cm = (v: number) => ({ value: v.toFixed(1), unit: "cm" }), signed = (v: number) => ({ value: `${v >= 0 ? "+" : ""}${v.toFixed(1)}`, unit: "cm" });

export function nearestVowel(m: VoiceModel, F1: number, F2: number): string {
  let best = "", d = Infinity;
  for (const v of m.vowels) {
    const q = Math.hypot(Math.log(F1 / v.F1) * 2.2, Math.log(F2 / v.F2));
    if (q < d) (d = q), (best = v.ipa);
  }
  return best;
}

/** The pane cut into one piece of glass per point: each keeps the part of it that is nearest. */
function quarry(pts: (readonly [number, number])[], w: number, h: number): Path2D[] {
  return pts.map(([x, y], k) => {
    let poly: [number, number][] = [[0, 0], [w, 0], [w, h], [0, h]];
    pts.forEach(([u, v], j) => {
      if (j === k) return;
      // cut off the side that is nearer to the other point
      const nx = u - x, ny = v - y, c = (u * u + v * v - x * x - y * y) / 2, side = (p: readonly number[]) => p[0] * nx + p[1] * ny - c, out: [number, number][] = [];
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
        if (sa <= 0) out.push(a);
        if (sa < 0 !== sb < 0 && sa !== sb) out.push([a[0] + ((b[0] - a[0]) * sa) / (sa - sb), a[1] + ((b[1] - a[1]) * sa) / (sa - sb)]);
      });
      poly = out;
    });
    const p = new Path2D();
    poly.forEach(([a, b], i) => (i ? p.lineTo(a, b) : p.moveTo(a, b)));
    p.closePath();
    return p;
  });
}

/** The vowels as this body makes them: each a pane of glass, lit when the mouth is at it. Drag between them. */
function VowelChart() {
  const drag = useRef(false), trail = useRef<{ F1: number; F2: number; t: number; body: BodyMix }[]>([]), quarries = useRef<{ id: string; paths: Path2D[] }>({ id: "", paths: [] }), pad = 18;
  const range = () => {
    // as wide as this body's own vowels, and a little over
    const v = voiceNow().m.vowels, a = v.map((q) => q.F1), b = v.map((q) => q.F2);
    return { f1: [Math.min(...a) * 0.9, Math.max(...a) * 1.1], f2: [Math.min(...b) * 0.9, Math.max(...b) * 1.08] };
  };
  const xy = (F1: number, F2: number, w: number, h: number) => {
    const r = range();
    return [pad + (Math.log(r.f2[1] / F2) / Math.log(r.f2[1] / r.f2[0])) * (w - 2 * pad), pad + (Math.log(F1 / r.f1[0]) / Math.log(r.f1[1] / r.f1[0])) * (h - 2 * pad)] as const;
  };
  const ref = useCanvas(({ ctx, w, h, now }) => {
    const { m, a, st } = voiceNow(), f = m.transfer(a).formants, live = f.length > 1 ? xy(f[0], f[1], w, h) : null, near = live ? nearestVowel(m, f[0], f[1]) : "";
    const at = m.vowels.map((v) => ({ v, p: xy(v.F1, v.F2, w, h) }));
    // each vowel's territory is a quarry of glass, leaded along the lines halfway to its neighbours
    const cells = quarries.current, id = `${w},${h},${at.map((q) => q.p.map(Math.round)).join()}`;
    if (cells.id !== id) Object.assign(cells, { id, paths: quarry(at.map((q) => q.p), w, h) });
    const hue = [C.cobalt, C.emerald, C.violet, C.ruby, C.amber];
    cells.paths.forEach((path, k) => {
      ctx.globalAlpha = at[k].v.ipa === near ? 0.55 : 0.14 + ((k * 37) % 5) * 0.014;
      ctx.fillStyle = hue[(k * 7) % 5];
      ctx.fill(path);
    });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#0b0b0d";
    ctx.lineWidth = 3;
    for (const path of cells.paths) ctx.stroke(path);
    for (const { v, p } of at) text(ctx, v.ipa, p[0], p[1] + 6, { ipa: true, weight: 400, size: 19, align: "center", colour: v.ipa === near ? "#fff" : C.text });
    if (live) {
      const t = (trail.current = trail.current.filter((p) => sameBody(p.body, st.body) && now - p.t < 1500)), l = t[t.length - 1];
      if (!l || Math.abs(Math.log(l.F1 / f[0])) + Math.abs(Math.log(l.F2 / f[1])) > 0.004) t.push({ F1: f[0], F2: f[1], t: now, body: st.body });
      for (let i = 1; i < t.length; i++) line(ctx, [xy(t[i - 1].F1, t[i - 1].F2, w, h), xy(t[i].F1, t[i].F2, w, h)], C.opal, 2, { alpha: 0.8 * (1 - (now - t[i].t) / 1500) });
      ctx.beginPath();
      ctx.arc(live[0], live[1], 9, 0, 7);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#0b0b0d";
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff4dc";
      ctx.stroke();
    }
  });
  const set = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect(), g = range(), u = Math.min(1, Math.max(0, (e.clientX - r.left - pad) / (r.width - 2 * pad))), v = Math.min(1, Math.max(0, (e.clientY - r.top - pad) / (r.height - 2 * pad)));
    useStore.getState().setArtic(voiceNow().m.articForFormants(g.f1[0] * Math.pow(g.f1[1] / g.f1[0], v), g.f2[1] * Math.pow(g.f2[0] / g.f2[1], u)), true);
  };
  return (
    <canvas
      ref={ref} className="vowels" role="slider" tabIndex={0} aria-label="Vowel chart: drag, or use the arrow keys, to move between vowels" aria-valuenow={0} aria-valuetext="vowel"
      onPointerDown={(e) => {
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e);
      }}
      onPointerMove={(e) => drag.current && set(e)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
      onKeyDown={(e) => {
        const d = { ArrowUp: [0.93, 1], ArrowDown: [1.075, 1], ArrowLeft: [1, 1.075], ArrowRight: [1, 0.93] }[e.key];
        if (!d) return;
        e.preventDefault();
        const { m, a } = voiceNow(), f = m.transfer(a).formants;
        if (f.length > 1) useStore.getState().setArtic(m.articForFormants(f[0] * d[0], f[1] * d[1]), true);
      }}
    />
  );
}

export function voiceKnobs(): { name: string; knobs: KnobSpec[] }[] {
  const { source: s, setSource: S, artic: a, setArtic: A } = useStore.getState(), D = DEFAULT_SOURCE, N = NEUTRAL;
  return [
    { name: "Voice", knobs: [
      { label: "Pitch", value: s.f0, min: 40, max: 1100, log: true, onChange: (v) => S({ f0: v }), format: (v) => ({ value: noteName(v), unit: `${v.toFixed(0)} Hz` }) },
      { label: "Breath", value: s.pressure, min: 2, max: 22, reset: D.pressure, onChange: (v) => S({ pressure: v }), format: (v) => ({ value: v.toFixed(1), unit: "cmH₂O" }) },
      { label: "Pressed", value: s.tension, min: 0, max: 1, reset: D.tension, onChange: (v) => S({ tension: v }), format: pct },
      { label: "Vibrato", value: s.vibratoDepth, min: 0, max: 120, reset: D.vibratoDepth, onChange: (v) => S({ vibratoDepth: v }), format: (v) => ({ value: v.toFixed(0), unit: "cents" }) },
      { label: "Glide", value: s.glide, min: 0.005, max: 0.6, log: true, reset: D.glide, onChange: (v) => S({ glide: v }), format: (v) => ({ value: (v * 1000).toFixed(0), unit: "ms" }) },
    ] },
    { name: "Tone", knobs: [
      { label: "Bright", value: s.brightness, min: 0, max: 1, reset: D.brightness, onChange: (v) => S({ brightness: v }), format: pct },
      { label: "Breathy", value: s.breathiness, min: 0, max: 1, reset: D.breathiness, onChange: (v) => S({ breathiness: v }), format: pct },
      { label: "Rough", value: s.roughness, min: 0, max: 1, reset: D.roughness, onChange: (v) => S({ roughness: v }), format: pct },
      { label: "Fry", value: s.fry, min: 0, max: 1, reset: D.fry, onChange: (v) => S({ fry: v }), format: pct },
    ] },
    { name: "Mouth", knobs: [
      { label: "Rounding", value: 1 - a.lipWidth, min: 0, max: 1, reset: 1 - N.lipWidth, onChange: (v) => A({ lipWidth: 1 - v }), format: pct, hue: "ruby" },
      { label: "Lips open", value: a.lipAp, min: -0.4, max: 2.4, reset: N.lipAp, onChange: (v) => A({ lipAp: v }), format: cm, hue: "ruby" },
      { label: "Protrude", value: a.lipProt, min: -0.2, max: 1.5, reset: N.lipProt, onChange: (v) => A({ lipProt: v }), format: cm, hue: "ruby" },
      { label: "Jaw", value: a.jaw, min: -0.1, max: 2.6, reset: N.jaw, onChange: (v) => A({ jaw: v }), format: cm, hue: "ruby" },
    ] },
    { name: "Tongue", knobs: [
      { label: "Root", value: a.root, min: -1, max: 1, reset: N.root, onChange: (v) => A({ root: v }), format: signed, hue: "emerald" },
      { label: "Tip curl", value: a.ttCurl, min: 0, max: 1, reset: N.ttCurl, onChange: (v) => A({ ttCurl: v }), format: pct, hue: "emerald" },
      { label: "Lateral", value: a.lateral, min: 0, max: 1, reset: N.lateral, onChange: (v) => A({ lateral: v }), format: pct, hue: "emerald" },
    ] },
    { name: "Throat", knobs: [
      { label: "Soft palate", value: a.velum, min: -0.25, max: 1.4, reset: N.velum, onChange: (v) => A({ velum: v }), format: (v) => (v <= 0 ? { value: "shut" } : { value: v.toFixed(2), unit: "cm²" }), hue: "violet" },
      { label: "Larynx", value: a.larynx, min: -1.6, max: 1.6, reset: N.larynx, onChange: (v) => A({ larynx: v }), format: signed, hue: "violet" },
      { label: "Twang", value: a.epilarynx, min: 0, max: 1, reset: N.epilarynx, onChange: (v) => A({ epilarynx: v }), format: pct, hue: "violet" },
      { label: "False folds", value: a.ventricular, min: 0, max: 1, reset: N.ventricular, onChange: (v) => A({ ventricular: v }), format: pct, hue: "violet" },
    ] },
  ];
}

export function Play() {
  const st = useStore(), { hold, toggleBreath, source, setSource } = st;
  useSpace(() => void toggleBreath());
  return (
    <>
      <Section lead title="Breathe" note="then move the mouth">
        <p className="lede">Take hold of a glass bead on the singer, or drag across the vowels. Whatever shape you make, the air has to pass through it.</p>
        <div className="row">
          <Main playing={hold} label="Breathe" stop="Hold breath" onClick={() => void toggleBreath()} />
          <Chip on={!source.voiced} hue="violet" onClick={() => setSource({ voiced: !source.voiced })}>Whisper</Chip>
          <Chip onClick={() => st.setArtic(Object.fromEntries(ARTIC_KEYS.map((k) => [k, NEUTRAL[k]])), true)} title="Every part of the mouth back to rest">Rest</Chip>
        </div>
        <VowelChart />
      </Section>
      <Section title="Shape the voice"><KnobPages label="Voice" pages={voiceKnobs()} /></Section>
      <SingerSection />
    </>
  );
}
