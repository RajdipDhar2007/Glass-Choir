import { useEffect, useRef, useState } from "react";
import { PART_BODY, choirNow, choirTake, useChoir } from "../choir/choir.ts";
import { engine } from "../audio/AudioEngine.ts";
import { useSing } from "../voice/singing.ts";
import { useStore, type Mode } from "../voice/store.ts";
import { BEAT_SOUNDS, creatureById } from "../wasm/engine.ts";
import { setStage, theStage } from "../world/current.ts";
import { Stage } from "../world/stage.ts";
import { Beatbox, Steps } from "./Beatbox.tsx";
import { Bestiary } from "./Bestiary.tsx";
import { Choir } from "./Choir.tsx";
import { Credits } from "./Credits.tsx";
import { Handles, Readout } from "./Handles.tsx";
import { Airway, ChoirScore, Folds, Roll, Score, Spectrogram, Spectrum, Tube } from "./instruments.tsx";
import { Keys, Midi } from "./Keys.tsx";
import { Opening } from "./Opening.tsx";
import { Segmented } from "./parts.tsx";
import { Play } from "./Play.tsx";
import { openShared } from "./share.ts";
import { Sing } from "./Sing.tsx";
import { Speak } from "./Speak.tsx";
import { Nav, Tools } from "./Top.tsx";

const PANEL: Record<Mode, () => React.ReactNode> = { play: Play, speak: Speak, sing: Sing, choir: Choir, bestiary: Bestiary, beatbox: Beatbox };
const DOCK: Record<Mode, { name: string; view: React.ReactNode }[]> = {
  play: [{ name: "Spectrum", view: <Spectrum /> }, { name: "Airway", view: <Tube /> }, { name: "Folds", view: <Folds /> }],
  speak: [{ name: "Score", view: <Score /> }, { name: "Airway", view: <Tube /> }, { name: "Folds", view: <Folds /> }],
  sing: [{ name: "Notes", view: <Roll /> }, { name: "Spectrum", view: <Spectrum ring /> }],
  choir: [{ name: "Score", view: <ChoirScore /> }],
  bestiary: [{ name: "Spectrogram", view: <Spectrogram /> }, { name: "Airway", view: <Airway /> }],
  beatbox: [{ name: "Spectrogram", view: <Spectrogram /> }, { name: "Steps", view: <Steps /> }],
};
const KEYS: readonly Mode[] = ["play", "sing", "bestiary", "beatbox"];
const shared = openShared();

function Dock({ mode }: { mode: Mode }) {
  const tabs = DOCK[mode], [pick, setPick] = useState<Partial<Record<Mode, string>>>(matchMedia("(max-width: 960px)").matches ? { beatbox: "Steps" } : {}), tab = tabs.find((t) => t.name === pick[mode]) ?? tabs[0], keys = KEYS.includes(mode);
  return (
    <section className="dock" aria-label="Instrument">
      <div className="inst">
        <div className="inst-tabs">
          {tabs.length > 1 && <Segmented label="Instrument" value={tab.name} options={tabs.map((t) => ({ value: t.name, label: t.name }))} onChange={(n) => setPick({ ...pick, [mode]: n })} />}
          {keys && <Midi />}
        </div>
        <div className="inst-view" key={mode + tab.name}>{tab.view}</div>
      </div>
      {keys && <Keys />}
    </section>
  );
}

