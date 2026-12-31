import { useEffect, useRef, useState, type ReactNode } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { ROOMS, type Room } from "../audio/room.ts";
import { useStore, type Mode } from "../voice/store.ts";
import { Chip, Segmented, Slider } from "./parts.tsx";
import { shareLink } from "./share.ts";
import { isOwn } from "../song/own.ts";
import { useSing } from "../voice/singing.ts";

const NAV: { id: Mode; label: string; hue: string; lit: string; what: string; icon: ReactNode }[] = [
  { id: "sing", label: "Sing", hue: "#c97a0c", lit: "#ffc04a", what: "Your words to any tune", icon: <><ellipse cx="13" cy="37" rx="4.6" ry="3.6" /><path d="M16 37V20l9-3v5l-7 2.4V37z" /></> },
  { id: "choir", label: "Choir", hue: "#5b3391", lit: "#b98aff", what: "Four voices in harmony", icon: <><circle cx="12" cy="24" r="4" /><circle cx="24" cy="24" r="4" /><path d="M5.500 41c0-7 3-10 6.500-10s6 3 6 8c0-5 2.500-8 6-8s6.500 3 6.500 10z" /></> },
  { id: "speak", label: "Speak", hue: "#13704a", lit: "#5fe0a4", what: "Say anything", icon: <path d="M5 30c4-5 8-7 10-7 1.500 0 2 .8 3 .8s1.500-.8 3-.8c2 0 6 2 10 7-3.500 6-8 8.500-13 8.500S8.500 36 5 30zm5 .3c5 1.600 11 1.600 16 0-5-1.700-11-1.700-16 0z" fillRule="evenodd" /> },
  { id: "play", label: "Play", hue: "#1b44a6", lit: "#7ba2ff", what: "Move the mouth yourself", icon: <><circle cx="18" cy="29" r="4.500" /><path d="M18 17l4 4.500h-8zM18 41l4-4.500h-8zM6 29l4.500-4v8zM30 29l-4.500-4v8z" /></> },
  { id: "bestiary", label: "Bestiary", hue: "#0f6b72", lit: "#57d9de", what: "Six animals", icon: <path d="M6 36c3-1 5-4 6-8 1-5 5-8 9-7 1.500.4 2.500 1.300 3.200 2.400L29 25l-4.300 2C24.500 34 19 39 12 38.500L8 42z" /> },
  { id: "beatbox", label: "Beatbox", hue: "#9a1527", lit: "#ff6f82", what: "The rose window drum machine", icon: <><circle cx="18" cy="29" r="3" />{[0, 60, 120, 180, 240, 300].map((a) => <ellipse key={a} cx="18" cy="21.500" rx="2.700" ry="3.800" transform={`rotate(${a} 18 29)`} />)}</> },
];

/** The modes, as six small windows; the one you are in has the sun behind it. */
export function Nav() {
  const mode = useStore((s) => s.mode), setMode = useStore((s) => s.setMode);
  return (
    <nav className="nav" aria-label="Modes">
      {NAV.map((n) => (
        <button key={n.id} type="button" className={n.id === mode ? "on" : ""} aria-current={n.id === mode ? "page" : undefined} title={n.what} onClick={() => setMode(n.id)} style={{ "--hue": n.hue, "--lit": n.lit } as React.CSSProperties}>
          <svg viewBox="0 0 36 52" aria-hidden="true">
            <path className="nav-glass" d="M2 50V21C2 11 9 4 18 1c9 3 16 10 16 20v29z" />
            <path className="nav-lead" d="M2 14.500 18 7l16 7.500M2 47h32M9 5.500 18 14l9-8.500" />
            <g className="nav-icon">{n.icon}</g>
            <path className="nav-frame" d="M2 50V21C2 11 9 4 18 1c9 3 16 10 16 20v29z" />
          </svg>
          <span>{n.label}</span>
        </button>
      ))}
    </nav>
  );
}

