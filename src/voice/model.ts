import { VoiceModel } from "./analysis.ts";
import { bodyKey, type BodyMix } from "./body.ts";

/** Anatomy models by body, most recent last; only the last few are kept (each lives in the engine too). */
const cache = new Map<string, VoiceModel>();
const KEEP = 10;

export function getModel(body: BodyMix, sampleRate: number): VoiceModel {
  const key = `${bodyKey(body)}@${sampleRate}`;
  let m = cache.get(key);
  if (m) cache.delete(key);
  else m = new VoiceModel(body, sampleRate);
  cache.set(key, m);
  if (cache.size > KEEP) {
    const [oldest, old] = cache.entries().next().value!;
    cache.delete(oldest);
    old.dispose();
  }
  return m;
}
