/** The controls: panes of glass held in lead. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type Hue = "amber" | "ruby" | "cobalt" | "emerald" | "violet" | "opal";

export function Section(p: { title?: string; note?: ReactNode; tools?: ReactNode; children: ReactNode; lead?: boolean; className?: string }) {
  const id = useId();
  return (
    <section className={`sec${p.lead ? " sec-lead" : ""} ${p.className ?? ""}`} aria-labelledby={p.title ? id : undefined}>
      {p.title && (
        <header className="sec-head">
          <h2 id={id}>{p.title}</h2>
          {p.note && <span className="sec-note">{p.note}</span>}
          {p.tools && <div className="sec-tools">{p.tools}</div>}
        </header>
      )}
      {p.children}
    </section>
  );
}

/** A small pane: a switch when `on` is given, else a button. */
export function Chip(p: { on?: boolean; onClick: () => void; children: ReactNode; title?: string; label?: string; hue?: Hue; disabled?: boolean; className?: string }) {
  return (
    <button type="button" className={`chip${p.on ? " on" : ""} ${p.className ?? ""}`} data-hue={p.hue} aria-pressed={p.on} aria-label={p.label} title={p.title} disabled={p.disabled} onClick={p.onClick}>
      {p.children}
    </button>
  );
}

/** The one lit pane of a panel: starts or stops the voice. */
export function Main(p: { playing: boolean; label: string; stop?: string; busy?: string | null; onClick: () => void; title?: string; disabled?: boolean }) {
  return (
    <button type="button" className={`main-btn${p.playing ? " playing" : ""}`} onClick={p.onClick} title={p.title} disabled={p.disabled}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        {p.playing ? <path d="M6 6h12v12H6z" fill="currentColor" /> : <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" />}
      </svg>
      <span>{p.busy ?? (p.playing ? (p.stop ?? "Stop") : p.label)}</span>
    </button>
  );
}

/** Space presses the panel's main button, unless something is being typed or has the focus. */
export function useSpace(press: () => void): void {
  const f = useRef(press);
  f.current = press;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== " " || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("button, a, input, textarea, select, summary, [role=slider], dialog")) return;
      e.preventDefault();
      f.current();
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
}
/** whether a key press is meant for a text field */
export function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement;
  if (t.tagName === "SELECT" || t.isContentEditable || t.tagName === "TEXTAREA") return true;
  return t.tagName === "INPUT" && !["range", "checkbox"].includes((t as HTMLInputElement).type);
}

export interface Option<T extends string> { value: T; label: string; group?: string; disabled?: boolean }
export function Menu<T extends string>(p: { label: string; value: T; options: readonly Option<T>[]; onChange: (v: T) => void; title?: string; show?: boolean }) {
  const groups: { name: string | undefined; items: Option<T>[] }[] = [];
  for (const o of p.options) {
    const g = groups[groups.length - 1];
    if (g && g.name === o.group) g.items.push(o);
    else groups.push({ name: o.group, items: [o] });
  }
  const opt = (o: Option<T>) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>;
  return (
    <label className="menu" title={p.title}>
      <span className={p.show ? "menu-name" : "sr"}>{p.label}</span>
      <select value={p.value} onChange={(e) => p.onChange(e.target.value as T)}>
        {groups.map((g, i) => (g.name ? <optgroup key={i} label={g.name}>{g.items.map(opt)}</optgroup> : g.items.map(opt)))}
      </select>
    </label>
  );
}

