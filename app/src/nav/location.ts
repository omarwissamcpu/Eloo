// GPS for eloo, on every phone.
// Uses expo-location's newer API: on Android it tries Google Play services first and falls back
// to the phone's own GPS, so it also works on Huawei phones without Google services (AppGallery).
import { Location, LocationProfile, type Position } from 'expo-location/next';

export type Fix = {
  lat: number;
  lng: number;
  heading: number | null;
  speed: number | null; // m/s
  accuracy: number | null; // m
  timestamp: number;
};

const toFix = (p: Position): Fix => ({
  lat: p.coordinates.latitude,
  lng: p.coordinates.longitude,
  heading: p.heading,
  speed: p.speed,
  accuracy: p.horizontalAccuracy,
  timestamp: p.timestamp,
});

/** Ask for "while using the app" location. Resolves true when granted. */
export async function requestLocation(): Promise<boolean> {
  try {
    const r = await Location.requestForegroundPermissions();
    return r.granted;
  } catch {
    return false;
  }
}

/** Watch the position. kind: 'browse' (calm map view) or 'drive' (turn-by-turn). Returns stop(). */
export function watchLocation(kind: 'browse' | 'drive', onFix: (f: Fix) => void, onError?: () => void): () => void {
  try {
    const handle = Location.watchPosition({
      profile: kind === 'drive' ? LocationProfile.AUTOMOTIVE_NAVIGATION : LocationProfile.DEFAULT,
      onPosition: (p) => onFix(toFix(p)),
      onError: () => onError?.(),
    });
    return () => {
      try {
        handle.dispose();
      } catch {
        // already released
      }
    };
  } catch {
    onError?.();
    return () => {};
  }
}
