import { useEffect, useRef, useState } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { canRecord, Clip } from "../song/record.ts";
import { TUNE_MENU } from "../song/tunes.ts";
import { ensureDictionary, playTune, stopSinging, useSing } from "../voice/singing.ts";
import { useStore } from "../voice/store.ts";
import { DEFAULT_SOURCE } from "../wasm/engine.ts";
import { Chip, KnobPages, Main, Menu, Section, useSpace, Words, type KnobSpec } from "./parts.tsx";
import { pct } from "./Play.tsx";
import { LangPick, SingerSection } from "./Singer.tsx";

/** Words and the syllables they become. The marked one is sung by the next key. */
export function Lyrics({ keys = true }: { keys?: boolean }) {
  const { lyrics, lang, syllables, cursor, playing, at, setLyrics, setCursor, setLang } = useSing(), list = useRef<HTMLDivElement>(null), done = playing ? at : keys ? cursor : -1;
  useEffect(ensureDictionary, []);
  useEffect(() => {
    const b = list.current;
    if (!b) return;
    const m = b.querySelector<HTMLElement>(".mark");
    if (m) b.scrollTo({ top: m.offsetTop - b.clientHeight / 2 + m.offsetHeight / 2, behavior: "smooth" });
  }, [done]);
  return (
    <>
      <Words value={lyrics} onChange={setLyrics} lang={lang} label="Words to sing" placeholder="Type the words to sing" />
      {keys && (
        <div ref={list} className="syls" role="group" aria-label="Syllables: the next key sings the marked one">
          {syllables.map((s, i) => (
            <button key={i} type="button" className={`syl${i === done ? " mark" : ""}${i < done ? " sung" : ""}${s.wordEnd ? " end" : ""}`} onClick={() => setCursor(i)} aria-current={i === done ? "step" : undefined} title={s.melisma ? "Holds the last vowel onto this note" : "Sing from here"}>
              {s.text}{s.phraseEnd && <i aria-label="breath">’</i>}
            </button>
          ))}
          {!syllables.length && <span className="hint">No words: the keys sing “ah”.</span>}
        </div>
      )}
      <LangPick value={lang} onChange={setLang} />
    </>
  );
}

export function TuneMenu({ onPick }: { onPick?: (id: string) => void }) {
  const tune = useSing((s) => s.tune), setTune = useSing((s) => s.setTune);
  return <Menu label="Tune" value={tune} options={TUNE_MENU.map(({ tune: t, group }) => ({ value: t.id, label: t.name, group }))} onChange={(id) => (setTune(id), onPick?.(id))} />;
}
export function tuneKnobs(): KnobSpec[] {
  const { tempo, setTempo, key, setKey } = useSing.getState();
  return [
    { label: "Tempo", value: tempo, min: 0.5, max: 1.5, step: 0.05, reset: 1, onChange: (v) => setTempo(Math.round(v * 20) / 20), format: pct },
    { label: "Key", value: key, min: -12, max: 12, step: 1, reset: 0, onChange: (v) => setKey(Math.round(v)), format: (v) => ({ value: (v > 0 ? "+" : "") + Math.round(v), unit: "semitones" }) },
  ];
}

