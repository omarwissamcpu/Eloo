// Nearby places (OpenStreetMap via Overpass) for "Around you" and Emergency help.
// Asks several public Overpass servers at once and keeps results for 15 minutes, so the app
// gets an answer quickly even when one server is slow. Only fixed categories are accepted.
import { HttpError, lat, lng, str, h } from './util.js';

export const PLACE_QUERIES = {
  restaurants: [2000, ['[amenity~"^(restaurant|fast_food)$"]']],
  cafes: [2000, ['[amenity=cafe]']],
  shops: [1500, ['[shop~"^(supermarket|convenience|bakery|greengrocer|butcher|clothes|electronics|mobile_phone|hardware)$"]']],
  malls: [8000, ['[shop~"^(mall|department_store)$"]']],
  fuel: [5000, ['[amenity=fuel]']],
  ev: [15000, ['[amenity=charging_station]']],
  hospitals: [6000, ['[amenity~"^(hospital|clinic)$"]']],
  pharmacies: [3000, ['[amenity=pharmacy]']],
  atm: [3000, ['[amenity~"^(atm|bank)$"]']],
  parking: [2000, ['[amenity=parking]']],
  hotels: [6000, ['[tourism~"^(hotel|guest_house)$"]']],
  worship: [2000, ['[amenity=place_of_worship]']],
  landmarks: [12000, ['[tourism~"^(attraction|museum|viewpoint)$"]', '[historic~"^(monument|memorial|castle|archaeological_site|ruins)$"]']],
  restricted: [10000, ['[landuse=military]', '[military]', '[access=permit]']],
  tyres: [6000, ['[shop=tyres]', '[craft=tyre]']],
  repair: [6000, ['[shop=car_repair]', '[amenity=car_repair]']],
};

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const cache = new Map();

export function overpassProvider(fetchImpl = fetch) {
  return async function query(category, la, ln) {
    const [radius, sels] = PLACE_QUERIES[category];
    // Round the point so nearby users share the cache (≈ 500 m).
    const key = `${category}:${la.toFixed(2)}:${ln.toFixed(2)}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit.elements;
    const around = `(around:${radius + 1000},${la.toFixed(3)},${ln.toFixed(3)})`;
    const q = `[out:json][timeout:20];(${sels.map((s) => `nwr${s}${around};`).join('')});out center tags 150;`;
    const elements = await overpass(q, fetchImpl, 'places_unavailable');
    cache.set(key, { at: Date.now(), elements });
    if (cache.size > 2000) cache.delete(cache.keys().next().value);
    return elements;
  };
}

/** Runs one Overpass query on all public servers at once and returns the first good answer. */
export async function overpass(q, fetchImpl = fetch, errorCode = 'osm_unavailable') {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    return await Promise.any(ENDPOINTS.map(async (u) => {
      const r = await fetchImpl(`${u}?data=${encodeURIComponent(q)}`, { signal: ctrl.signal, headers: { 'User-Agent': 'eloo-backend/1.0' } });
      if (!r.ok) throw new Error('http_' + r.status);
      const d = await r.json();
      return d.elements || [];
    }));
  } catch {
    throw new HttpError(502, errorCode);
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

export function placeRoutes(router, auth, { placesProvider }) {
  // GET /nearby?category=fuel&lat=..&lng=..  → raw OpenStreetMap elements (the app names and sorts them)
  router.get('/nearby', auth, h(async (req, res) => {
    const category = str(req.query.category, 'category', { max: 20 });
    if (!PLACE_QUERIES[category]) throw new HttpError(400, 'invalid_category');
    const elements = await placesProvider(category, lat(req.query.lat), lng(req.query.lng));
    res.json({ elements });
  }));
}
