import { useEffect } from "react";
import { PARTS, useChoir } from "../choir/choir.ts";
import type { Style } from "../choir/arrange.ts";
import { useSing } from "../voice/singing.ts";
import { PART_COLOUR } from "./draw.ts";
import { Chip, KnobPages, Main, Section, Segmented, Slider, useSpace } from "./parts.tsx";
import { Lyrics, TuneMenu, tuneKnobs } from "./Sing.tsx";

const ABOUT: Record<Style, string> = {
  hymn: "Everyone sings the words, a chord to every beat or two.",
  hum: "The sopranos sing; the others hold the harmony on “oo”.",
  round: "Everyone sings the tune, one after another, entering where it clashes least.",
};

export function Choir() {
  const c = useChoir(), on = c.status !== "idle", press = () => (on ? c.stop() : void c.play());
  useSing((s) => s.tempo + s.key * 100);
  useSpace(press);
  useEffect(() => () => useChoir.getState().stop(), []);
  return (
    <>
      <Section lead title="Choir" note={c.keyName ? `in ${c.keyName}` : "four voices, from one tune"}>
        <Lyrics keys={false} />
        <div className="row">
          <Main playing={on} busy={c.status === "preparing" ? `Taking breath… ${Math.round(c.ready * 100)} %` : null} label="Raise the choir" onClick={press} />
          <TuneMenu onPick={() => on && void c.play()} />
        </div>
        <Segmented<Style> label="Setting" hue="violet" value={c.style} onChange={(s) => { const again = on; c.setStyle(s); if (again) void useChoir.getState().play(); }} options={[{ value: "hymn", label: "Hymn" }, { value: "hum", label: "Hum" }, { value: "round", label: "Round" }]} />
        <p className="hint">{ABOUT[c.style]}</p>
        {c.error && <p className="problem" role="alert">{c.error}</p>}
      </Section>
      <Section title="Voices" note="tap a singer to hush them">
        <div className="parts">
          {PARTS.map((name, i) => (
            <div key={name} className={`part${c.parts[i].on ? "" : " off"}`} style={{ "--c": PART_COLOUR[i] } as React.CSSProperties}>
              <button type="button" className="part-name" aria-pressed={c.parts[i].on} onClick={() => c.setPart(i, { on: !c.parts[i].on })} title={c.parts[i].on ? `Hush the ${name.toLowerCase()}` : `Bring back the ${name.toLowerCase()}`}><i aria-hidden="true" />{name}</button>
              <Slider bare label={`${name} level`} value={c.parts[i].level} min={0} max={1.6} onChange={(level) => c.setPart(i, { level })} />
              <button type="button" className="solo" onClick={() => { const alone = c.parts.every((p, k) => p.on === (k === i)); PARTS.forEach((_, k) => c.setPart(k, { on: alone || k === i })); }} aria-label={`${name} alone`} title="Alone, or all together">Solo</button>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Song and files">
        <KnobPages label="Tune" pages={[{ name: "Tune", knobs: tuneKnobs() }]} />
        <div className="row wrap">
          <Chip on={c.loop} onClick={() => c.setLoop(!c.loop)}>Repeat</Chip>
          <Chip hue="emerald" disabled={c.saving} onClick={() => void c.saveMix()} title="The whole choir in this room, as a 24-bit WAV">{c.saving ? "Singing it to file…" : "Save WAV"}</Chip>
          <Chip hue="emerald" disabled={c.saving} onClick={() => void c.saveStems()} title="Four dry WAVs in a zip, for your own mix">Save parts</Chip>
        </div>
      </Section>
    </>
  );
}
