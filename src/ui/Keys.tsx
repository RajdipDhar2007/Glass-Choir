/** A keyboard of glass: touch it, use the computer's keys (A to ;), or plug in a MIDI one. */
import { useEffect, useRef, useState } from "react";
import { registerOf } from "../voice/body.ts";
import { midiSupported } from "../voice/midi.ts";
import { useStore } from "../voice/store.ts";
import { midiName } from "./draw.ts";
import { Chip, typing } from "./parts.tsx";

const MAP: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ";": 16 };
const LETTER = Object.fromEntries(Object.entries(MAP).map(([k, v]) => [v, k.toUpperCase()]));
const BASE = { male: 48, female: 57, child: 60 };
/** a phone gets fewer, wider keys */
const narrow = matchMedia("(max-width: 560px)");
const black = (m: number) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);

export function Keys() {
  const { body, register, heldNotes: held, noteOn, noteOff, start } = useStore();
  const octave = useRef(0), [shown, setShown] = useState(0), base = BASE[registerOf(body, register)] + shown * 12;
  /** finger → the note it plays (so it is let go wherever the finger lifts) */
  const fingers = useRef(new Map<number, number>()), wrap = useRef<HTMLDivElement>(null);
  const [few, setFew] = useState(() => narrow.matches);
  useEffect(() => {
    const on = () => setFew(narrow.matches);
    narrow.addEventListener("change", on);
    return () => narrow.removeEventListener("change", on);
  }, []);
  const shift = (d: number) => setShown((octave.current = Math.max(-2, Math.min(2, octave.current + d))));
  useEffect(() => {
    const down = new Map<string, number>();
    const on = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      const k = e.key.toLowerCase();
      if (k === "z" || k === "x") shift(k === "z" ? -1 : 1);
      if (!(k in MAP) || down.has(k)) return;
      const s = useStore.getState(), m = BASE[registerOf(s.body, s.register)] + octave.current * 12 + MAP[k];
      down.set(k, m);
      void s.start();
      s.noteOn(m);
      e.preventDefault();
    };
    const off = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), m = down.get(k);
      if (m !== undefined) (down.delete(k), noteOff(m));
    };
    const blur = () => {
      for (const m of down.values()) noteOff(m);
      down.clear();
    };
    const lift = (e: PointerEvent) => {
      const m = fingers.current.get(e.pointerId);
      if (m !== undefined) (fingers.current.delete(e.pointerId), noteOff(m));
    };
    addEventListener("keydown", on);
    addEventListener("keyup", off);
    addEventListener("blur", blur);
    addEventListener("pointerup", lift);
    addEventListener("pointercancel", lift);
    return () => {
      removeEventListener("keydown", on);
      removeEventListener("keyup", off);
      removeEventListener("blur", blur);
      removeEventListener("pointerup", lift);
      removeEventListener("pointercancel", lift);
      blur();
      for (const m of fingers.current.values()) noteOff(m);
      fingers.current.clear();
    };
  }, []);
  const at = (e: React.PointerEvent): number | null => {
    const k = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-midi]");
    return k && wrap.current!.contains(k) ? Number(k.dataset.midi) : null;
  };
  const notes = Array.from({ length: few ? 15 : 25 }, (_, i) => base + i), whites = notes.filter((m) => !black(m));
  const key = (m: number, cls: string, style?: React.CSSProperties) => (
    <button key={m} type="button" tabIndex={-1} data-midi={m} className={`key ${cls}${held.includes(m) ? " down" : ""}`} style={style} aria-label={midiName(m)}>
      <span aria-hidden="true">{LETTER[m - base] ?? ""}</span>
    </button>
  );
  return (
    <div className="keys-wrap">
      <button type="button" className="oct" onClick={() => shift(-1)} disabled={shown <= -2} aria-label="Octave down" title="Octave down (Z)">‹</button>
      <div
        ref={wrap}
        className="keys"
        role="group"
        aria-label={`Keyboard from ${midiName(base)}. The computer's keys A to semicolon play notes; Z and X change octave.`}
        onPointerDown={(e) => {
          const m = at(e);
          if (m === null || e.button) return;
          e.preventDefault();
          // slide from key to key: the wrapper follows the finger, not the first key
          wrap.current!.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, m);
          void start();
          noteOn(m);
        }}
        onPointerMove={(e) => {
          const was = fingers.current.get(e.pointerId);
          if (was === undefined) return;
          const m = at(e);
          if (m === null || m === was) return;
          fingers.current.set(e.pointerId, m);
          noteOn(m);
          noteOff(was);
        }}
      >
        {whites.map((m) => key(m, "white"))}
        {whites.map((m, i) => (black(m + 1) && i < whites.length - 1 ? key(m + 1, "black", { left: `${((i + 1) / whites.length) * 100}%` }) : null))}
      </div>
      <button type="button" className="oct" onClick={() => shift(1)} disabled={shown >= 2} aria-label="Octave up" title="Octave up (X)">›</button>
    </div>
  );
}

export function Midi() {
  const midi = useStore((s) => s.midi), setMidi = useStore((s) => s.setMidi);
  if (!midiSupported()) return null;
  const on = midi.status === "on", what = { off: "", unsupported: "not in this browser", connecting: "connecting…", denied: "blocked by the browser", on: midi.inputs.join(", ") || "plug one in" }[midi.status];
  return <Chip on={on} onClick={() => setMidi(!on)} title={on ? "Disconnect the MIDI keyboard" : "Use a MIDI keyboard (the browser asks first)"}>MIDI{what && `: ${what}`}</Chip>;
}
