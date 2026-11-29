// "Around me": nearby places from OpenStreetMap (Overpass API, free, no key).
// The phone asks Overpass directly, so this works even when the eloo server is asleep.
import type { IconName } from '../brand/icons';

export type PlaceCategory =
  | 'restaurants' | 'cafes' | 'shops' | 'malls' | 'fuel' | 'ev' | 'hospitals' | 'pharmacies'
  | 'atm' | 'parking' | 'hotels' | 'worship' | 'landmarks' | 'restricted' | 'tyres' | 'repair';

type CatDef = { icon: IconName; color: string; radius: number; query: string[] };

// Each line is an Overpass selector run as nwr<selector>(around:R,lat,lng).
export const CATEGORIES: Record<PlaceCategory, CatDef> = {
  restaurants: { icon: 'restaurant', color: '#FF8C7D', radius: 2000, query: ['[amenity~"^(restaurant|fast_food)$"]'] },
  cafes: { icon: 'cafe', color: '#FFC93C', radius: 2000, query: ['[amenity=cafe]'] },
  shops: { icon: 'shop', color: '#A6EDDE', radius: 1500, query: ['[shop~"^(supermarket|convenience|bakery|greengrocer|butcher|clothes|electronics|mobile_phone|hardware)$"]'] },
  malls: { icon: 'mall', color: '#C9BEFF', radius: 8000, query: ['[shop~"^(mall|department_store)$"]'] },
  fuel: { icon: 'fuel', color: '#FFC93C', radius: 5000, query: ['[amenity=fuel]'] },
  ev: { icon: 'ev_charge', color: '#B5F23D', radius: 15000, query: ['[amenity=charging_station]'] },
  hospitals: { icon: 'hospital', color: '#FF8C7D', radius: 6000, query: ['[amenity~"^(hospital|clinic)$"]'] },
  pharmacies: { icon: 'pharmacy', color: '#A6EDDE', radius: 3000, query: ['[amenity=pharmacy]'] },
  atm: { icon: 'atm', color: '#70CBFF', radius: 3000, query: ['[amenity~"^(atm|bank)$"]'] },
  parking: { icon: 'parking', color: '#70CBFF', radius: 2000, query: ['[amenity=parking]'] },
  hotels: { icon: 'hotel', color: '#C9BEFF', radius: 6000, query: ['[tourism~"^(hotel|guest_house)$"]'] },
  worship: { icon: 'mosque', color: '#A6EDDE', radius: 2000, query: ['[amenity=place_of_worship]'] },
  landmarks: { icon: 'landmark', color: '#C9BEFF', radius: 12000, query: ['[tourism~"^(attraction|museum|viewpoint)$"]', '[historic~"^(monument|memorial|castle|archaeological_site|ruins)$"]'] },
  // Areas you can't enter without permission (OpenStreetMap: military land, permit-only access).
  restricted: { icon: 'closure', color: '#FF8C7D', radius: 10000, query: ['[landuse=military]', '[military]', '[access=permit]'] },
  tyres: { icon: 'flat_tire', color: '#FFC93C', radius: 6000, query: ['[shop=tyres]', '[craft=tyre]'] },
  repair: { icon: 'repair', color: '#FFC93C', radius: 6000, query: ['[shop=car_repair]', '[amenity=car_repair]'] },
};

export const AROUND_ORDER: PlaceCategory[] = ['restaurants', 'cafes', 'shops', 'malls', 'fuel', 'ev', 'hospitals', 'pharmacies', 'atm', 'parking', 'hotels', 'worship', 'landmarks', 'restricted'];

export type NearbyPlace = {
  id: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  distance: number; // m from you
  phone: string | null;
  opening: string | null;
  detail: string | null; // brand, cuisine, fuel types…
};

export const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
function dist(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function nameFor(tags: Record<string, string>, lang: string) {
  const byLang = lang === 'ar' ? tags['name:ar'] : lang === 'ckb' ? tags['name:ckb'] || tags['name:ku'] : tags['name:en'];
  return byLang || tags.name || tags['name:en'] || tags['name:ar'] || tags.brand || tags.operator || null;
}

const cache = new Map<string, { at: number; list: NearbyPlace[] }>();

/** First promise to succeed wins; rejects only if all fail (like Promise.any, for every JS engine). */
export function firstOk<T>(ps: Promise<T>[]): Promise<T> {
  return new Promise((resolve, reject) => {
    let left = ps.length;
    if (!left) reject(new Error('none'));
    ps.forEach((p) => p.then(resolve, () => --left === 0 && reject(new Error('all_failed'))));
  });
}

/** Places of one category around a point, nearest first. Unnamed places are skipped (except restricted areas). */
export type ServerCall = <T>(path: string, opts?: { signal?: AbortSignal }) => Promise<T>;
let viaServer: ServerCall | null = null;
/** Lets place lookups also go through the eloo server (set once by the session). */
export function setPlacesServer(call: ServerCall) {
  viaServer = call;
}
/** The eloo server, once the session has set it (used by speed limits too). */
export const placesServer = () => viaServer;

export async function nearby(category: PlaceCategory, at: { lat: number; lng: number }, lang: string, signal?: AbortSignal): Promise<NearbyPlace[]> {
  const def = CATEGORIES[category];
  const key = `${category}:${at.lat.toFixed(3)},${at.lng.toFixed(3)}:${lang}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.list;

  // Ask the eloo server (cached, fast) and the public Overpass servers at the same time; first answer wins.
  const around = `(around:${def.radius},${at.lat.toFixed(4)},${at.lng.toFixed(4)})`;
  const q = `[out:json][timeout:20];(${def.query.map((s) => `nwr${s}${around};`).join('')});out center tags 120;`;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), 25000);
  let elements: any[];
  try {
    const tries: Promise<any[]>[] = ENDPOINTS.map(async (url) => {
      const res = await fetch(`${url}?data=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
      if (!res.ok) throw new Error('http_' + res.status);
      return (await res.json()).elements || [];
    });
    if (viaServer) {
      tries.push(
        viaServer<{ elements: any[] }>(`/nearby?category=${category}&lat=${at.lat.toFixed(4)}&lng=${at.lng.toFixed(4)}`, { signal: ctrl.signal }).then((r) => r.elements),
      );
    }
    elements = await firstOk(tries);
  } catch {
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    throw new Error('places_unavailable');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    ctrl.abort(); // stop the slower requests
  }
  const data = { elements };

  const seen = new Set<string>();
  const list: NearbyPlace[] = [];
  for (const el of data.elements || []) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (lat == null || lng == null) continue;
    const tags = el.tags || {};
    const name = nameFor(tags, lang) || (category === 'restricted' ? '' : null);
    if (name === null) continue;
    const dedupe = `${name}:${lat.toFixed(4)}:${lng.toFixed(4)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const detail = [tags.brand, tags.cuisine?.replace(/;/g, ', '), tags['fuel:octane_95'] === 'yes' ? '95' : null, tags.socket ? 'EV' : null]
      .filter(Boolean)
      .join(' · ');
    list.push({
      id: `${el.type}${el.id}`,
      name,
      category,
      lat,
      lng,
      distance: dist(at, { lat, lng }),
      phone: tags.phone || tags['contact:phone'] || null,
      opening: tags.opening_hours || null,
      detail: detail || null,
    });
  }
  list.sort((a, b) => a.distance - b.distance);
  const within = list.filter((p) => p.distance <= def.radius * 1.2);
  list.length = 0;
  list.push(...within);
  const out = list.slice(0, 40);
  cache.set(key, { at: Date.now(), list: out });
  return out;
}
