/** Bringing your own song: a tune file from this device, the line of notes to sing, and the words. */
import { useEffect, useMemo, useRef, useState } from "react";
import { fitWords } from "../song/fit.ts";
import { readTuneFile, type Line, type TuneFile } from "../song/midi-file.ts";
import { dropSong, keepSong, ownSong, roomForMore, type OwnSong } from "../song/own.ts";
import { TUNES } from "../song/tunes.ts";
import { ensureDictionary, useSing } from "../voice/singing.ts";
import { lyricsToSyllables, type Lang } from "../wasm/engine.ts";
import { Chip, Menu } from "./parts.tsx";
import { LangPick } from "./Singer.tsx";

const LARGEST = 4 << 20;

/** A plain tone plays the start of a line, so the right one can be told by ear. */
let tones: AudioContext | null = null;
export function hush(): void {
  void tones?.close().catch(() => {});
  tones = null;
}
function listen(line: Line, done: () => void): void {
  hush();
  const c = (tones = new AudioContext()), out = c.createGain(), beat = 60 / line.bpm;
  out.gain.value = 0.22;
  out.connect(c.destination);
  let t = c.currentTime + 0.1, last: OscillatorNode | null = null;
  const stop = t + 20;
  line.notes.forEach(([midi, beats], i) => {
    if (t > stop) return;
    const o = c.createOscillator(), g = c.createGain(), end = t + Math.max(0.05, (beats - Math.min(beats * 0.6, line.rests[i])) * beat);
    o.type = "triangle";
    o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.015);
    g.gain.setValueAtTime(1, Math.max(t + 0.016, end - 0.04));
    g.gain.linearRampToValueAtTime(0, end);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(end);
    last = o;
    t += beats * beat;
  });
  if (last) (last as OscillatorNode).onended = () => tones === c && (hush(), done());
}

const nameOf = (file: string) => file.replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().replace(/^./, (c) => c.toUpperCase());

/** a new song not yet added, kept while the page is open: closing the window mustn't lose the words */
interface Draft { file: TuneFile | null; from: string; pick: number; name: string; lang: Lang; words: string }
let draft: Draft | null = null;