export function App() {
  const mode = useStore((s) => s.mode), startError = useStore((s) => s.startError), overloaded = useStore((s) => s.overloaded), lightAudio = useStore((s) => s.lightAudio), steps = useStore((s) => s.beat.steps), creature = useStore((s) => s.creature);
  const canvas = useRef<HTMLCanvasElement>(null), rail = useRef<HTMLElement>(null), foot = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0), [ready, setReady] = useState(false), [failed, setFailed] = useState(false), [entered, setEntered] = useState(false), [day, setDay] = useState(true), [bare, setBare] = useState(false), [note, setNote] = useState<string | null>(null), [credits, setCredits] = useState(false);
  const Panel = PANEL[mode];

  useEffect(() => {
    let s: Stage | null = null;
    const fail = (e: unknown) => {
      // no WebGL here, or the models didn't arrive: the voice works all the same, over a still
      console.warn("The chapel could not be drawn:", e);
      setStage(null);
      setFailed(true);
      setReady(true);
    };
    try {
      s = new Stage(canvas.current!);
      const stage = s;
      stage.parts = choirNow;
      stage.partBodies = [...PART_BODY];
      stage.onRose = (ring, step) => {
        const st = useStore.getState();
        if (ring === -2) st.setBeatPlaying(!st.beat.playing);
        else if (BEAT_SOUNDS[ring] && step < st.beat.steps.length) {
          const add = st.beat.steps[step]?.id !== BEAT_SOUNDS[ring].id;
          st.toggleBeatStep(step, BEAT_SOUNDS[ring].id);
          if (add && !st.beat.playing) st.beatHit(BEAT_SOUNDS[ring].id);
        }
      };
      stage.onCreature = (id) => {
        const st = useStore.getState();
        if (st.creature !== id) return st.setCreature(id);
        void st.start().then(() => st.playCall(CALL(id)));
      };
      stage.onPart = (i) => {
        const c = useChoir.getState();
        c.setPart(i, { on: !c.parts[i].on });
      };
      stage.load(setProgress).then(() => {
        setStage(stage);
        setReady(true);
        if (import.meta.env.DEV || location.search.includes("debug")) Object.assign(window, { stage, store: useStore, choir: useChoir, sing: useSing, choirTake, engine, ready: true });
      }, fail);
      const ro = new ResizeObserver(() => stage.resize());
      ro.observe(canvas.current!);
      return () => {
        ro.disconnect();
        setStage(null);
        stage.dispose();
      };
    } catch (e) {
      fail(e);
      return () => s?.dispose();
    }
  }, []);

  useEffect(() => void theStage()?.setMode(mode), [mode, creature, ready]);
  useEffect(() => void theStage()?.setDay(day), [day, ready]);
  useEffect(() => void theStage()?.rose.setSteps(steps, BEAT_SOUNDS.map((b) => b.id)), [steps, ready]);
  useEffect(() => {
    // the singer stands in the part of the window the panels leave free
    const wide = matchMedia("(min-width: 961px)");
    const fit = () => theStage()?.setInset(wide.matches && !bare ? { right: rail.current?.offsetWidth ?? 0, bottom: foot.current?.offsetHeight ?? 0, top: 92, left: 0 } : { right: 0, bottom: 0, top: bare ? 0 : 44, left: 0 });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(rail.current!);
    ro.observe(foot.current!);
    return () => ro.disconnect();
  }, [ready, bare, mode]);
  useEffect(() => {
    rail.current?.scrollTo({ top: 0 });
    if (matchMedia("(max-width: 960px)").matches) scrollTo({ top: 0 });
  }, [mode]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4200);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    if (!bare) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setBare(false);
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [bare]);

  const enter = () => {
    void useStore.getState().start();
    theStage()?.enter();
    setEntered(true);
  };
  const choir = () => {
    enter();
    useStore.getState().setMode("choir");
    void useChoir.getState().play();
  };
  const problem = startError ? `The sound could not start (${startError}). Press the button again to retry.` : overloaded ? "This device can’t keep up with the voice. Closing other tabs may help." : lightAudio ? "Running the voice in a lighter setting for this device." : null;
  return (
    <div className={`app${entered ? " entered" : ""}${bare ? " bare" : ""}`} data-mode={mode}>
      <div className={`view${failed ? " still" : ""}`}>
        <canvas ref={canvas} aria-label="A gothic chapel in sunlight, where glass heads sing. Drag to look around." role="img" />
        {entered && ready && !failed && mode === "play" && <Handles />}
        {entered && (mode === "play" || mode === "speak") && <Readout speak={mode === "speak"} />}
        <p className="corner">A Rajdip Dhar Project</p>
      </div>
      <header className="top" inert={!entered}>
        <h1>Glass Choir</h1>
        <Nav />
        <Tools day={day} setDay={setDay} bare={bare} setBare={setBare} say={setNote} credits={() => setCredits(true)} />
      </header>
      <main className="rail" ref={rail} inert={!entered}><Panel key={mode} /></main>
      <div className="foot" ref={foot} inert={!entered}><Dock mode={mode} /></div>
      {bare && <button type="button" className="ghost-btn back" onClick={() => setBare(false)}>Bring back the panels</button>}
      <div className="notes" role="status">{note && <p>{note}</p>}{entered && problem && <p>{problem}</p>}</div>
      <Opening progress={progress} ready={ready} gone={entered} shared={shared} enter={enter} choir={choir} credits={() => setCredits(true)} />
      <Credits open={credits} close={() => setCredits(false)} />
    </div>
  );
}
const CALL = (id: string) => creatureById(id)!.calls[0].id;