function Pop({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => void (box.current!.contains(e.target as Node) || setOpen(false)), esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") (setOpen(false), btn.current?.focus());
    };
    addEventListener("pointerdown", away, true);
    addEventListener("keydown", esc);
    return () => (removeEventListener("pointerdown", away, true), removeEventListener("keydown", esc));
  }, [open]);
  return (
    <div className="pop" ref={box}>
      <button ref={btn} type="button" className={`tool${open ? " on" : ""}`} aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>{icon}</button>
      {open && <div className="pop-box" role="group" aria-label={label}>{children}</div>}
    </div>
  );
}
const I = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

export function Tools(p: { day: boolean; setDay: (d: boolean) => void; bare: boolean; setBare: (b: boolean) => void; say: (s: string) => void; about: () => void }) {
  const { volume, setVolume, view, setView } = useStore(), [room, setRoom] = useState<Room>(engine.room);
  const share = async () => {
    const url = shareLink(), m = useStore.getState().mode, left = (m === "sing" || m === "choir") && isOwn(useSing.getState().tune);
    try {
      await navigator.clipboard.writeText(url);
      p.say(left ? "Link copied, without your own song: that stays on this device." : "Link copied. It holds everything you typed and chose here.");
    } catch {
      history.replaceState(null, "", url);
      p.say("The link is in the address bar, ready to copy.");
    }
  };
  return (
    <div className="tools">
      <button type="button" className="tool" onClick={() => p.setDay(!p.day)} aria-label={p.day ? "Change to candlelight" : "Change to daylight"} title={p.day ? "Vespers: candlelight" : "Noon: sun through the windows"}>
        {p.day ? <I d="M12 3c2.500 3 3.500 4.600 3.500 6.500A3.500 3.500 0 0 1 12 13a3.500 3.500 0 0 1-3.500-3.500C8.500 7.600 9.500 6 12 3zM9 16h6v5H9z" /> : <I d="M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22M5 5l1.700 1.700M17.300 17.300 19 19M19 5l-1.700 1.700M6.700 17.300 5 19" />}
      </button>
      <Pop label="Sound and room" icon={<I d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" />}>
        <Slider label="Volume" value={volume} min={0} max={1} onChange={setVolume} format={(v) => `${Math.round(v * 100)} %`} />
        <Segmented<Room> label="Room" value={room} options={(Object.keys(ROOMS) as Room[]).map((r) => ({ value: r, label: ROOMS[r].label }))} onChange={(r) => (setRoom(r), engine.setRoom(r))} />
        <p className="hint">{ROOMS[room].note}.</p>
      </Pop>
      <Pop label="What is shown" icon={<I d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.300a2.700 2.700 0 1 1 0 5.400 2.700 2.700 0 0 1 0-5.400z" />}>
        <div className="row wrap">
          <Chip on={view.face} onClick={() => setView({ face: !view.face })}>Glass</Chip>
          <Chip on={view.pressure} onClick={() => setView({ pressure: !view.pressure })}>Sound in the airway</Chip>
          <Chip on={view.particles} onClick={() => setView({ particles: !view.particles })}>Moving air</Chip>
          <Chip on={view.words} onClick={() => setView({ words: !view.words })}>Words</Chip>
        </div>
        <Chip on={p.bare} className="wide-only" onClick={() => p.setBare(!p.bare)} title="Or press Escape">Only the chapel</Chip>
        <p className="hint">Drag the picture to look around; scroll or pinch to come closer.</p>
      </Pop>
      <button type="button" className="tool" onClick={() => void share()} aria-label="Copy a link to this" title="Copy a link to this"><I d="M10 14a4 4 0 0 0 5.700 0l3.500-3.500a4 4 0 0 0-5.700-5.700L12 6.300M14 10a4 4 0 0 0-5.700 0l-3.500 3.500a4 4 0 0 0 5.700 5.700l1.500-1.500" /></button>
      <button type="button" className="tool" onClick={p.about} aria-label="About" title="About"><I d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v5.500M12 7.500v.1" /></button>
    </div>
  );
}
