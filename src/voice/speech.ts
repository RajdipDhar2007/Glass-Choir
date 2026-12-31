/**
 * Main-thread speech planning: text/IPA → phrases → gestural plan → worklet.
 */
import { create } from "zustand";
import type { BodyMix } from "../wasm/types.ts";
import { EnglishG2P, lyricsToSyllables, MandarinLexicon, hasHan, isMandarinText, speakPhrases as readText, type DialectPreset, type Lang, type Phrase } from "../wasm/engine.ts";
import { tokenizeIpa } from "../wasm/engine.ts";
import { planPhrases, type Plan, type Segment } from "../wasm/engine.ts";
import { engine } from "../audio/AudioEngine.ts";
import type { Gesture } from "../wasm/types.ts";
import { ipaPhraseTexts } from "./skipped.ts";
import { wordSpans, type WordSpan } from "./words.ts";

export const g2p = new EnglishG2P();
/** the Mandarin front end's lexicon, loaded when lyrics first have Han characters */
export const zh = new MandarinLexicon();

interface SpeechState {
  text: string;
  /** the text is IPA */
  ipa: boolean;
  /** Only applies to English text, never the IPA pad or songs. */
  california: boolean;
  /** A direct listening link opens Speak in English, even over a saved song in another language, until a language is picked or Speak is left. */
  openInEnglish: boolean;
  rate: number;
  edit: (e: { text?: string; ipa?: boolean; california?: boolean; rate?: number }) => void;
}

export const useSpeech = create<SpeechState>((set) => ({
  text: "Hello. Can you hear me?",
  ipa: false,
  california: false,
  openInEnglish: false,
  rate: 1,
  edit: (e) => {
    set(e);
  },
}));

/**
 * Whether all of the text is read as English, so California applies: not IPA, not another language's
 * chip, and in the browser no Mandarin in it.
 */
/** whether Latin words are read as English with this chip (Hindi's and Bengali's have none of their own) */
export const readsEnglish = (lang: Lang): boolean => lang === "en" || lang === "hi" || lang === "bn";

/** Hindi's and Bengali's letters: the engine reads them for speech, whatever the chip */
export const hasIndic = (text: string): boolean => /[\p{Script=Devanagari}\p{Script=Bengali}]/u.test(text);

export function readAsEnglish(text: string, lang: Lang, ipa: boolean): boolean {
  return !ipa && !hasIndic(text) && lang === "en" && !isMandarinText(text, lang);
}

export interface SpokenPlan {
  plan: Plan;
  /** worklet-clock offset of the plan's time 0 (set when the worklet confirms) */
  offset: number | null;
  id: number;
  transcription: string;
  /** each word's span in the plan */
  words: WordSpan[];
}

let current: SpokenPlan | null = null;
/** the plan a stop cut short: its words are no longer being said */
let cutId = -1;
/**
 * bumped by every stop by the player and every new request: text still waiting for audio or the
 * dictionary then gives up (the audio rebuilt lighter isn't a stop: see `cutSpeech`)
 */
let speakToken = 0;
const listeners = new Set<(p: SpokenPlan | null) => void>();
engine.onPlanned((m) => {
  if (current && m.id === current.id) {
    current = { ...current, offset: m.t0 };
    for (const l of listeners) l(current);
  }
});

