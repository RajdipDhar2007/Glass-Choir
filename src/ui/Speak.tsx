import { useEffect, useMemo, useState } from "react";
import { useSing } from "../voice/singing.ts";
import { skippedLines } from "../voice/skipped.ts";
import { currentPlan, onPlan, speakingNow, speakPhrases, speakText, stopSpeaking, useSpeech } from "../voice/speech.ts";
import { useStore } from "../voice/store.ts";
import { tokenizeIpa, type Lang } from "../wasm/engine.ts";
import { soundingSegment } from "./instruments.tsx";
import { Chip, Main, Menu, Section, Slider, useLive, useSpace, Words } from "./parts.tsx";
import { LangPick, SingerSection } from "./Singer.tsx";

export const EXAMPLES: Record<Lang, string[]> = {
  en: ["Hello. Can you hear me?", "She sells sea shells by the sea shore.", "Every sound here is air moving through a throat.", "The quick brown fox jumps over the lazy dog.", "We could grab coffee on the way home.", "Hey, I thought you were coming over after work. Do you still want to go?"],
  hi: ["नमस्ते, आप कैसे हैं?", "मेरा गला काँच का है, और मेरी आवाज़ हवा की।", "बारिश के बाद आसमान बहुत सुंदर लगता है।", "कच्चा पापड़, पक्का पापड़।", "क्या आप मेरे साथ गाना गाएँगे?", "आज यहाँ २५ लोग आए हैं।"],
  bn: ["নমস্কার, আপনি কেমন আছেন?", "আমার গলা কাচের, আর আমার গলার স্বর বাতাসের।", "বৃষ্টির পরে আকাশটা খুব সুন্দর লাগে।", "পাখি পাকা পেঁপে খায়।", "তুমি কি আমার সঙ্গে গান গাইবে?", "আজ এখানে ২৫ জন মানুষ এসেছেন।"],
  tr: ["Merhaba, nasılsın?", "Bugün hava çok güzel.", "Türkçe konuşabiliyor musun?", "Şu köşe yaz köşesi, şu köşe kış köşesi."],
  es: ["Hola. ¿Me oyes?", "El rápido zorro marrón salta sobre el perro perezoso.", "Cada sonido es aire que pasa por una garganta."],
  fi: ["Hei, kuuletko minua?", "Revontulet leiskuvat talven yllä.", "Yöllä Suomi soi hiljaa.", "Ärrän kierrän ympäri orren, ässän pistän taskuun."],
};
const PLACES = ["Lips", "Lip–teeth", "Teeth", "Ridge", "Behind ridge", "Curled back", "Palate", "Soft palate", "Uvula", "Throat", "Folds"];
const CHART: [string, string][] = [
  ["Plosive", "pb __ __ td __ ʈɖ cɟ kɡ qɢ __ ʔ_"], ["Nasal", "_m _ɱ __ _n __ _ɳ _ɲ _ŋ _ɴ __ __"], ["Trill", "_ʙ __ __ _r __ __ __ __ _ʀ __ __"], ["Tap", "__ __ __ _ɾ __ _ɽ __ __ __ __ __"],
  ["Fricative", "ɸβ fv θð sz ʃʒ ʂʐ çʝ xɣ χʁ ħʕ hɦ"], ["Lateral fric.", "__ __ __ ɬɮ __ __ __ __ __ __ __"], ["Approximant", "__ _ʋ __ _ɹ __ _ɻ _j _ɰ __ __ __"], ["Lateral", "__ __ __ _l __ _ɭ _ʎ __ __ __ __"],
];

