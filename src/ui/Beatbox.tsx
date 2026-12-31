import { useEffect, useRef, useState } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { useStore } from "../voice/store.ts";
import { BEAT_PRESETS, BEAT_SOUNDS, formatBeat, parseBeat, type Airstream } from "../wasm/engine.ts";
import { midiName } from "./draw.ts";
import { Chip, KnobPages, Main, Menu, Section, typing, useLive, useSpace } from "./parts.tsx";
import { SingerSection } from "./Singer.tsx";

const AIR: Record<Airstream, string> = { pulmonic: "breath out", ejective: "larynx as a piston", click: "tongue suction", ingressive: "breath in", voiced: "the voice" };
export const beatStep = () => (useStore.getState().beat.playing ? (engine.latest?.beatStep ?? -1) : -1);

/** The same pattern as the rose window, as a grid. */
export function Steps() {
  const { beat, toggleBeatStep } = useStore(), now = useLive(beatStep);
  return (
    <div className="steps" style={{ "--n": beat.steps.length } as React.CSSProperties} role="group" aria-label="Beat pattern: one sound to a step">
      {BEAT_SOUNDS.map((s) => (
        <div className="steps-row" key={s.id} data-role={s.role}>
          <b title={s.name}>{s.id}</b>
          {beat.steps.map((st, i) => {
            const on = st?.id === s.id;
            return <button key={i} type="button" className={`${on ? "on" : ""}${i === now ? " now" : ""}${i % 4 ? "" : " beat"}`} aria-pressed={on} aria-label={`${s.name}, step ${i + 1}`} onClick={() => toggleBeatStep(i, s.id)}>{on && s.id === "m" && st?.note !== undefined ? midiName(st.note) : ""}</button>;
          })}
        </div>
      ))}
    </div>
  );
}

function BeatText() {
  const steps = useStore((s) => s.beat.steps), setSteps = useStore((s) => s.setBeatSteps), [text, setText] = useState(() => formatBeat(steps)), editing = useRef(false);
  useEffect(() => void (editing.current || setText(formatBeat(steps))), [steps]);
  return (
    <label className="beat-text">
      <span>The beat, written out</span>
      <input value={text} spellCheck={false} placeholder="B . t . | Pf . t ." title="B kick, t hat, Pf snare, K rimshot, ! click, m hum (m:43 sets its note), . rest" onFocus={() => (editing.current = true)} onBlur={() => ((editing.current = false), setText(formatBeat(useStore.getState().beat.steps)))} onChange={(e) => {
        setText(e.target.value);
        const p = parseBeat(e.target.value);
        if (p.length) setSteps(p);
      }} />
    </label>
  );
}

export function Beatbox() {
  const { beat, setBeatPlaying, loadBeatPreset, setBeatTempo, setBeatSteps, beatHit, mic, setMic } = useStore(), [lit, setLit] = useState<string | null>(null), timer = useRef(0);
  const now = useLive(beatStep), sounding = now >= 0 ? beat.steps[now]?.id : lit, press = () => setBeatPlaying(!beat.playing);
  useSpace(press);
  const hit = (id: string) => (beatHit(id), setLit(id), clearTimeout(timer.current), (timer.current = window.setTimeout(() => setLit(null), 170)));
  const h = useRef(hit);
  h.current = hit;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      const s = BEAT_SOUNDS["1234567890".indexOf(e.key)];
      if (s) (h.current(s.id), e.preventDefault());
    };
    addEventListener("keydown", on);
    return () => (removeEventListener("keydown", on), clearTimeout(timer.current));
  }, []);
  return (
    <>
      <Section lead title="Beatbox" note="the rose window is the drum machine">
        <p className="lede">Each ring of the window is a sound, each petal a step. Tap petals to light them; tap the heart to start.</p>
        <div className="row">
          <Main playing={beat.playing} label="Play the beat" onClick={press} />
          <Menu label="Pattern" value={beat.preset ?? ""} options={[...(beat.preset ? [] : [{ value: "", label: "Your beat", disabled: true }]), ...BEAT_PRESETS.map((p) => ({ value: p.name, label: p.name }))]} onChange={loadBeatPreset} />
        </div>
        <div className="row wrap">
          <Chip on={mic} onClick={() => setMic(!mic)} title="The bass and squash of a microphone cupped to the lips">Cupped mic</Chip>
          <Chip onClick={() => setBeatSteps(beat.steps.map(() => null))}>Clear</Chip>
        </div>
        <BeatText />
      </Section>
      <Section title="Mouth sounds" note="keys 1 to 0">
        <div className="pads">
          {BEAT_SOUNDS.map((s, i) => (
            <button key={s.id} type="button" data-role={s.role} className={sounding === s.id ? "lit" : ""} title={s.hint} aria-label={`${s.name}: ${s.hint}. Key ${(i + 1) % 10}`} onPointerDown={() => hit(s.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && (e.preventDefault(), hit(s.id))}>
              <b>{s.id}</b><span>{s.name}</span><small>{AIR[s.airstream]}</small>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Tempo">
        <KnobPages label="Tempo" hue="ruby" pages={[{ name: "Tempo", knobs: [
          { label: "Tempo", value: beat.bpm, min: 60, max: 240, step: 1, reset: 100, onChange: (v) => setBeatTempo({ bpm: Math.round(v) }), format: (v) => ({ value: String(Math.round(v)), unit: "bpm" }) },
          { label: "Swing", value: beat.swing, min: 0, max: 0.6, reset: 0, onChange: (v) => setBeatTempo({ swing: v }), format: pctOf },
        ] }]} />
      </Section>
      <SingerSection />
    </>
  );
}
const pctOf = (v: number) => ({ value: String(Math.round(v * 100)), unit: "%" });
