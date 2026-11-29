import { API_URL } from './config';

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  // Give up after 12 s so a sleeping server falls back quickly instead of hanging.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 12000);
  opts.signal?.addEventListener('abort', () => timeout.abort());
  try {
    res = await fetch(API_URL + path, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: timeout.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError' && opts.signal?.aborted) throw e;
    throw new ApiError(0, 'network');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'server_error');
  return data as T;
}

// ---- Shared types (mirror the backend responses) ---------------------------

export type User = {
  id: string;
  phone: string | null;
  isGuest: boolean;
  name: string | null;
  avatar: string | null;
  lang: string;
  points: number;
};

export type Place = {
  id: string;
  kind: 'home' | 'work' | 'favorite';
  label: string | null;
  address: string | null;
  lat: number;
  lng: number;
};

export type SearchResult = { id: string; name: string; address: string; category: string | null; lat: number; lng: number };

export type Step = {
  type: string;
  modifier: string | null;
  exit: number | null;
  location: [number, number];
  name: string | null;
  ref: string | null;
  distance: number;
  duration: number;
};

export type Mode = 'car' | 'motorcycle' | 'taxi' | 'bike' | 'walk';

export type Route = {
  id: string;
  mode: Mode;
  distance: number;
  baseDuration: number;
  duration: number;
  trafficDelay: number;
  trafficCoverage: number;
  blocked: boolean;
  incidents: string[];
  summary: string;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  steps: Step[];
  /** Live traffic along the geometry: [fromIndex, toIndex, 1 slow | 2 heavy]. */
  traffic?: [number, number, number][];
  /** Normal speed (km/h) of each segment, used to refresh the traffic colours while driving. */
  expected?: number[];
};

export type Incident = {
  id: string;
  type: string;
  subtype: string | null;
  lat: number;
  lng: number;
  heading: number | null;
  createdAt: number;
  expiresAt: number;
  confirms: number;
  denies: number;
  comments: { key: string; count: number; last: number }[];
};

export type LatLng = { lat: number; lng: number };

export type TripPlace = { label: string | null; lat: number; lng: number };
export type TripStop = { lat: number; lng: number; startedAt: number; duration: number };

/** A trip as the list shows it. */
export type Trip = {
  id: string;
  mode: Mode;
  from: TripPlace;
  to: TripPlace;
  startedAt: number;
  endedAt: number;
  distance: number; // m
  duration: number; // s
  avgKmh: number;
  maxKmh: number;
  trafficDelay: number; // s
  reports: number;
  points: number;
  arrived: boolean;
  stopCount: number;
};

/** A trip with its route line and stops (detail view). */
export type TripDetail = Trip & { path: [number, number][]; stops: TripStop[] };