export function Speak() {
  const { body, start } = useStore(), f0 = useStore((s) => s.source.f0), song = useSing((s) => s.lang), setLang = useSing((s) => s.setLang), dialect = useSing((s) => s.dialect);
  const { text, ipa, california, rate, edit, openInEnglish } = useSpeech(), lang = openInEnglish ? "en" : song;
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(currentPlan()?.transcription ?? ""), [vowel, setVowel] = useState("ɑ");
  const speaking = useLive(speakingNow), now = useLive(() => (speakingNow() ? soundingSegment() : null));
  useEffect(() => onPlan((p) => setSaid(p?.transcription ?? "")), []);
  useEffect(() => {
    // the box opens on an example in the language of the words
    if (Object.values(EXAMPLES).some((l) => l.includes(text)) && !EXAMPLES[lang].includes(text) && !ipa) edit({ text: EXAMPLES[lang][0] });
  }, []);
  const skipped = useMemo(() => (ipa ? skippedLines(text) : []), [ipa, text]);
  const say = async () => {
    setBusy(true);
    await speakText(text, { ipa, california, lang, dialect, body, rate, f0 }, async () => {
      await start();
      if (!useStore.getState().started) throw new Error("no audio");
    }).catch((e) => void (useStore.getState().started && console.error(e))).finally(() => setBusy(false));
  };
  const press = () => (speaking ? stopSpeaking() : void say());
  useSpace(press);
  const pad = async (c: string) => {
    await start();
    if (useStore.getState().started) speakPhrases([{ segments: tokenizeIpa(`ˈ${vowel}${c}${vowel}`), intonation: "flat" }], { body, rate, f0 });
  };
  return (
    <>
      <Section lead title="Speak" note="anything at all">
        <Words value={text} onChange={(t) => edit({ text: t })} onSubmit={() => void say()} label={ipa ? "IPA to speak" : "Text to speak"} placeholder={ipa ? "Type IPA, for example ˈhɛloʊ" : "Type something to say"} lang={ipa ? undefined : lang} ipa={ipa} spell={!ipa} />
        <p className="reading ipa" aria-live="polite">{skipped.length ? skipped.map((l) => <span key={l.what} className="skipped">{l.what}: {l.symbols.join(" ")}</span>) : said ? `/${said}/` : ""}</p>
        <div className="row">
          <Main playing={speaking} busy={busy && !speaking ? "Preparing…" : null} label="Speak" onClick={press} />
          <Menu label="Examples" value="" options={[{ value: "", label: "Examples", disabled: true }, ...EXAMPLES[lang].map((x) => ({ value: x, label: x }))]} onChange={(x) => edit({ text: x, ipa: false })} />
        </div>
        <Slider label="Speed" value={rate} min={0.5} max={1.8} onChange={(v) => edit({ rate: v })} format={(v) => `${v.toFixed(2)}×`} />
        <LangPick value={lang} off={ipa} onChange={(l) => {
          if (l !== lang && EXAMPLES[lang].includes(text)) edit({ text: EXAMPLES[l][0] });
          useSpeech.setState({ openInEnglish: false });
          setLang(l);
          edit({ ipa: false });
        }}>
          <Chip on={ipa} hue="cobalt" onClick={() => edit({ ipa: !ipa })} title="Read the box as phonetic letters">IPA</Chip>
        </LangPick>
        <p className="hint">Hindi, Bengali, Mandarin, Japanese, Korean and Russian are read by their own letters.</p>
      </Section>
      <Section title="Consonants" note="between two vowels" tools={<div className="row tight">{["ɑ", "i", "u", "ə"].map((v) => <Chip key={v} className="ipa" on={vowel === v} hue="cobalt" onClick={() => setVowel(v)} label={`Vowel ${v}`}>{v}</Chip>)}</div>}>
        <div className="chart" tabIndex={0} role="group" aria-label="Consonant chart">
          <table>
            <thead><tr><th scope="col"><span className="sr">Manner</span></th>{PLACES.map((p) => <th key={p} scope="col"><span>{p}</span></th>)}</tr></thead>
            <tbody>
              {CHART.map(([manner, row]) => (
                <tr key={manner}>
                  <th scope="row">{manner}</th>
                  {row.split(" ").map((pair, i) => <td key={i}>{[...pair].map((c, j) => c !== "_" && <button key={j} type="button" className={c === now || (c === "ɡ" && now === "g") ? "now" : ""} onClick={() => void pad(c === "ɡ" ? "g" : c)} aria-label={`${c}, ${manner}, ${PLACES[i]}`}>{c}</button>)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <SingerSection speak />
    </>
  );
}
