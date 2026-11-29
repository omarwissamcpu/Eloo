// Keeps the last JavaScript crash so the next launch can show what went wrong (for test builds).
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'eloo:lastCrash';

export function installCrashCatcher() {
  const EU = (globalThis as any).ErrorUtils;
  if (!EU?.getGlobalHandler) return;
  const prev = EU.getGlobalHandler();
  EU.setGlobalHandler((error: any, isFatal?: boolean) => {
    const text = `${isFatal ? 'FATAL ' : ''}${error?.name || 'Error'}: ${error?.message || String(error)}\n${String(error?.stack || '').split('\n').slice(0, 8).join('\n')}`;
    AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), text })).catch(() => {});
    prev?.(error, isFatal);
  });
}

export async function takeLastCrash(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(KEY);
    return JSON.parse(raw).text;
  } catch {
    return null;
  }
}

export async function saveCrash(text: string) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), text }));
  } catch {
    // ignore
  }
}
