/** Glass beads on the parts of the mouth: take hold of one and move it. */
import { useEffect, useRef } from "react";
import { ARTIC_SPECS, type ArticKey, type HumanArtic } from "../wasm/engine.ts";
import { useStore } from "../voice/store.ts";
import { theStage } from "../world/current.ts";
import type { HandleId } from "../world/singer.ts";
import { soundingSegment, voiceNow } from "./instruments.tsx";
import { useLive } from "./parts.tsx";
import { nearestVowel } from "./Play.tsx";
import { noteName } from "./draw.ts";

const IDS: { id: HandleId; label: string; hue: string; how: string }[] = [
  { id: "tongue", label: "Tongue", hue: "emerald", how: "moves the body of the tongue" },
  { id: "tip", label: "Tongue tip", hue: "emerald", how: "lifts the tip; double-click lets it follow the tongue again" },
  { id: "jaw", label: "Jaw", hue: "ruby", how: "opens and closes the mouth" },
  { id: "lips", label: "Lips", hue: "ruby", how: "opens and rounds the lips; hold Shift to spread them" },
  { id: "velum", label: "Soft palate", hue: "violet", how: "lets air into the nose" },
  { id: "larynx", label: "Larynx", hue: "violet", how: "raises and lowers the voice box" },
];
const lim = (k: ArticKey, v: number, lo = -Infinity, hi = Infinity) => Math.min(ARTIC_SPECS[k].max, hi, Math.max(ARTIC_SPECS[k].min, lo, v));

/** The part moved by (dx, dy) cm from where it was held, in the engine's own midline plane. */
export function moved(id: HandleId, a: HumanArtic, at: { x: number; y: number }, dx: number, dy: number, spread: boolean): { v: Partial<HumanArtic>; free?: boolean } {
  const t = voiceNow().m.tract, k = t.scale, x = dx / k, y = dy / k;
  switch (id) {
    case "tongue": {
      const q = t.unP(at.x + dx, at.y + dy);
      return { v: { tbX: lim("tbX", q.x), tbY: lim("tbY", q.y) } };
    }
    case "tip": {
      const q = t.unP(at.x + dx, at.y + dy);
      return { v: { ttX: lim("ttX", q.x), ttY: lim("ttY", q.y) }, free: false };
    }
    case "jaw": return { v: { jaw: lim("jaw", a.jaw - y, -0.1, 2.6) } };
    case "lips": return { v: spread ? { lipWidth: lim("lipWidth", a.lipWidth + x * 0.6, 0, 1) } : { lipAp: lim("lipAp", a.lipAp - y * 1.2, -0.4, 2.4), lipProt: lim("lipProt", a.lipProt + x, -0.2, 1.5) } };
    case "velum": return { v: { velum: lim("velum", a.velum - y * 0.9, 0, 1.4) } };
    case "larynx": return { v: { larynx: lim("larynx", a.larynx + y, -1.6, 1.6) } };
  }
}

export function Handles() {
  const box = useRef<HTMLDivElement>(null), drag = useRef<{ id: HandleId; p0: { x: number; y: number }; at: { x: number; y: number }; a: HumanArtic; breath: boolean; body: unknown } | null>(null);
  useEffect(() => {
    const place = () => {
      const s = theStage(), els = box.current?.children;
      if (!s || !els) return;
      for (const h of s.handles()) {
        const e = els[IDS.findIndex((i) => i.id === h.id)] as HTMLElement;
        e.style.transform = `translate(${h.x.toFixed(1)}px, ${h.y.toFixed(1)}px)`;
        e.style.visibility = h.ahead ? "visible" : "hidden";
      }
    };
    const s = theStage();
    s?.afterFrame.add(place);
    return () => void s?.afterFrame.delete(place);
  }, []);
  const spot = (id: HandleId) => {
    const h = theStage()?.solo.handles.find((q) => q.id === id);
    return h ? { x: h.at.z, y: h.at.y } : null;
  };
  const end = () => {
    if (drag.current?.breath) useStore.getState().setHold(false);
    drag.current = null;
  };
  useEffect(() => end, []);
  return (
    <div ref={box} className="handles" role="group" aria-label="Parts of the mouth">
      {IDS.map(({ id, label, hue, how }) => (
        <button
          key={id} type="button" className="bead" data-hue={hue} title={`${label}: ${how}`} aria-label={`${label}. Drag, or use the arrow keys: ${how}.`}
          onPointerDown={(e) => {
            if (e.button) return;
            const s = theStage(), at = spot(id), p = s?.solo.toEngine(s.ray(e.clientX, e.clientY)), st = useStore.getState();
            if (!at || !p) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const breath = !st.hold;
            drag.current = { id, p0: p, at, a: { ...voiceNow().a }, breath, body: st.body };
            // a mouth is only heard with air going through it
            if (breath) void st.toggleBreath();
          }}
          onPointerMove={(e) => {
            const d = drag.current, s = theStage();
            if (!d || !s) return;
            const p = s.solo.toEngine(s.ray(e.clientX, e.clientY));
            if (!p) return;
            const dx = p.x - d.p0.x, m = moved(id, d.a, d.at, Number.isFinite(dx) ? dx : 0, p.y - d.p0.y, e.shiftKey);
            useStore.getState().setArtic(m.v, m.free);
          }}
          onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
          onDoubleClick={() => id === "tip" && useStore.getState().setArtic({}, true)}
          onKeyDown={(e) => {
            const d = { ArrowUp: [0, 0.12], ArrowDown: [0, -0.12], ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0] }[e.key], at = spot(id);
            if (!d || !at) return;
            e.preventDefault();
            const m = moved(id, { ...voiceNow().a }, at, d[0], d[1], e.shiftKey);
            useStore.getState().setArtic(m.v, m.free);
          }}
        ><i aria-hidden="true" /><span aria-hidden="true">{label}</span></button>
      ))}
    </div>
  );
}

/** The sound being made, as phoneticians write it. */
export function Readout({ speak }: { speak: boolean }) {
  const s = useLive(() => {
    if (speak) return soundingSegment() ?? "";
    const { m, a, tele } = voiceNow(), f = m.transfer(a).formants;
    return `${f.length > 1 ? nearestVowel(m, f[0], f[1]) : ""}|${tele && tele.t.voicing > 0.3 && tele.t.outRms > 0.002 ? `${noteName(tele.t.f0)}, ${Math.round(tele.t.f0 / 2) * 2} Hz` : ""}`;
  }), [ipa, pitch] = s.split("|");
  return ipa ? <p className="readout"><b className="ipa">{ipa}</b>{pitch && <span>{pitch}</span>}</p> : null;
}
