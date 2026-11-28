// Trip history: the app records a trip while navigating and saves it here when it ends.
// Only the trip's owner can read or delete it. Deleting the account deletes all trips.
import { MODES } from './routing.js';
import { HttpError, newId, now, num, str, h } from './util.js';

const MAX_PATH = 1000; // points kept per trip (the app thins the line before sending)
const MAX_STOPS = 50;

const point = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

function place(p, name) {
  if (!p || typeof p !== 'object') throw new HttpError(400, 'missing_' + name);
  return {
    label: str(p.label, name + '_label', { max: 120, optional: true }),
    lat: num(p.lat, name + '_lat', { min: -90, max: 90 }),
    lng: num(p.lng, name + '_lng', { min: -180, max: 180 }),
  };
}

function toPublic(row, withPath) {
  const out = {
    id: row.id,
    mode: row.mode,
    from: { label: row.from_label, lat: row.from_lat, lng: row.from_lng },
    to: { label: row.to_label, lat: row.to_lat, lng: row.to_lng },
    startedAt: row.started_at,
    endedAt: row.ended_at,
    distance: row.distance_m,
    duration: row.duration_s,
    avgKmh: row.avg_kmh,
    maxKmh: row.max_kmh,
    trafficDelay: row.traffic_delay_s,
    reports: row.reports,
    points: row.points,
    arrived: Boolean(row.arrived),
    stopCount: JSON.parse(row.stops || '[]').length,
  };
  if (withPath) {
    out.path = JSON.parse(row.path || '[]');
    out.stops = JSON.parse(row.stops || '[]');
  }
  return out;
}

export function tripRoutes(router, db, auth) {
  // body: { mode, from:{label,lat,lng}, to:{label,lat,lng}, startedAt, endedAt, distance (m), maxKmh,
  //         trafficDelay (s), reports, arrived, path: [[lng,lat],...], stops: [{lat,lng,startedAt,duration}] }
  router.post('/trips', auth, h(async (req, res) => {
    const b = req.body || {};
    const mode = MODES[b.mode] ? b.mode : 'car';
    const from = place(b.from, 'from');
    const to = place(b.to, 'to');
    const startedAt = num(b.startedAt, 'startedAt', { min: 0 });
    const endedAt = num(b.endedAt, 'endedAt', { min: startedAt });
    if (endedAt > now() + 60000 || endedAt - startedAt > 24 * 3600 * 1000) throw new HttpError(400, 'invalid_times');
    const distance = num(b.distance, 'distance', { min: 0, max: 2_000_000 });
    const durationS = Math.round((endedAt - startedAt) / 1000);
    const maxKmh = num(b.maxKmh ?? 0, 'maxKmh', { min: 0, max: 300 });
    const trafficDelay = num(b.trafficDelay ?? 0, 'trafficDelay', { min: 0, max: 86400 });
    const reports = Math.round(num(b.reports ?? 0, 'reports', { min: 0, max: 1000 }));
    const path = (Array.isArray(b.path) ? b.path : []).filter(point).slice(0, MAX_PATH)
      .map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
    const stops = (Array.isArray(b.stops) ? b.stops : []).slice(0, MAX_STOPS)
      .filter((s) => s && point([s.lng, s.lat]) && Number.isFinite(s.startedAt) && Number.isFinite(s.duration))
      .map((s) => ({ lat: s.lat, lng: s.lng, startedAt: s.startedAt, duration: Math.round(s.duration) }));
    const avgKmh = durationS > 0 ? Math.round((distance / 1000) / (durationS / 3600)) : 0;
    // Points for finished trips of at least 1 km, so short test trips don't farm points.
    const points = distance >= 1000 ? 3 : 0;

    const id = newId('t');
    await db.run(`INSERT INTO trips (id, user_id, mode, from_label, from_lat, from_lng, to_label, to_lat, to_lng,
      started_at, ended_at, distance_m, duration_s, avg_kmh, max_kmh, traffic_delay_s, reports, points, arrived, path, stops, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, req.user.id, mode, from.label, from.lat, from.lng, to.label, to.lat, to.lng,
      startedAt, endedAt, Math.round(distance), durationS, avgKmh, Math.round(maxKmh), Math.round(trafficDelay), reports, points,
      b.arrived ? 1 : 0, JSON.stringify(path), JSON.stringify(stops), now());
    if (points) await db.run('UPDATE users SET points = points + ? WHERE id = ?', points, req.user.id);
    res.status(201).json({ trip: toPublic(await db.get('SELECT * FROM trips WHERE id = ?', id), true) });
  }));

  // Newest first, without the route line (list view). ?before=<startedAt> pages back.
  router.get('/trips', auth, h(async (req, res) => {
    const before = req.query.before ? num(req.query.before, 'before', { min: 0 }) : Number.MAX_SAFE_INTEGER;
    const rows = await db.all('SELECT * FROM trips WHERE user_id = ? AND started_at < ? ORDER BY started_at DESC LIMIT 30', req.user.id, before);
    res.json({ trips: rows.map((r) => toPublic(r, false)) });
  }));

  router.get('/trips/:id', auth, h(async (req, res) => {
    const row = await db.get('SELECT * FROM trips WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
    if (!row) throw new HttpError(404, 'not_found');
    res.json({ trip: toPublic(row, true) });
  }));

  router.delete('/trips/:id', auth, h(async (req, res) => {
    const r = await db.run('DELETE FROM trips WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
    res.json({ deleted: r.changes > 0 });
  }));
}
