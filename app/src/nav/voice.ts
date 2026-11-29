// Voice guidance through the phone's text-to-speech voices.
// Many phones have no Kurdish (Sorani) voice; until eloo ships recorded Kurdish
// voice-over clips, Kurdish users hear English and Settings tells them so.
import * as Speech from 'expo-speech';
import type { Lang } from '../i18n/strings';

const PREFIX: Record<Lang, string[]> = { ar: ['ar'], ckb: ['ckb', 'ku'], en: ['en'] };
const FALLBACK: Record<Lang, Lang | null> = { ckb: 'en', ar: 'en', en: null };
const TTS_LANG: Record<Lang, string> = { ar: 'ar-SA', ckb: 'ckb', en: 'en-US' };

let cache: Speech.Voice[] | null = null;

export async function voices(): Promise<Speech.Voice[]> {
  if (cache && cache.length) return cache;
  try {
    cache = await Speech.getAvailableVoicesAsync();
  } catch {
    cache = [];
  }
  return cache;
}

export const voicesFor = (all: Speech.Voice[], lang: Lang) =>
  all.filter((v) => PREFIX[lang].some((p) => v.language?.toLowerCase().startsWith(p)));

/** The language guidance will actually be spoken in on this phone. */
export async function speechLang(appLang: Lang): Promise<Lang> {
  const all = await voices();
  // An empty list usually means the platform can't enumerate voices: trust the system.
  if (all.length === 0 || voicesFor(all, appLang).length > 0) return appLang;
  const fb = FALLBACK[appLang];
  return fb && voicesFor(all, fb).length > 0 ? fb : appLang;
}

/**
 * The six eloo voices (brand voice: 3 female + 3 male, one warm default).
 * Until recorded eloo voices exist they are the phone's own voice for the language, each with
 * its own pitch and pace, and a matching female/male system voice when the phone labels one.
 */
export const ELOO_VOICES = [
  { key: 'noor', gender: 'female', pitch: 1.08, rate: 1.0 },
  { key: 'sara', gender: 'female', pitch: 1.2, rate: 1.04 },
  { key: 'zainab', gender: 'female', pitch: 1.0, rate: 0.94 },
  { key: 'ali', gender: 'male', pitch: 0.88, rate: 1.0 },
  { key: 'hassan', gender: 'male', pitch: 0.78, rate: 0.95 },
  { key: 'karim', gender: 'male', pitch: 0.95, rate: 1.06 },
] as const;
export type ElooVoiceKey = (typeof ELOO_VOICES)[number]['key'];
export const DEFAULT_VOICE: ElooVoiceKey = 'noor';

function systemVoiceFor(gender: 'female' | 'male', lang: Lang, index: number): string | undefined {
  const list = voicesFor(cache || [], lang);
  if (!list.length) return undefined;
  const tagged = list.filter((v) => new RegExp(`(^|[^a-z])${gender}`, 'i').test(`${v.identifier} ${v.name}`));
  const pool = tagged.length ? tagged : list;
  return pool[index % pool.length]?.identifier;
}

/** voiceKey: 'eloo:<name>' for an eloo voice, a phone voice id, or null for the default eloo voice. */
export function say(text: string, lang: Lang, voiceKey?: string | null) {
  Speech.stop();
  const key = (voiceKey?.startsWith('eloo:') ? voiceKey.slice(5) : voiceKey ? null : DEFAULT_VOICE) as ElooVoiceKey | null;
  const preset = ELOO_VOICES.find((v) => v.key === key);
  const base = lang === 'en' ? 1.0 : 0.95;
  if (preset) {
    const idx = ELOO_VOICES.filter((v) => v.gender === preset.gender).findIndex((v) => v.key === preset.key);
    Speech.speak(text, { language: TTS_LANG[lang], voice: systemVoiceFor(preset.gender, lang, idx), pitch: preset.pitch, rate: base * preset.rate });
  } else {
    Speech.speak(text, { language: TTS_LANG[lang], voice: voiceKey || undefined, rate: base });
  }
}

export const stopSpeaking = () => Speech.stop();