export function onPlan(l: (p: SpokenPlan | null) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function currentPlan(): SpokenPlan | null {
  return current;
}

export function ipaToPhrases(text: string): Phrase[] {
  return ipaPhraseTexts(text).map((p) => ({ segments: tokenizeIpa(p), intonation: "statement" as const, pause: 0.3, words: [] }));
}

export function transcribe(phrases: { segments: Segment[]; intonation?: string }[]): string {
  return phrases.map((p) => p.segments.map((s) => (s.stress === 1 ? "ˈ" : s.stress === 2 ? "ˌ" : "") + s.ipa + (s.wordEnd ? " " : "")).join("").trim() + (p.intonation === "question" ? "?" : "")).join(" | ");
}

export function speakPhrases(phrases: { segments: Segment[]; intonation?: "statement" | "question" | "flat"; pause?: number; words?: string[] }[], o: { body: BodyMix; rate: number; f0: number; englishSpeech?: boolean; lang?: Lang }): SpokenPlan {
  return playPlan(phrases, planPhrases(phrases, { ...o, t0: 0 }));
}

function playPlan(phrases: { segments: Segment[]; intonation?: string; words?: string[] }[], plan: Plan): SpokenPlan {
  const id = engine.schedule({ gestures: plan.gestures.map((g: Gesture) => ({ ...g, targets: { ...g.targets } })), segments: plan.segments, end: plan.end });
  current = { plan, offset: null, id, transcription: transcribe(phrases), words: wordSpans(phrases, plan) };
  for (const l of listeners) l(current);
  return current;
}

/**
 * Say text: IPA, or words split into script runs, each read by its reader (Han characters and
 * lines of toned pinyin as Mandarin, other Latin words as `lang`, English unless said), after
 * `ready` (e.g. audio startup) resolves. Says nothing (null) if stopped meanwhile (the tab or the
 * body changing) or asked to say something else; a rebuild of the audio done meanwhile doesn't
 * stop it.
 */
export async function speakText(text: string, o: { ipa: boolean; california?: boolean; lang?: Lang; dialect?: DialectPreset; body: BodyMix; rate: number; f0: number }, ready?: () => Promise<void>): Promise<SpokenPlan | null> {
  const token = ++speakToken;
  await ready?.();
  if (token !== speakToken || !text.trim()) return null;
  const lang = o.lang ?? "en";
  let phrases: Phrase[];
  // with Mandarin in it, English words carry English speech's rules on their own segments, and the
  // rest of the plan is not English
  let mandarin = false;
  if (o.ipa) phrases = ipaToPhrases(text);
  else {
    mandarin = isMandarinText(text, lang);
    // the dictionary unavailable, the letter-to-sound rules still work; the lexicon unavailable,
    // Han characters aren't said
    await Promise.all([readsEnglish(lang) || mandarin ? g2p.load().catch(() => {}) : null, mandarin && hasHan(text) ? zh.load().catch(() => {}) : null]);
    // stopped or replaced while the dictionaries loaded (the first time, a download)
    if (token !== speakToken) return null;
    // California reads English text on its own; text with Mandarin in it keeps the mixed reader
    if (o.california && readAsEnglish(text, lang, o.ipa)) {
      const [spoken, plan] = g2p.readCalifornia(text, { body: o.body, f0: o.f0, rate: o.rate, t0: 0 });
      return spoken.length ? playPlan(spoken, plan) : null;
    }
    phrases = OWN_LETTERS.test(text) ? readSyllables(text, lang, o.dialect) : readText(text, lang, o.dialect);
  }
  if (!phrases.length) return null;
  return speakPhrases(phrases, { ...o, englishSpeech: o.ipa || (!mandarin && readsEnglish(lang) && !hasIndic(text)), lang });
}

/** The player stops speech (Stop, the tab, the body): what is being said, and text still waiting. */
/** Cyrillic, Hangul and kana: scripts the engine reads for songs, as syllables */
const OWN_LETTERS = /[\p{Script=Cyrillic}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Russian, Korean and Japanese for Speak: the song reader's syllables, laid end to end as speech. */
export function readSyllables(text: string, lang: Lang = "en", dialect?: DialectPreset): Phrase[] {
  const out: Phrase[] = [];
  for (const sentence of text.match(/[^.!?。！？…\n]+[.!?。！？…]*/gu) ?? []) {
    let segments: Segment[] = [], words: string[] = [], word = "";
    const close = (pause: number) => {
      if (word) words.push(word);
      if (segments.length) {
        segments[segments.length - 1].wordEnd = true;
        out.push({ segments, intonation: "statement", pause, words });
      }
      (segments = []), (words = []), (word = "");
    };
    for (const s of lyricsToSyllables(sentence, lang, dialect)) {
      if (s.melisma) continue;
      segments.push(...[...s.onset, s.nucleus, ...s.coda].map((q) => ({ ...q })));
      word += s.text;
      if (s.wordEnd || s.phraseEnd) {
        segments[segments.length - 1].wordEnd = true;
        words.push(word);
        word = "";
      }
      if (s.phraseEnd) close(0.18);
    }
    close(0.4);
    const last = out[out.length - 1];
    if (last) {
      last.pause = 0.4;
      if (/[?？]/.test(sentence)) last.intonation = "question";
    }
  }
  return out;
}

export function stopSpeaking(): void {
  speakToken++;
  cutSpeech();
}

/**
 * What the engine is saying ends, but text still waiting is said after all: the audio rebuilt
 * lighter (an overloaded device) took the old engine's score, and the player stopped nothing.
 */
export function cutSpeech(): void {
  engine.stopSpeech();
  if (current) cutId = current.id;
}

/** Whether an utterance is sounding: scheduled (or waiting for the worklet) and not over or stopped. */
export function speakingNow(): boolean {
  const p = current;
  if (!p || p.id === cutId) return false;
  const t = engine.voiceClock();
  if (p.offset === null || t === null) return true;
  return t - p.offset < p.plan.end;
}

/** The word being spoken now (null between words and once the speech is over or stopped). */
export function spokenWordNow(): { key: string; text: string } | null {
  const p = current;
  const t = engine.voiceClock();
  if (!p || p.offset === null || t === null || p.id === cutId) return null;
  const pt = t - p.offset;
  const i = p.words.findIndex((w) => pt >= w.t0 && pt < w.t1 + 0.05);
  return i < 0 ? null : { key: `${p.id}:${i}`, text: p.words[i].text };
}
