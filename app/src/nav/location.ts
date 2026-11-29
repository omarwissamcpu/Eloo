// GPS for eloo, on every phone.
// Uses expo-location's newer API: on Android it tries Google Play services first and falls back
// to the phone's own GPS, so it also works on Huawei phones without Google services (AppGallery).
import { Location, LocationProfile, type Position } from 'expo-location/next';
import * as LegacyLocation from 'expo-location';

export type Fix = {
  lat: number;
  lng: number;
  heading: number | null;
  speed: number | null; // m/s
  accuracy: number | null; // m
  altitude: number | null; // m above sea level (approx.)
  timestamp: number;
};

const toFix = (p: Position): Fix => ({
  lat: p.coordinates.latitude,
  lng: p.coordinates.longitude,
  heading: p.heading,
  speed: p.speed,
  accuracy: p.horizontalAccuracy,
  altitude: p.mslAltitude ?? p.altitude,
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

/** Compass heading in degrees (0 = north) from the phone's magnetometer; works without Google services. */
export function watchCompass(onHeading: (deg: number, accuracy: number) => void): () => void {
  let sub: { remove: () => void } | null = null;
  let stopped = false;
  LegacyLocation.watchHeadingAsync((h) => onHeading(h.trueHeading >= 0 ? h.trueHeading : h.magHeading, h.accuracy))
    .then((s) => {
      if (stopped) s.remove();
      else sub = s;
    })
    .catch(() => onHeading(-1, 0));
  return () => {
    stopped = true;
    sub?.remove();
  };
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
