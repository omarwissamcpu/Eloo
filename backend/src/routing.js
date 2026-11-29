// Routing and place search. The app never talks to the map engines directly, so
// providers can be swapped (OSRM → Valhalla, Photon → own index) without an app update.
import { HttpError, lat, lng, str, num, h } from './util.js';
import { distanceToLine, bbox } from './geo.js';
import { penaltyFor, blocksRoute } from './catalog.js';

// V1 travel modes. Car-like modes share the car routing graph; bike and walk have their own.
// factor adjusts ETAs (motorcycles move through Baghdad traffic faster than cars).
export const MODES = {
  car: { engine: 'car', road: true, factor: 1 },
  motorcycle: { engine: 'car', road: true, factor: 0.85 },
  taxi: { engine: 'car', road: true, factor: 1 },
  bike: { engine: 'bike', road: false, factor: 1 },
  walk: { engine: 'foot', road: false, factor: 1 },
};
// Iraq, slightly padded. Search results are biased here.
const IRAQ_BBOX = [38.7, 29.0, 48.7, 37.4];

// urls: { car, bike, foot } — one OSRM server (or path) per routing graph.
export function osrmProvider(urls, fetchImpl = fetch) {
  const bases = typeof urls === 'string' ? { car: urls, bike: urls, foot: urls } : urls;
  return async function route({ from, to, via = [], mode = 'car', alternatives = true }) {
    const engine = (MODES[mode] || MODES.car).engine;
    const pts = [from, ...via, to].map((p) => `${p.lng},${p.lat}`).join(';');
    const qs = new URLSearchParams({
      alternatives: alternatives && via.length === 0 ? '3' : 'false',
      steps: 'true',
      geometries: 'geojson',
      overview: 'full',
      annotations: 'duration,speed',
    });
    // osrm-routed serves one graph per server, so the profile segment is always "driving".
    const url = `${bases[engine]}/route/v1/driving/${pts}?${qs}`;
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'eloo-backend/1.0' } });
    if (!res.ok) throw new HttpError(502, 'routing_unavailable');
    const data = await res.json();
    if (data.code === 'NoRoute') return [];
    if (data.code !== 'Ok') throw new HttpError(502, 'routing_failed');
    return data.routes;
  };
}

export function photonProvider(baseUrl, fetchImpl = fetch) {
  return async function search({ q, near, limit = 8 }) {
    const qs = new URLSearchParams({ q, limit: String(limit), bbox: IRAQ_BBOX.join(',') });
    if (near) { qs.set('lat', String(near.lat)); qs.set('lon', String(near.lng)); }
    const res = await fetchImpl(`${baseUrl}/api/?${qs}`, { headers: { 'User-Agent': 'eloo-backend/1.0' } });
    if (!res.ok) throw new HttpError(502, 'search_unavailable');
    const data = await res.json();
    return (data.features || []).map((f) => {
      const p = f.properties || {};
      const address = [p.street && [p.street, p.housenumber].filter(Boolean).join(' '), p.district, p.city || p.county, p.state]
        .filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join('، ');
      return {
        id: `${p.osm_type || 'x'}${p.osm_id || ''}`,
        name: p.name || p.street || address,
        address,
        category: p.osm_value || p.osm_key || null,
        lat: f.geometry.coordinates[1],
        lng: f.geometry.coordinates[0],
      };
    });
  };
}

function simplifySteps(route) {
  const steps = [];
  for (const leg of route.legs) {
    for (const s of leg.steps) {
      steps.push({
        type: s.maneuver.type,          // turn, depart, arrive, roundabout, fork, merge, ...
        modifier: s.maneuver.modifier || null, // left, right, slight left, uturn, ...
        exit: s.maneuver.exit || null,  // roundabout exit number
        location: s.maneuver.location,  // [lng, lat]
        name: s.name || null,
        ref: s.ref || null,
        distance: s.distance,
        duration: s.duration,
      });
    }
  }
  return steps;
}

export function routingRoutes(router, auth, deps) {
  const { routeProvider, searchProvider, incidents } = deps;

  // body: { from: {lat,lng}, to: {lat,lng}, via?: [{lat,lng}], mode?: car|motorcycle|taxi|bike|walk }
  router.post('/route', auth, h(async (req, res) => {
    const b = req.body || {};
    const pt = (p, name) => {
      if (!p) throw new HttpError(400, 'missing_' + name);
      return { lat: lat(p.lat), lng: lng(p.lng) };
    };
    const from = pt(b.from, 'from');
    const to = pt(b.to, 'to');
    const via = Array.isArray(b.via) ? b.via.slice(0, 8).map((p) => pt(p, 'via')) : [];
    const mode = MODES[b.mode] ? b.mode : 'car';
    const m = MODES[mode];

    const raw = await routeProvider({ from, to, via, mode });
    if (!raw.length) return res.json({ routes: [] });

    const routes = await Promise.all(raw.map(async (r, i) => {
      const coords = r.geometry.coordinates;
      let duration = r.duration, coverage = 0, traffic = [], expected = [];
      if (m.road) {
        const durs = [], speeds = [];
        for (const leg of r.legs) {
          durs.push(...(leg.annotation?.duration || []));
          speeds.push(...(leg.annotation?.speed || []));
        }
        if (durs.length) ({ duration, coverage, traffic } = await deps.traffic.adjustDuration(coords, durs, speeds));
        expected = speeds.map((v) => Math.round(v * 3.6));
      }

      // Incidents that sit on this route.
      const [minX, minY, maxX, maxY] = bbox(coords, 0.003);
      const onRoute = (await incidents.listInBox(minX, minY, maxX, maxY, 1000))
        .filter((inc) => distanceToLine([inc.lng, inc.lat], coords) < 30);
      let penalty = 0, blocked = false;
      for (const inc of onRoute) {
        if (m.road) penalty += penaltyFor(inc.type, inc.subtype);
        if (blocksRoute(inc.type, inc.subtype)) blocked = true;
      }
      duration *= m.factor;

      return {
        id: `r${i}`,
        distance: r.distance,
        mode,
        baseDuration: r.duration * m.factor,
        duration: duration + penalty,
        trafficDelay: Math.max(0, duration + penalty - r.duration * m.factor),
        trafficCoverage: Math.round(coverage * 100) / 100,
        traffic, // [[fromIndex, toIndex, 1 slow | 2 heavy]] along geometry
        expected, // normal km/h per segment, so the app can refresh the colours while driving
        blocked,
        incidents: onRoute.map((x) => x.id),
        summary: r.legs.map((l) => l.summary).filter(Boolean).join(' · '),
        geometry: { type: 'LineString', coordinates: coords },
        steps: simplifySteps(r),
      };
    }));

    // Fastest open route first; blocked routes go last but stay visible.
    routes.sort((a, b) => (a.blocked - b.blocked) || (a.duration - b.duration));
    res.json({ routes });
  }));

  router.get('/search', auth, h(async (req, res) => {
    const q = str(req.query.q, 'q', { max: 120 });
    if (q.length < 2) return res.json({ results: [] });
    const near = req.query.lat != null && req.query.lng != null
      ? { lat: num(req.query.lat, 'lat', { min: -90, max: 90 }), lng: num(req.query.lng, 'lng', { min: -180, max: 180 }) }
      : null;
    res.json({ results: await searchProvider({ q, near }) });
  }));
}