export function Sing() {
  const { source, setSource, artic, setArtic, start } = useStore(), sing = useSing(), { playing, tune, vibrato, setVibrato } = sing;
  const [pending, setPending] = useState(false), [recording, setRecording] = useState(false), [clip, setClip] = useState<{ file: File; url: string } | null>(null), [error, setError] = useState<string | null>(null);
  const request = useRef(0), rec = useRef<Clip | null>(null);
  /** what is being sung, so it can begin again if a slow device makes the audio start over */
  const wanted = useRef<{ id: string; film: boolean } | null>(null);
  const drop = () => (rec.current?.cancel(), (rec.current = null), setRecording(false));
  const go = (id: string, film = false) => {
    const n = ++request.current;
    wanted.current = { id, film };
    // stopped some other way (new words, another page): forgotten, once a rebuild has had its chance to see it
    const forget = () => void setTimeout(() => n === request.current && (wanted.current = null));
    drop();
    setPending(true);
    setError(null);
    let mine: Clip | null = null;
    const ready = async () => {
      await start();
      if (!useStore.getState().started) throw new Error("no audio");
      // a film mustn't open on the end of the last song
      if (film) await engine.quiet();
    };
    playTune(id, useStore.getState().body, ready, !film ? { onEnd: forget, onStop: forget } : {
      onStart: () => {
        if (n !== request.current) throw new Error("cancelled");
        mine = rec.current = Clip.start();
        setRecording(true);
        setClip(null);
      },
      onEnd: () => {
        forget();
        const c = mine;
        if (!c || rec.current !== c) return;
        rec.current = null;
        setRecording(false);
        c.stop("glass-choir").then((file) => setClip({ file, url: URL.createObjectURL(file) }), () => setError("The film couldn’t be finished in this browser."));
      },
      onStop: () => (forget(), void (mine && rec.current === mine && drop())),
    }, useStore.getState().register).catch(() => {}).finally(() => request.current === n && setPending(false));
  };
  const stop = () => (request.current++, (wanted.current = null), setPending(false), stopSinging(), drop()), on = !!playing || pending, press = () => (on ? stop() : go(tune));
  useSpace(press);
  const again = useRef(go);
  again.current = go;
  // a device too slow for the full rate gets the audio rebuilt at a lighter one, which ends the song: sing it from the top
  useEffect(() => engine.onRebuilt(() => {
    const w = wanted.current, n = request.current;
    if (w) setTimeout(() => n === request.current && again.current(w.id, w.film));
  }), []);
  useEffect(() => () => void (clip && URL.revokeObjectURL(clip.url)), [clip]);
  useEffect(() => () => void (request.current++, rec.current?.cancel(), (rec.current = null)), []);
  return (
    <>
      <Section lead title="Sing" note="your words, any tune">
        <Lyrics />
        <div className="row">
          <Main playing={on} label="Sing" onClick={press} />
          <TuneMenu onPick={(id) => on && !recording && go(id)} />
        </div>
        {canRecord() && (
          <div className="row wrap">
            <Chip on={recording} hue="ruby" onClick={() => (recording ? stop() : go(tune, true))} title="Sings it again and films the singer, as an upright video">{recording ? "Filming… cancel" : "Film it"}</Chip>
            {clip && <a className="chip" data-hue="emerald" href={clip.url} download={clip.file.name}>Save the film</a>}
            {clip && navigator.canShare?.({ files: [clip.file] }) && <Chip onClick={() => void navigator.share({ files: [clip.file] }).catch(() => {})}>Share</Chip>}
          </div>
        )}
        {error && <p className="problem" role="alert">{error}</p>}
      </Section>
      <Section title="Shape the song">
        <KnobPages label="Song" pages={[{ name: "Song", knobs: [
          ...tuneKnobs(),
          { label: "Vibrato", value: vibrato, min: 0, max: 80, step: 1, reset: 35, onChange: (v) => setVibrato(Math.round(v)), format: (v) => ({ value: String(Math.round(v)), unit: "cents" }), hue: "emerald" },
          { label: "Rate", value: source.vibratoRate, min: 3.5, max: 7.5, reset: DEFAULT_SOURCE.vibratoRate, onChange: (v) => setSource({ vibratoRate: v }), format: (v) => ({ value: v.toFixed(1), unit: "Hz" }), hue: "emerald" },
          { label: "Breathy", value: source.breathiness, min: 0, max: 1, reset: DEFAULT_SOURCE.breathiness, onChange: (v) => setSource({ breathiness: v }), format: pct, hue: "cobalt" },
          { label: "Bright", value: source.brightness, min: 0, max: 1, reset: DEFAULT_SOURCE.brightness, onChange: (v) => setSource({ brightness: v }), format: pct, hue: "cobalt" },
          { label: "Ring", value: artic.epilarynx, min: 0, max: 1, reset: 0, onChange: (v) => setArtic({ epilarynx: v }), format: pct, hue: "violet" },
        ] }]} />
        <p className="hint">Ring narrows the throat just above the folds: the bright edge that lets a singer carry over an orchestra.</p>
      </Section>
      <SingerSection />
    </>
  );
}
