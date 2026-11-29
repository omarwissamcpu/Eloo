// Direct OpenStreetMap fallbacks: when the eloo server can't be reached, the phone asks the
// public OSRM (routes) and Photon (search, place names) servers itself, so directions keep
// working. Live reports and traffic still need the eloo server.
import type { Mode, Route, SearchResult, Step } from './api';

const OSRM = {
  car: 'https://router.project-osrm.org',
  bike: 'https://routing.openstreetmap.de/routed-bike',
  foot: 'https://routing.openstreetmap.de/routed-foot',
};
const PHOTON = 'https://photon.komoot.io';
const IRAQ_BBOX = [38.7, 29.0, 48.7, 37.4];
const ENGINE: Record<Mode, keyof typeof OSRM> = { car: 'car', motorcycle: 'car', taxi: 'car', bike: 'bike', walk: 'foot' };
const FACTOR: Record<Mode, number> = { car: 1, motorcycle: 0.85, taxi: 1, bike: 1, walk: 1 };

type LatLng = { lat: number; lng: number };

async function getJson(url: string, signal?: AbortSignal) {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('http_' + res.status);
  return res.json();
}

export async function directRoute(from: LatLng, to: LatLng, mode: Mode): Promise<Route[]> {
  const pts = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const url = `${OSRM[ENGINE[mode]]}/route/v1/driving/${pts}?alternatives=3&steps=true&geometries=geojson&overview=full`;
  const data = await getJson(url);
  if (data.code === 'NoRoute') return [];
  if (data.code !== 'Ok') throw new Error('routing_failed');
  const f = FACTOR[mode];
  const routes: Route[] = data.routes.map((r: any, i: number) => {
    const steps: Step[] = [];
    for (const leg of r.legs) {
      for (const s of leg.steps) {
        steps.push({
          type: s.maneuver.type,
          modifier: s.maneuver.modifier || null,
          exit: s.maneuver.exit || null,
          location: s.maneuver.location,
          name: s.name || null,
          ref: s.ref || null,
          distance: s.distance,
          duration: s.duration,
        });
      }
    }
    return {
      id: `d${i}`,
      distance: r.distance,
      mode,
      baseDuration: r.duration * f,
      duration: r.duration * f,
      trafficDelay: 0,
      trafficCoverage: 0,
      blocked: false,
      incidents: [],
      summary: r.legs.map((l: any) => l.summary).filter(Boolean).join(' · '),
      geometry: { type: 'LineString', coordinates: r.geometry.coordinates },
      steps,
    } as Route;
  });
  return routes.sort((a, b) => a.duration - b.duration);
}

function toResult(f: any): SearchResult {
  const p = f.properties || {};
  const address = [p.street && [p.street, p.housenumber].filter(Boolean).join(' '), p.district, p.city || p.county, p.state]
    .filter(Boolean)
    .filter((x: string, i: number, a: string[]) => a.indexOf(x) === i)
    .join('، ');
  return {
    id: `${p.osm_type || 'x'}${p.osm_id || ''}`,
    name: p.name || p.street || address,
    address,
    category: p.osm_value || p.osm_key || null,
    lat: f.geometry.coordinates[1],
    lng: f.geometry.coordinates[0],
  };
}

export async function directSearch(q: string, near: LatLng | null, signal?: AbortSignal): Promise<SearchResult[]> {
  const qs = new URLSearchParams({ q, limit: '8', bbox: IRAQ_BBOX.join(',') });
  if (near) {
    qs.set('lat', String(near.lat));
    qs.set('lon', String(near.lng));
  }
  const data = await getJson(`${PHOTON}/api/?${qs}`, signal);
  return (data.features || []).map(toResult);
}

/** Name for a dropped pin: nearest street / place from Photon reverse geocoding. */
export async function placeName(p: LatLng): Promise<{ name: string; address: string } | null> {
  try {
    const data = await getJson(`${PHOTON}/reverse?lat=${p.lat}&lon=${p.lng}&limit=1&radius=0.3`);
    const f = data.features?.[0];
    if (!f) return null;
    const r = toResult(f);
    return r.name ? { name: r.name, address: r.address } : null;
  } catch {
    return null;
  }
}

/** True when an API error means "eloo server unreachable" (offline host, timeout, 5xx). */
export function isServerDown(e: unknown) {
  const s = (e as { status?: number })?.status;
  return s === 0 || s === 404 || (typeof s === 'number' && s >= 500);
}
