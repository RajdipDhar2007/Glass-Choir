/** Who is singing: the voice, and the body it is grown in. */
import { useRef } from "react";
import { bodyLabel, PRESETS, sameBody, type BodyMix } from "../voice/body.ts";
import { useSing } from "../voice/singing.ts";
import { readAsEnglish, useSpeech } from "../voice/speech.ts";
import { useStore } from "../voice/store.ts";
import { chooseBody, pickVoice, voiceChoiceOf, voiceGroupOf, voiceMenu } from "../voice/voices.ts";
import type { DialectPreset, Lang } from "../wasm/engine.ts";
import type { BodyName } from "../worklet/protocol.ts";
import { Chip, Menu, Section, Segmented } from "./parts.tsx";

const W = 120, H = 62, P = 9, q = (x: number) => Math.min(1, Math.max(0, Math.round(x / 0.05) * 0.05));
const X = (u: number) => P + u * (W - 2 * P), Y = (v: number) => P + v * (H - 2 * P);

/** Any body between a man, a woman and a child: a point in the pane they span. */
function BodyPad() {
  const { body, previewBody, setBody } = useStore(), drag = useRef<{ id: number; at: BodyMix } | null>(null);
  const at = (e: React.PointerEvent): BodyMix => {
    const r = e.currentTarget.getBoundingClientRect(), u = Math.min(1, Math.max(0, (((e.clientX - r.left) / r.width) * W - P) / (W - 2 * P))), v = Math.min(1, Math.max(0, (((e.clientY - r.top) / r.height) * H - P) / (H - 2 * P))), child = q(v);
    return { child, female: child < 1 ? q(0.5 + (u - 0.5) / (1 - Math.min(v, 0.999))) : (drag.current?.at.female ?? body.female) };
  };
  const move = (b: BodyMix) => {
    if (!drag.current || sameBody(b, drag.current.at)) return;
    drag.current.at = b;
    previewBody(b);
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d) setBody(d.at);
  };
  return (
    <div
      className="body-pad" role="slider" tabIndex={0} aria-label="Body between male, female and child" aria-valuetext={bodyLabel(body)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(body.child * 100)}
      title="Drag to blend a body; the arrow keys step"
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, at: body };
        move(at(e));
      }}
      onPointerMove={(e) => drag.current?.id === e.pointerId && move(at(e))}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        const { female, child } = body, to = { ArrowLeft: { female: q(female - 0.05), child }, ArrowRight: { female: q(female + 0.05), child }, ArrowUp: { female, child: q(child - 0.05) }, ArrowDown: { female, child: q(child + 0.05) }, Home: PRESETS.male }[e.key];
        if (!to) return;
        e.preventDefault();
        if (!sameBody(to, body)) setBody(to);
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <path d={`M${X(0)} ${Y(0)}H${X(0.5)}L${X(0.5)} ${Y(1)}Z`} fill="#1f4fbf" fillOpacity=".55" />
        <path d={`M${X(1)} ${Y(0)}H${X(0.5)}L${X(0.5)} ${Y(1)}Z`} fill="#b3182b" fillOpacity=".55" />
        <path d={`M${X(0.25)} ${Y(0.5)}H${X(0.75)}L${X(0.5)} ${Y(1)}Z`} fill="#f2a51e" fillOpacity=".6" />
        <path d={`M${X(0)} ${Y(0)}H${X(1)}L${X(0.5)} ${Y(1)}ZM${X(0.5)} ${Y(0)}V${Y(1)}M${X(0.25)} ${Y(0.5)}H${X(0.75)}`} fill="none" stroke="#0c0c0e" strokeWidth="2.5" strokeLinejoin="round" />
        <circle cx={X(0.5 + (body.female - 0.5) * (1 - body.child))} cy={Y(body.child)} r="5" fill="#fff4dc" stroke="#0c0c0e" strokeWidth="2" />
      </svg>
    </div>
  );
}

export function SingerSection({ speak = false }: { speak?: boolean }) {
  const { body, register, source } = useStore(), vibrato = useSing((s) => s.vibrato), song = useSing((s) => s.lang), { text, ipa, california, openInEnglish } = useSpeech();
  const offered = speak && readAsEnglish(text, openInEnglish ? "en" : song, ipa), choice = voiceChoiceOf(body, register, source, vibrato), m = voiceMenu({ choice, california, offered, speak });
  return (
    <Section title="Singer" note={bodyLabel(body)}>
      <div className="singer">
        <div className="singer-pick">
          <Menu label="Voice" title={m.note} value={m.value} options={m.options} onChange={(v) => pickVoice(v, offered)} />
          <Segmented<BodyName> label="Body" value={voiceGroupOf(body, choice, register)} onChange={chooseBody} options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }, { value: "child", label: "Child" }]} />
        </div>
        <BodyPad />
      </div>
    </Section>
  );
}

const LANGS: { value: Lang; label: string }[] = [{ value: "en", label: "English" }, { value: "hi", label: "हिन्दी" }, { value: "bn", label: "বাংলা" }, { value: "tr", label: "Türkçe" }, { value: "es", label: "Español" }, { value: "fi", label: "Suomi" }];
/** The language typed words are read in; Mandarin, Japanese, Korean and Russian are known by their own letters. */
export function LangPick(p: { value: Lang; onChange: (l: Lang) => void; off?: boolean; children?: React.ReactNode }) {
  const { dialect, setDialect } = useSing();
  return (
    <div className="row wrap" role="group" aria-label="Language">
      {LANGS.map((l) => <Chip key={l.value} hue="cobalt" on={!p.off && p.value === l.value} onClick={() => p.onChange(l.value)}>{l.label}</Chip>)}
      {p.children}
      {!p.off && p.value === "es" && <Menu<DialectPreset> label="Spanish accent" value={dialect} onChange={setDialect} options={[{ value: "neutro", label: "Neutro" }, { value: "rioplatense", label: "Rioplatense" }, { value: "castellano", label: "Castellano" }]} />}
    </div>
  );
}
