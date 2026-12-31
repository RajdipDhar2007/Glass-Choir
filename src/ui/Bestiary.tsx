import { useState } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { useStore } from "../voice/store.ts";
import { creatureById, CREATURES, type ParamDef } from "../wasm/engine.ts";
import { LOOKS } from "../world/animal.ts";
import { creatureNow } from "./instruments.tsx";
import { Chip, KnobPages, Main, Menu, Section, useLive, useSpace } from "./parts.tsx";

const fmt = (v: number, p: ParamDef) => ({ value: v.toFixed(p.digits ?? (p.max - p.min <= 2 ? 2 : v < 100 && p.log ? 1 : 0)), unit: p.unit });

export function Bestiary() {
  const { creature, setCreature, cparams, setCParam, playCall, hold, toggleBreath, keyCall, setKeyCall } = useStore(), def = creatureById(creature)!, [last, setLast] = useState<string | null>(null);
  const live = useLive(() => engine.latestCreature?.t.id === creature ? (engine.latestCreature.t.call ?? null) : null);
  // while a call plays the dials follow it, a few times a second
  const tick = useLive(() => (live ? Math.floor(performance.now() / 60) : 0));
  void tick;
  const press = (id: string) => (live === id ? engine.stopCall() : (setLast(id), playCall(id)));
  useSpace(() => press(live ?? def.calls.find((c) => c.id === last)?.id ?? def.calls[0].id));
  const now = live ? creatureNow(creature).t.params : null, pages = [];
  for (let i = 0; i < def.params.length; i += 8) pages.push({ name: ["Voice", "More", "Yet more"][pages.length], knobs: def.params.slice(i, i + 8).map((p) => ({ label: p.label, value: now?.[p.key] ?? cparams[creature]?.[p.key] ?? p.default, min: p.min, max: p.max, log: p.log, reset: p.default, onChange: (v: number) => setCParam(p.key, v), format: (v: number) => fmt(v, p) })) });
  return (
    <>
      <Section lead title={def.name} note={<i>{def.latin}</i>}>
        <div className="beasts" role="group" aria-label="Animals">
          {CREATURES.map((c) => <button key={c.id} type="button" className={c.id === creature ? "on" : ""} aria-pressed={c.id === creature} onClick={() => setCreature(c.id)} style={{ "--c": LOOKS[c.id]?.tint } as React.CSSProperties}>{c.name}</button>)}
        </div>
        <p className="lede">{def.blurb}</p>
        <div className="calls">
          {def.calls.map((c) => <Main key={c.id} label={c.name} playing={live === c.id} title={c.hint} onClick={() => press(c.id)} />)}
        </div>
        <div className="row wrap">
          <Chip on={hold} onClick={() => void toggleBreath()} title="Keeps the breath on, so the dials can be heard">Breathe</Chip>
          <Menu show label="Keys play" value={keyCall ?? ""} options={[{ value: "", label: "Held voice" }, ...def.calls.map((c) => ({ value: c.id, label: c.name }))]} onChange={(id) => setKeyCall(id || null)} />
        </div>
      </Section>
      <Section title="Shape the animal" note={live ? "following the call" : undefined}>
        {def.role && <p className="hint">{def.role}</p>}
        <KnobPages key={def.id} label={def.name} pages={pages} hue="emerald" />
      </Section>
    </>
  );
}
