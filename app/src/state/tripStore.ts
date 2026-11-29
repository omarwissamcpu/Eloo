// Trips are never lost: if the server can't be reached when a drive ends, the trip is kept on
// the phone, shown in My trips straight away, and uploaded the next time the server answers.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Mode, Trip, TripDetail, TripPlace, TripStop } from '../api';

const KEY = 'eloo.pendingTrips.v1';

export type TripBody = {
  mode: Mode;
  from: TripPlace;
  to: TripPlace;
  startedAt: number;
  endedAt: number;
  distance: number;
  maxKmh: number;
  trafficDelay: number;
  reports: number;
  arrived: boolean;
  path: [number, number][];
  stops: TripStop[];
};

type Pending = { id: string; body: TripBody };
type Call = <T>(path: string, opts?: { method?: string; body?: unknown }) => Promise<T>;

async function read(): Promise<Pending[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) || '[]');
  } catch {
    return [];
  }
}
const write = (list: Pending[]) => AsyncStorage.setItem(KEY, JSON.stringify(list.slice(-50))).catch(() => {});

/** Same numbers the server works out, so a local trip looks exactly like a saved one. */
function toDetail(id: string, b: TripBody): TripDetail {
  const duration = Math.round((b.endedAt - b.startedAt) / 1000);
  return {
    id,
    mode: b.mode,
    from: b.from,
    to: b.to,
    startedAt: b.startedAt,
    endedAt: b.endedAt,
    distance: Math.round(b.distance),
    duration,
    avgKmh: duration > 0 ? Math.round(b.distance / 1000 / (duration / 3600)) : 0,
    maxKmh: Math.round(b.maxKmh),
    trafficDelay: Math.round(b.trafficDelay),
    reports: b.reports,
    points: b.distance >= 1000 ? 3 : 0,
    arrived: b.arrived,
    stopCount: b.stops.length,
    path: b.path,
    stops: b.stops,
  };
}

export const isLocalTrip = (id: string) => id.startsWith('local_');

/** Save a finished trip: on the server when possible, otherwise on the phone. */
export async function saveTrip(call: Call, body: TripBody): Promise<TripDetail> {
  try {
    return (await call<{ trip: TripDetail }>('/trips', { body })).trip;
  } catch {
    const id = `local_${body.startedAt}`;
    await write([...(await read()).filter((p) => p.id !== id), { id, body }]);
    return toDetail(id, body);
  }
}

/** Upload trips kept on the phone. Safe to call often. */
export async function syncTrips(call: Call) {
  const list = await read();
  if (!list.length) return;
  const left: Pending[] = [];
  for (const p of list) {
    try {
      await call('/trips', { body: p.body });
    } catch (e) {
      const status = (e as { status?: number }).status;
      // Rejected as invalid (4xx other than auth): drop it instead of retrying forever.
      if (!(status && status >= 400 && status < 500 && status !== 401)) left.push(p);
    }
  }
  await write(left);
}

export async function localTrips(): Promise<Trip[]> {
  return (await read()).map((p) => toDetail(p.id, p.body)).sort((a, b) => b.startedAt - a.startedAt);
}

export async function localTrip(id: string): Promise<TripDetail | null> {
  const p = (await read()).find((x) => x.id === id);
  return p ? toDetail(p.id, p.body) : null;
}

export async function deleteLocalTrip(id: string) {
  await write((await read()).filter((p) => p.id !== id));
}
