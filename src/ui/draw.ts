/** Drawing the small live instruments: light through coloured glass on dark lead. */
import { useEffect, useRef, type RefObject } from "react";

export const C = {
  opal: "#f4efe4", text: "#d9d2c3", dim: "#a9a294", line: "#3a3a40", faint: "#28282d", lead: "#17181b",
  amber: "#ffc65c", ruby: "#f5788a", cobalt: "#8fadff", emerald: "#74dcb0", violet: "#c7a6ff",
};
export const PART_COLOUR = ["#ff9db1", "#ffcb6e", "#80e2b8", "#9db8ff"];

export interface Frame { ctx: CanvasRenderingContext2D; w: number; h: number; dt: number; now: number }

/** A canvas redrawn every frame while it is on screen, at the screen's own sharpness. */
export function useCanvas(draw: (f: Frame) => void): RefObject<HTMLCanvasElement | null> {
  const ref = useRef<HTMLCanvasElement>(null), fn = useRef(draw);
  fn.current = draw;
  useEffect(() => {
    const c = ref.current!, ctx = c.getContext("2d")!;
    let raf = 0, last = performance.now(), seen = true, broken = false;
    const io = new IntersectionObserver((e) => (seen = e[e.length - 1].isIntersecting));
    io.observe(c);
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const w = c.clientWidth, h = c.clientHeight;
      if (!seen || !w || !h || broken) return void (last = now);
      const d = Math.min(2, devicePixelRatio || 1), W = Math.round(w * d), H = Math.round(h * d);
      if (c.width !== W || c.height !== H) (c.width = W), (c.height = H);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      try {
        fn.current({ ctx, w, h, dt: Math.min(0.1, (now - last) / 1000), now });
      } catch (e) {
        // one instrument failing must not stop the page; it says so once
        broken = true;
        console.error(e);
      }
      last = now;
    };
    raf = requestAnimationFrame(loop);
    return () => (cancelAnimationFrame(raf), io.disconnect());
  }, []);
  return ref;
}

export function line(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], colour: string, width = 1.5, o: { alpha?: number; dash?: number[]; close?: boolean; glow?: number; fill?: string } = {}): void {
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (o.close) ctx.closePath();
  if (o.fill) (ctx.fillStyle = o.fill), ctx.fill();
  if (o.dash) ctx.setLineDash(o.dash);
  if (o.glow) (ctx.shadowColor = colour), (ctx.shadowBlur = o.glow);
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}
export const seg = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, colour: string, width = 1, dash?: number[], alpha = 1) => line(ctx, [[x0, y0], [x1, y1]], colour, width, { dash, alpha });

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { size?: number; colour?: string; align?: CanvasTextAlign; ipa?: boolean; weight?: number; base?: CanvasTextBaseline } = {}): number {
  ctx.font = `${o.weight ?? 500} ${o.size ?? 13}px ${o.ipa ? '"Gentium Book Plus", serif' : '"Alegreya Sans", sans-serif'}`;
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = o.base ?? "alphabetic";
  ctx.fillStyle = o.colour ?? C.dim;
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}
/** a pane of glass: a filled cell with a lit edge */
export function pane(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, colour: string, lit: number): void {
  const r = Math.min(3, w / 2, h / 2);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.globalAlpha = 0.16 + 0.7 * lit;
  if (lit > 0.6) (ctx.shadowColor = colour), (ctx.shadowBlur = 10);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.45 + 0.55 * lit;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

export const NOTE = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
export const midiName = (m: number) => `${NOTE[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
export const hzToMidi = (f: number) => 69 + 12 * Math.log2(f / 440);
export const noteName = (f: number) => midiName(Math.round(hzToMidi(f)));
