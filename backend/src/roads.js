// Road knowledge from OpenStreetMap and from eloo drivers:
//  - speed limits: roads with a posted limit (maxspeed) in a ~3 km tile, cached for a day;
//  - bumps: phones notice sharp jolts while driving; when several different drivers feel one
//    in the same spot, eloo marks a pothole there for everyone.
import { overpass } from './places.js';
import { HttpError, lat, lng, newId, now, h, rateLimiter } from './util.js';
import { haversine } from './geo.js';

export const TILE = 0.03; // degrees (~3 km)
const LIMIT_TTL = 24 * 60 * 60 * 1000;
const limitCache = new Map();

/** "60" → 60, "50 mph" → 80, "IQ:urban" etc. → null (we only show limits that are posted as numbers). */
export function parseMaxspeed(v) {
  if (!v) return null;
  const m = String(v).trim().match(/^(\d{1,3})(\s*mph)?$/i);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? 1.609 : 1);
  return n >= 5 && n <= 160 ? Math.round(n) : null;
}

export function speedLimitProvider(fetchImpl = fetch) {
  return async function tile(tx, ty) {
    const key = `${tx}:${ty}`;
    const hit = limitCache.get(key);
    if (hit && Date.now() - hit.at < LIMIT_TTL) return hit.roads;
    const s = (ty * TILE).toFixed(3), w = (tx * TILE).toFixed(3), n = ((ty + 1) * TILE).toFixed(3), e = ((tx + 1) * TILE).toFixed(3);
    const q = `[out:json][timeout:20];way[highway][maxspeed](${s},${w},${n},${e});out tags geom;`;
    const els = await overpass(q, fetchImpl, 'speed_limits_unavailable');
    const roads = [];
    for (const el of els) {
      const kmh = parseMaxspeed(el.tags?.maxspeed);
      if (!kmh || !Array.isArray(el.geometry)) continue;
      roads.push({ s: kmh, o: el.tags.oneway === 'yes' ? 1 : 0, g: el.geometry.map((p) => [Math.round(p.lon * 1e5) / 1e5, Math.round(p.lat * 1e5) / 1e5]) });
    }
    limitCache.set(key, { at: Date.now(), roads });
    if (limitCache.size > 500) limitCache.delete(limitCache.keys().next().value);
    return roads;
  };
}

// Bumps: how many different drivers, how close and how recent before it becomes a pothole report.
export const BUMP = { drivers: 3, radiusM: 25, windowMs: 14 * 24 * 60 * 60 * 1000, minKmh: 15 };
const SYSTEM_USER = 'eloo-bumps';

export function roadRoutes(router, db, io, auth, { incidents, speedLimits }) {
  // GET /speedlimits?tx=..&ty=..  (tile index = floor(lng / 0.03), floor(lat / 0.03))
  router.get('/speedlimits', auth, h(async (req, res) => {
    const tx = Number(req.query.tx), ty = Number(req.query.ty);
    if (!Number.isInteger(tx) || !Number.isInteger(ty) || Math.abs(tx * TILE) > 180 || Math.abs(ty * TILE) > 90) throw new HttpError(400, 'invalid_tile');
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ tile: [tx, ty], size: TILE, roads: await speedLimits(tx, ty) });
  }));

  const bumpLimiter = rateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });

  // body: { bumps: [{ lat, lng, strength (g), speed (m/s), heading, ts }] }
  router.post('/bumps', auth, h(async (req, res) => {
    const list = req.body?.bumps;
    if (!Array.isArray(list) || !list.length || list.length > 30) throw new HttpError(400, 'invalid_bumps');
    if (!bumpLimiter(req.user.id)) throw new HttpError(429, 'too_many_requests');
    const t = now();
    let accepted = 0;
    const created = [];
    for (const b of list) {
      const ok = b && Number.isFinite(b.lat) && Number.isFinite(b.lng) && Number.isFinite(b.speed) && b.speed * 3.6 >= BUMP.minKmh &&
        Number.isFinite(b.ts) && t - b.ts < 30 * 60 * 1000 && b.ts <= t + 60000;
      if (!ok) continue;
      const la = lat(b.lat), ln = lng(b.lng);
      await db.run('INSERT INTO bumps (id, user_id, lat, lng, strength, heading, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        newId('b'), req.user.id, la, ln, Number(b.strength) || 0, Number.isFinite(b.heading) ? b.heading : null, b.ts);
      accepted++;

      const d = 0.0004; // ~40 m box, then exact distance
      const near = (await db.all('SELECT user_id, lat, lng FROM bumps WHERE created_at > ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?',
        t - BUMP.windowMs, la - d, la + d, ln - d, ln + d)).filter((r) => haversine(r.lat, r.lng, la, ln) <= BUMP.radiusM);
      const drivers = new Set(near.map((r) => r.user_id));
      if (drivers.size < BUMP.drivers) continue;
      const existing = (await incidents.listInBox(ln - d, la - d, ln + d, la + d, 50))
        .some((r) => r.type === 'hazard' && haversine(r.lat, r.lng, la, ln) <= 40);
      if (existing) continue;
      const cLat = near.reduce((a, r) => a + r.lat, 0) / near.length;
      const cLng = near.reduce((a, r) => a + r.lng, 0) / near.length;
      const id = newId('inc');
      await db.run(`INSERT INTO incidents (id, user_id, type, subtype, lat, lng, heading, created_at, expires_at)
        VALUES (?, ?, 'hazard', 'pothole', ?, ?, NULL, ?, ?)`, id, SYSTEM_USER, cLat, cLng, t, t + 7 * 24 * 60 * 60 * 1000);
      const inc = await incidents.toPublic(await incidents.getOne(id));
      io?.emit('incident:new', inc);
      created.push(inc);
    }
    res.json({ accepted, created });
  }));
}