export function Segmented<T extends string>(p: { label: string; value: T | null; options: readonly { value: T; label: string; title?: string }[]; onChange: (v: T) => void; hue?: Hue }) {
  return (
    <div className="seg" role="group" aria-label={p.label} data-hue={p.hue}>
      {p.options.map((o) => (
        <button key={o.value} type="button" className={o.value === p.value ? "on" : ""} aria-pressed={o.value === p.value} title={o.title} onClick={() => p.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface KnobSpec {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  log?: boolean;
  onChange: (v: number) => void;
  format: (v: number) => { value: string; unit?: string };
  reset?: number;
  hue?: Hue;
}
const PETALS = 20, SWEEP = 300;
const petal = (() => {
  // one petal of the rose, pointing up from the centre of a 64-unit window
  const a = ((SWEEP / PETALS) * 0.42 * Math.PI) / 180, r0 = 15.5, r1 = 26.5;
  const at = (r: number, t: number) => `${(32 + Math.sin(t) * r).toFixed(2)} ${(32 - Math.cos(t) * r).toFixed(2)}`;
  return `M${at(r0, -a)}L${at(r1, -a)}A5 5 0 0 1 ${at(r1, a)}L${at(r0, a)}A${r0} ${r0} 0 0 0 ${at(r0, -a)}Z`;
})();

/** A dial made as a rose window: its petals light up to the value. Drag up or down, scroll, or use the arrow keys. */
export function Knob(p: KnobSpec) {
  const pos = (v: number) => (p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min));
  const val = (u: number) => {
    const c = Math.min(1, Math.max(0, u)), v = p.log ? p.min * Math.pow(p.max / p.min, c) : p.min + c * (p.max - p.min);
    return p.step ? Math.min(p.max, Math.max(p.min, Math.round(v / p.step) * p.step)) : v;
  };
  const u = Math.min(1, Math.max(0, pos(p.value))), f = p.format(p.value), drag = useRef<{ y: number; x: number; u: number } | null>(null), el = useRef<HTMLDivElement>(null);
  const latest = useRef({ u, set: (n: number) => p.onChange(val(n)) });
  latest.current = { u, set: (n) => p.onChange(val(n)) };
  useEffect(() => {
    const e = el.current!;
    // React's own wheel listener is passive: the page would scroll under the dial
    const wheel = (w: WheelEvent) => {
      if (document.activeElement !== e) return;
      w.preventDefault();
      latest.current.set(latest.current.u - Math.sign(w.deltaY) * 0.02);
    };
    e.addEventListener("wheel", wheel, { passive: false });
    return () => e.removeEventListener("wheel", wheel);
  }, []);
  const nudge = p.step ? p.step / (p.max - p.min) : 0.02;
  const start = -SWEEP / 2 + SWEEP / PETALS / 2;
  return (
    <div
      ref={el}
      className="knob"
      data-hue={p.hue ?? "amber"}
      role="slider"
      tabIndex={0}
      aria-label={p.label}
      aria-valuemin={p.min}
      aria-valuemax={p.max}
      aria-valuenow={Number(p.value.toFixed(3))}
      aria-valuetext={`${f.value} ${f.unit ?? ""}`.trim()}
      title={`${p.label}: drag up or down${p.reset !== undefined ? ", double-click to reset" : ""}`}
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true });
        drag.current = { y: e.clientY, x: e.clientX, u };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) p.onChange(val(d.u + (d.y - e.clientY + (e.clientX - d.x)) / (e.shiftKey ? 700 : 170)));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() => p.reset !== undefined && p.onChange(p.reset)}
      onKeyDown={(e) => {
        const big = Math.max(nudge, 0.1);
        const to = { ArrowUp: u + nudge, ArrowRight: u + nudge, ArrowDown: u - nudge, ArrowLeft: u - nudge, PageUp: u + big, PageDown: u - big, Home: 0, End: 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        p.onChange(val(to));
      }}
    >
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="31" className="knob-lead" />
        {Array.from({ length: PETALS }, (_, i) => {
          const lit = Math.min(1, Math.max(0, u * PETALS - i));
          return <path key={i} d={petal} transform={`rotate(${start + (i * SWEEP) / PETALS} 32 32)`} className="knob-petal" style={{ fillOpacity: 0.13 + 0.87 * lit }} />;
        })}
        <circle cx="32" cy="32" r="12.5" className="knob-boss" />
        <line x1="32" y1="28" x2="32" y2="21.5" transform={`rotate(${-SWEEP / 2 + u * SWEEP} 32 32)`} className="knob-hand" />
      </svg>
      <span className="knob-label">{p.label}</span>
      <span className="knob-value">
        {f.value}
        {f.unit && <small> {f.unit}</small>}
      </span>
    </div>
  );
}

export function KnobPages(p: { label: string; pages: { name: string; knobs: KnobSpec[] }[]; hue?: Hue }) {
  const [at, setAt] = useState(0), page = p.pages[Math.min(at, p.pages.length - 1)];
  return (
    <>
      {p.pages.length > 1 && <Segmented label={`${p.label} pages`} value={page.name} options={p.pages.map((x) => ({ value: x.name, label: x.name }))} onChange={(n) => setAt(p.pages.findIndex((x) => x.name === n))} hue={p.hue} />}
      <div className="knobs">{page.knobs.map((k) => <Knob key={k.label} hue={p.hue} {...k} />)}</div>
    </>
  );
}

export function Slider(p: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; bare?: boolean }) {
  return (
    <label className="slider">
      <span className={p.bare ? "sr" : ""}>{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={p.step ?? 0.01} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} style={{ "--at": `${((p.value - p.min) / (p.max - p.min)) * 100}%` } as React.CSSProperties} />
      {p.format && <output>{p.format(p.value)}</output>}
    </label>
  );
}

/** Words to say or sing; grows with them. */
export function Words(p: { value: string; onChange: (v: string) => void; label: string; placeholder: string; lang?: string; onSubmit?: () => void; ipa?: boolean; spell?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const t = ref.current!;
    t.style.height = "auto";
    t.style.height = `${Math.min(150, t.scrollHeight + 2)}px`;
  }, [p.value]);
  return (
    <textarea
      ref={ref}
      className={`words${p.ipa ? " ipa" : ""}`}
      rows={2}
      value={p.value}
      lang={p.lang}
      aria-label={p.label}
      placeholder={p.placeholder}
      spellCheck={p.spell ?? false}
      onChange={(e) => p.onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && p.onSubmit && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
          e.preventDefault();
          p.onSubmit();
        }
      }}
    />
  );
}

/** Something polled every frame, re-rendering only when it changes. */
export function useLive<T>(read: () => T): T {
  const [v, set] = useState(read), f = useRef(read);
  f.current = read;
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const n = f.current();
      set((p) => (Object.is(p, n) ? p : n));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return v;
}