/** `old`: a song already kept, being changed. */
export function OwnSongForm({ old, onDone, onBack }: { old?: OwnSong; onDone: (id: string) => void; onBack: () => void }) {
  const [d] = useState(() => (old ? null : draft));
  const [file, setFile] = useState<TuneFile | null>(d?.file ?? null), [from, setFrom] = useState(d?.from ?? ""), [pick, setPick] = useState(d?.pick ?? 0), [name, setName] = useState(d?.name ?? old?.name ?? ""), [lang, setLang] = useState<Lang>(d?.lang ?? old?.lang ?? useSing.getState().lang), [words, setWords] = useState(d?.words ?? old?.lyrics ?? "");
  const [error, setError] = useState<string | null>(null), [over, setOver] = useState(false), [playing, setPlaying] = useState(false), input = useRef<HTMLInputElement>(null), box = useRef<HTMLDivElement>(null), asked = useRef(0);
  const line: Pick<Line, "notes" | "rests" | "bpm"> | null = file ? file.lines[pick] : old ? { notes: old.phrases.flat(), rests: old.rests, bpm: old.bpm } : null;
  useEffect(() => (ensureDictionary(), hush), []);
  useEffect(() => void box.current?.querySelector<HTMLElement>("h3")?.focus(), []);

  useEffect(() => {
    if (!old) draft = { file, from, pick, name, lang, words };
  }, [file, from, pick, name, lang, words]);

  const quiet = () => (hush(), setPlaying(false));
  const take = async (f: File | undefined) => {
    if (!f) return;
    const n = ++asked.current;
    quiet();
    setError(null);
    try {
      if (f.size > LARGEST) throw new Error("That file is too large to be a MIDI tune (over 4 MB).");
      const read = readTuneFile(new Uint8Array(await f.arrayBuffer()));
      if (n !== asked.current) return;
      setFile(read);
      setFrom(f.name);
      setPick(0);
      // a file's own title and words are a start; anything typed already stays
      setName((s) => s.trim() || (read.title ?? nameOf(f.name)).slice(0, 80));
      setWords((s) => (s.trim() ? s : (read.lines[0].words ?? read.words ?? "")));
    } catch (e) {
      if (n === asked.current) setError(e instanceof RangeError ? "This MIDI file is damaged and can’t be read." : String((e as Error).message ?? e));
    }
  };

  const dictionary = useSing((s) => s.syllables), dialect = useSing((s) => s.dialect);
  const typed = words.split("\n").map((l) => l.trim()).filter(Boolean);
  const fit = useMemo(() => {
    if (!line || !typed.length) return null;
    const count = (s: string) => lyricsToSyllables(s, lang, dialect).length, text = typed.join("\n"), tune = ownSong(line, "", lang, text);
    const cuts = fitWords(tune, text, lyricsToSyllables(text, lang, dialect), count).cuts;
    const flat = tune.phrases.flat(), notes = flat.filter((n) => !n[2]).length;
    let at = 0;
    const rows = typed.map((l) => {
      const n = count(l), c = n && cuts ? cuts[at++] : undefined;
      let sung = 0;
      // round again when there are more words than tune
      if (c) for (let i = c[0]; i < c[1]; i++) if (!flat[i % flat.length][2]) sung++;
      return { l, n, sung };
    });
    return { rows, notes, used: rows.reduce((s, r) => s + r.sung, 0) };
    // the dictionary arriving changes how English words divide
  }, [file, pick, old, words, lang, dialect, dictionary]);

  const save = () => {
    if (!line || !typed.length) return;
    if (!old && !roomForMore()) return setError("Forty songs are kept here already. Remove one to make room.");
    const text = typed.join("\n"), s = ownSong(line, name.trim() || "My song", lang, text, from ? `From ${from}` : old?.by);
    // a changed song leaves the page first, so its old words aren't taken for the player's own
    if (old && useSing.getState().tune === old.id) useSing.getState().setTune(TUNES[0].id);
    if (!keepSong(s, old?.id)) {
      if (old) keepSong(old, s.id);
      else dropSong(s.id);
      return setError("This browser has no room to keep the song. Allow this site to store data, or remove a song, and try again.");
    }
    draft = null;
    onDone(s.id);
  };

  return (
    <div className="own" ref={box}>
      <h3 tabIndex={-1}>{old ? "Change your song" : "Add your own song"}</h3>
      <p className="hint">Your file and words stay in this browser. Nothing is uploaded, and links you copy leave them out.</p>
      <div className={`own-drop${over ? " over" : ""}`} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={(e) => (e.preventDefault(), setOver(false), void take(e.dataTransfer.files[0]))}>
        <input ref={input} type="file" accept=".mid,.midi,.kar,.rmi,audio/midi,audio/x-midi" className="sr" tabIndex={-1} aria-label="Tune file" onChange={(e) => (void take(e.target.files?.[0]), (e.target.value = ""))} />
        <Chip className={line ? "" : "on"} hue="amber" onClick={() => input.current?.click()}>{line ? "Choose another file" : "Choose a tune file"}</Chip>
        <span>{from || (old ? old.by ?? "The tune you added" : "A MIDI file: .mid, .midi or .kar. You can drop it here.")}</span>
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
      {line && (
        <>
          <label className="own-field"><span>Name</span><input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="My song" /></label>
          {file && (
            <div className="own-tune">
              <Menu label="Melody" value={String(pick)} onChange={(v) => (quiet(), setPick(Number(v)))} options={file.lines.map((l, i) => ({ value: String(i), label: `${l.name} · ${l.notes.length} notes` }))} />
              <Chip on={playing} onClick={() => (playing ? quiet() : (setPlaying(true), listen(file.lines[pick], () => setPlaying(false))))}>{playing ? "Stop" : "Listen"}</Chip>
            </div>
          )}
          {file && file.lines.length > 1 && <p className="hint">Listen, and pick the part that carries the tune.</p>}
          <LangPick value={lang} onChange={setLang} />
          <label className="own-field"><span>Words, one line for each line of the song</span><textarea className="words" rows={7} value={words} lang={lang} spellCheck={false} onChange={(e) => setWords(e.target.value)} placeholder="Type or paste the words you want sung" /></label>
          {file && words && (words === file.lines[pick].words || words === file.words) && <p className="hint">These words came with the file. Check them, and join any that are split into syllables.</p>}
          {fit && (
            <details className="own-fit">
              <summary>{fit.used >= fit.notes * 0.97 ? "The words fill the tune" : `The words cover ${fit.used} of the tune’s ${fit.notes} notes`}</summary>
              <ol>{fit.rows.map((r, i) => <li key={i}><span>{r.l}</span><small className={Math.abs(r.n - r.sung) > Math.max(2, r.n * 0.35) ? "odd" : undefined}>{r.n} {r.n === 1 ? "syllable" : "syllables"}, {r.sung} {r.sung === 1 ? "note" : "notes"}</small></li>)}</ol>
              <p className="hint">Closer numbers fit better. Extra notes are held on a vowel; extra syllables share a note.</p>
            </details>
          )}
        </>
      )}
      <div className="own-end">
        <Chip onClick={onBack}>Back</Chip>
        {line && <Chip className="on" hue="amber" disabled={!typed.length} onClick={save}>{old ? "Save changes" : "Add to my songs"}</Chip>}
      </div>
    </div>
  );
}

/** The two small buttons beside one of the player's songs. */
export function OwnTools({ song, onChange }: { song: OwnSong; onChange: () => void }) {
  const [sure, setSure] = useState(false);
  const drop = () => {
    if (!sure) return setSure(true);
    if (useSing.getState().tune === song.id) useSing.getState().setTune(TUNES[0].id);
    dropSong(song.id);
  };
  return (
    <span className="own-tools">
      <Chip label={`Change ${song.name}`} onClick={onChange}>Change</Chip>
      <Chip hue="ruby" on={sure} label={sure ? `Remove ${song.name} for good` : `Remove ${song.name}`} onClick={drop}>{sure ? "For good?" : "Remove"}</Chip>
    </span>
  );
}
