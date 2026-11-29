import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { overpassProvider } from '../src/places.js';
import { parseMaxspeed, speedLimitProvider } from '../src/roads.js';
import { openDb } from '../src/db.js';
import { normalizePhone } from '../src/auth.js';
import { geohash } from '../src/geo.js';

// A straight east-bound road in Baghdad (Karrada area), ~1.1 km, 10 segments.
const ROAD = Array.from({ length: 11 }, (_, i) => [44.40 + i * 0.001, 33.30]);
const seenModes = [];
const fakeOsrm = async ({ mode }) => { seenModes.push(mode); return [
  {
    distance: 930, duration: 100,
    geometry: { type: 'LineString', coordinates: ROAD },
    legs: [{
      summary: 'Karrada St',
      annotation: { duration: Array(10).fill(10), speed: Array(10).fill(9.3) }, // ~33 km/h normal
      steps: [
        { maneuver: { type: 'depart', location: ROAD[0] }, name: 'Karrada St', distance: 930, duration: 100 },
        { maneuver: { type: 'arrive', location: ROAD[10] }, name: '', distance: 0, duration: 0 },
      ],
    }],
    mode,
  },
  {
    distance: 1500, duration: 140,
    geometry: { type: 'LineString', coordinates: [[44.40, 33.30], [44.405, 33.305], [44.41, 33.30]] },
    legs: [{ summary: 'Side road', annotation: { duration: [70, 70], speed: [5.4, 5.4] }, steps: [] }],
  },
]; };
const fakeSearch = async ({ q }) => [{ id: 'n1', name: q, address: 'Baghdad', lat: 33.3, lng: 44.4 }];

let ctx, base;
before(async () => {
  const cfg = loadConfig({ databaseUrl: ':memory:', exposeDevCodes: true, smsProvider: 'console' });
  ctx = await createApp(cfg, { db: await openDb(':memory:'), routeProvider: fakeOsrm, searchProvider: fakeSearch, placesProvider: async (cat) => [{ type: 'node', id: 1, lat: 33.31, lon: 44.37, tags: { name: cat + ' place' } }],
    speedLimits: async () => [{ s: 60, o: 0, g: [[44.40, 33.30], [44.41, 33.30]] }] });
  await new Promise((r) => ctx.server.listen(0, r));
  base = `http://127.0.0.1:${ctx.server.address().port}/v1`;
});
after(() => ctx.close());

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
const guest = async () => (await call('POST', '/auth/guest', { lang: 'ar' })).body.token;

test('phone numbers normalise to +964', () => {
  assert.equal(normalizePhone('0770 123 4567'), '+9647701234567');
  assert.equal(normalizePhone('+964 770 123 4567'), '+9647701234567');
  assert.equal(normalizePhone('009647701234567'), '+9647701234567');
  assert.equal(normalizePhone('12345'), null);
});

test('geohash matches the reference implementation', () => {
  assert.equal(geohash(57.64911, 10.40744, 11), 'u4pruydqqvj');
});

test('guest sign-in, profile, unauthorised access', async () => {
  const r = await call('POST', '/auth/guest', { lang: 'ckb' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.isGuest, true);
  assert.equal(r.body.user.lang, 'ckb');
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal((await call('GET', '/me', null, 'bad.token.here')).status, 401);
  const p = await call('PATCH', '/me', { name: 'Omar', avatar: 'm2' }, r.body.token);
  assert.equal(p.body.user.name, 'Omar');
  assert.equal((await call('PATCH', '/me', { avatar: 'zz' }, r.body.token)).status, 400);
});

test('phone sign-up upgrades the guest account and keeps its places', async () => {
  const token = await guest();
  await call('POST', '/places', { kind: 'home', label: 'Home', lat: 33.31, lng: 44.36 }, token);
  const req = await call('POST', '/auth/otp/request', { phone: '07701112233' });
  assert.equal(req.status, 200);
  assert.equal(req.body.phone, '+9647701112233');
  assert.equal((await call('POST', '/auth/otp/verify', { phone: '07701112233', code: '000000' === req.body.devCode ? '111111' : '000000' }, token)).status, 400);
  const ok = await call('POST', '/auth/otp/verify', { phone: '07701112233', code: req.body.devCode }, token);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.isGuest, false);
  const places = await call('GET', '/places', null, ok.body.token);
  assert.equal(places.body.places.length, 1);
  // Code is single-use.
  assert.equal((await call('POST', '/auth/otp/verify', { phone: '07701112233', code: req.body.devCode })).status, 400);
  // Immediate resend is throttled.
  await call('POST', '/auth/otp/request', { phone: '07709998877' });
  assert.equal((await call('POST', '/auth/otp/request', { phone: '07709998877' })).status, 429);
});

test('saved places: one home, many favorites, owner-only delete', async () => {
  const a = await guest(), b = await guest();
  await call('POST', '/places', { kind: 'home', lat: 33.3, lng: 44.3 }, a);
  await call('POST', '/places', { kind: 'home', lat: 33.4, lng: 44.4 }, a);
  const fav = await call('POST', '/places', { kind: 'favorite', label: 'Mutanabbi St', lat: 33.34, lng: 44.39 }, a);
  const list = (await call('GET', '/places', null, a)).body.places;
  assert.equal(list.filter((p) => p.kind === 'home').length, 1);
  assert.equal(list.find((p) => p.kind === 'home').lat, 33.4);
  assert.equal((await call('DELETE', `/places/${fav.body.place.id}`, null, b)).body.deleted, false);
  assert.equal((await call('DELETE', `/places/${fav.body.place.id}`, null, a)).body.deleted, true);
});

test('incidents: report, merge duplicates, preset comments only, vote away, live events', async () => {
  const reporter = await guest(), other = await guest(), third = await guest(), fourth = await guest();
  const socket = ioClient(base.replace('/v1', ''), { auth: { token: reporter }, transports: ['websocket'] });
  const events = [];
  socket.onAny((name, payload) => events.push([name, payload]));
  await new Promise((r) => socket.on('connect', r));

  assert.equal((await call('POST', '/incidents', { type: 'police', lat: 33.3, lng: 44.4 }, reporter)).status, 400);
  assert.equal((await call('POST', '/incidents', { type: 'jam', subtype: 'nope', lat: 33.3, lng: 44.4 }, reporter)).status, 400);

  const created = await call('POST', '/incidents', { type: 'accident', subtype: 'major', lat: 33.30, lng: 44.403 }, reporter);
  assert.equal(created.status, 201);
  const id = created.body.incident.id;

  const dup = await call('POST', '/incidents', { type: 'accident', lat: 33.3002, lng: 44.4031 }, other);
  assert.equal(dup.body.merged, true);
  assert.equal(dup.body.incident.id, id);

  assert.equal((await call('POST', `/incidents/${id}/comments`, { key: 'you are idiots' }, other)).status, 400);
  const c = await call('POST', `/incidents/${id}/comments`, { key: 'lane_blocked' }, other);
  assert.equal(c.status, 201);
  assert.deepEqual(c.body.incident.comments.map((x) => x.key), ['lane_blocked']);

  const listed = await call('GET', '/incidents?bbox=44.3,33.2,44.5,33.4', null, other);
  assert.equal(listed.body.incidents.length, 1);
  assert.equal((await call('GET', '/incidents?bbox=40,30,48,37', null, other)).status, 400);

  assert.equal((await call('POST', `/incidents/${id}/vote`, { still: false }, reporter)).status, 400); // own report
  // other confirmed via merge; three "not there" votes beat it by 2 → need net -3
  await call('POST', `/incidents/${id}/vote`, { still: false }, other);
  await call('POST', `/incidents/${id}/vote`, { still: false }, third);
  const last = await call('POST', `/incidents/${id}/vote`, { still: false }, fourth);
  assert.equal(last.body.removed, true);
  assert.equal((await call('GET', '/incidents?bbox=44.3,33.2,44.5,33.4', null, other)).body.incidents.length, 0);

  await new Promise((r) => setTimeout(r, 100));
  const names = events.map((e) => e[0]);
  assert.ok(names.includes('incident:new'));
  assert.ok(names.includes('incident:update'));
  assert.ok(names.includes('incident:removed'));
  socket.close();
});

test('roadside help: own request only, never merged with others, helpers earn points, owner closes it', async () => {
  const stuck = await guest(), alsoStuck = await guest(), helper = await guest();
  const me = async (t) => (await call('GET', '/me', null, t)).body.user.points;
  const before = await me(stuck);
  const req1 = await call('POST', '/incidents', { type: 'help', subtype: 'flat_tire', lat: 33.31, lng: 44.41 }, stuck);
  assert.equal(req1.status, 201);
  assert.equal(await me(stuck), before); // asking for help earns nothing
  const req2 = await call('POST', '/incidents', { type: 'help', subtype: 'fuel', lat: 33.3101, lng: 44.4101 }, alsoStuck);
  assert.equal(req2.body.merged, false); // a different driver nearby gets their own request
  const again = await call('POST', '/incidents', { type: 'help', subtype: 'flat_tire', lat: 33.3102, lng: 44.4102 }, stuck);
  assert.equal(again.body.incident.id, req1.body.incident.id); // same driver: reuses the open request

  const helperBefore = await me(helper);
  assert.equal((await call('POST', `/incidents/${req1.body.incident.id}/comments`, { key: 'on_my_way' }, helper)).status, 201);
  assert.equal(await me(helper), helperBefore + 10);
  assert.equal((await call('POST', `/incidents/${req1.body.incident.id}/comments`, { key: 'lane_blocked' }, helper)).status, 400);

  assert.equal((await call('DELETE', `/incidents/${req1.body.incident.id}`, null, helper)).status, 403);
  assert.equal((await call('DELETE', `/incidents/${req1.body.incident.id}`, null, stuck)).body.removed, true);
  const left = (await call('GET', '/incidents?bbox=44.40,33.30,44.42,33.32', null, helper)).body.incidents;
  assert.deepEqual(left.map((x) => x.id), [req2.body.incident.id]);
});

test('places: fixed categories only, answered by the fastest Overpass server, cached', async () => {
  const tk = await guest();
  const ok = await call('GET', '/nearby?category=fuel&lat=33.3&lng=44.4', null, tk);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.elements[0].tags.name, 'fuel place');
  assert.equal((await call('GET', '/nearby?category=nwr[amenity]&lat=33.3&lng=44.4', null, tk)).status, 400);
  assert.equal((await call('GET', '/nearby?category=fuel&lat=999&lng=44.4', null, tk)).status, 400);

  // Real provider with fake servers: one slow, one failing, one fast → fast answer wins, second call is cached.
  let calls = 0;
  const fakeFetch = async (url) => {
    calls++;
    if (url.includes('kumi')) return { ok: false, status: 504 };
    if (url.includes('overpass-api.de')) await new Promise((r) => setTimeout(r, 300));
    return { ok: true, json: async () => ({ elements: [{ type: 'node', id: url.length, lat: 1, lon: 2, tags: {} }] }) };
  };
  const q = overpassProvider(fakeFetch);
  const first = await q('ev', 33.3, 44.4);
  assert.equal(first.length, 1);
  const before = calls;
  await q('ev', 33.301, 44.401);
  assert.equal(calls, before); // same area: served from cache
});

test('socket rejects connections without a valid token', async () => {
  const s = ioClient(base.replace('/v1', ''), { auth: { token: 'nope' }, transports: ['websocket'], reconnection: false });
  const err = await new Promise((r) => s.on('connect_error', r));
  assert.equal(err.message, 'unauthorized');
  s.close();
});

test('route: traffic probes slow a road down and incidents re-rank routes', async () => {
  const t = await guest();
  const free = await call('POST', '/route', { from: { lat: 33.30, lng: 44.40 }, to: { lat: 33.30, lng: 44.41 } }, t);
  assert.equal(free.status, 200);
  assert.equal(free.body.routes[0].id, 'r0');
  assert.equal(Math.round(free.body.routes[0].duration), 100);
  assert.ok(free.body.routes[0].steps.length === 2);

  // Drivers crawling east at ~2 m/s (7 km/h) along the main road.
  const nowMs = Date.now();
  const points = [];
  for (let k = 0; k < 4; k++) for (let i = 0; i < 10; i++) {
    points.push({ lat: 33.30, lng: 44.4005 + i * 0.001, speed: 2, heading: 90, accuracy: 8, ts: nowMs - k * 1000 });
  }
  const pr = await call('POST', '/traffic/probes', { points }, t);
  assert.equal(pr.body.accepted, 40);
  // Bad samples are dropped.
  assert.equal((await call('POST', '/traffic/probes', { points: [{ lat: 33.3, lng: 44.4, speed: 999, heading: 90, ts: nowMs }] }, t)).body.accepted, 0);

  const slow = await call('POST', '/route', { from: { lat: 33.30, lng: 44.40 }, to: { lat: 33.30, lng: 44.41 } }, t);
  const main = slow.body.routes.find((r) => r.summary === 'Karrada St');
  assert.ok(main.duration > 300, `expected jam, got ${main.duration}`);
  assert.ok(main.trafficCoverage > 0.9);
  assert.equal(slow.body.routes[0].summary, 'Side road'); // the side road is now faster
  // The whole main road is coloured as heavy traffic, and the app can refresh the colours while driving.
  assert.deepEqual(main.traffic, [[0, 10, 2]]);
  assert.equal(main.expected.length, 10);
  const lv = await call('POST', '/traffic/levels', { coords: ROAD.slice(4), expected: main.expected.slice(4) }, t);
  assert.deepEqual(lv.body.traffic, [[0, 6, 2]]);
  assert.equal((await call('POST', '/traffic/levels', { coords: [[1, 2]] }, t)).status, 400);

  // A full road closure on the side road pushes it last.
  await call('POST', '/incidents', { type: 'closed', subtype: 'road', lat: 33.305, lng: 44.405 }, t);
  const closed = await call('POST', '/route', { from: { lat: 33.30, lng: 44.40 }, to: { lat: 33.30, lng: 44.41 } }, t);
  assert.equal(closed.body.routes[0].summary, 'Karrada St');
  assert.equal(closed.body.routes[1].blocked, true);
});

test('search and validation', async () => {
  const t = await guest();
  const r = await call('GET', '/search?q=' + encodeURIComponent('المتنبي') + '&lat=33.3&lng=44.4', null, t);
  assert.equal(r.body.results[0].name, 'المتنبي');
  assert.equal((await call('POST', '/route', { from: { lat: 200, lng: 1 }, to: { lat: 1, lng: 1 } }, t)).status, 400);
  assert.equal((await call('GET', '/nothing')).status, 404);
});

test('privacy policy page is served for the app stores', async () => {
  const res = await fetch(base.replace('/v1', '/privacy'));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('سياسة الخصوصية') && html.includes('Privacy Policy'));
});

test('production server creates and keeps its own signing secret', async () => {
  const db = await openDb(':memory:');
  const a = await createApp(loadConfig({ jwtSecret: null, otpPepper: null }), { db, routeProvider: fakeOsrm, searchProvider: fakeSearch });
  const b = await createApp(loadConfig({ jwtSecret: null, otpPepper: null }), { db, routeProvider: fakeOsrm, searchProvider: fakeSearch });
  const row = await db.get("SELECT value FROM settings WHERE key = 'jwt_secret'");
  assert.equal(row.value.length, 64);
  await a.close();
  await b.close();
});

test('travel modes: motorcycle is faster, bike/walk ignore car traffic, unknown mode falls back to car', async () => {
  const t = await guest();
  const body = (mode) => ({ from: { lat: 33.30, lng: 44.40 }, to: { lat: 33.30, lng: 44.41 }, mode });
  const car = (await call('POST', '/route', body('car'), t)).body.routes.find((r) => r.summary === 'Side road');
  const moto = (await call('POST', '/route', body('motorcycle'), t)).body.routes.find((r) => r.summary === 'Side road');
  assert.equal(moto.mode, 'motorcycle');
  assert.ok(moto.duration < car.duration);
  const walk = (await call('POST', '/route', body('walk'), t)).body.routes.find((r) => r.summary === 'Karrada St');
  assert.equal(Math.round(walk.duration), 100); // the car jam from the probes test does not slow walkers
  assert.equal((await call('POST', '/route', body('rocket'), t)).body.routes[0].mode, 'car');
  assert.ok(seenModes.includes('walk') && seenModes.includes('motorcycle'));
});

test('trips: save, list, detail, owner only, delete, removed with the account', async () => {
  const a = await guest(), b = await guest();
  const start = Date.now() - 24 * 60000;
  const trip = {
    mode: 'taxi', from: { label: 'Home', lat: 33.31, lng: 44.36 }, to: { label: 'Al-Mutanabbi St', lat: 33.34, lng: 44.39 },
    startedAt: start, endedAt: start + 24 * 60000, distance: 6400, maxKmh: 58, trafficDelay: 180, reports: 1, arrived: true,
    path: [[44.36, 33.31], [44.37, 33.32], [44.39, 33.34], ['bad', 1]],
    stops: [{ lat: 33.32, lng: 44.37, startedAt: start + 600000, duration: 480 }],
  };
  const saved = await call('POST', '/trips', trip, a);
  assert.equal(saved.status, 201);
  const tr = saved.body.trip;
  assert.equal(tr.mode, 'taxi');
  assert.equal(tr.duration, 1440);
  assert.equal(tr.avgKmh, 16);
  assert.equal(tr.path.length, 3);
  assert.equal(tr.stops[0].duration, 480);
  assert.equal(tr.points, 3);
  assert.equal((await call('GET', '/me', null, a)).body.user.points, 3);

  assert.equal((await call('POST', '/trips', { ...trip, endedAt: start - 1 }, a)).status, 400);
  const list = (await call('GET', '/trips', null, a)).body.trips;
  assert.equal(list.length, 1);
  assert.equal(list[0].path, undefined);
  assert.equal(list[0].stopCount, 1);
  assert.equal((await call('GET', '/trips', null, b)).body.trips.length, 0);
  assert.equal((await call('GET', `/trips/${tr.id}`, null, b)).status, 404);
  assert.equal((await call('GET', `/trips/${tr.id}`, null, a)).body.trip.to.label, 'Al-Mutanabbi St');
  assert.equal((await call('DELETE', `/trips/${tr.id}`, null, b)).body.deleted, false);

  await call('POST', '/trips', trip, a);
  await call('DELETE', '/me', null, a);
  assert.equal((await call('GET', '/trips', null, a)).body.trips.length, 0);
});

test('speed limits: posted numbers only, served per tile', async () => {
  assert.equal(parseMaxspeed('60'), 60);
  assert.equal(parseMaxspeed('50 mph'), 80);
  assert.equal(parseMaxspeed('IQ:urban'), null);
  assert.equal(parseMaxspeed('none'), null);
  const tk = await guest();
  const r = await call('GET', '/speedlimits?tx=1480&ty=1110', null, tk);
  assert.equal(r.status, 200);
  assert.equal(r.body.roads[0].s, 60);
  assert.equal((await call('GET', '/speedlimits?tx=a&ty=1', null, tk)).status, 400);
  // Real provider: turns Overpass ways into compact roads and keeps them.
  let calls = 0;
  const fake = async () => { calls++; return { ok: true, json: async () => ({ elements: [
    { type: 'way', tags: { highway: 'primary', maxspeed: '80' }, geometry: [{ lat: 33.3, lon: 44.4 }, { lat: 33.31, lon: 44.41 }] },
    { type: 'way', tags: { highway: 'residential', maxspeed: 'walk' }, geometry: [{ lat: 33.3, lon: 44.4 }, { lat: 33.31, lon: 44.41 }] },
  ] }) }; };
  const p = speedLimitProvider(fake);
  const roads = await p(9999, 9999);
  assert.deepEqual(roads, [{ s: 80, o: 0, g: [[44.4, 33.3], [44.41, 33.31]] }]);
  await p(9999, 9999);
  assert.ok(calls <= 4); // second call served from the cache
});

test('bumps: three different drivers feeling the same jolt mark a pothole once', async () => {
  const [a, b, c] = [await guest(), await guest(), await guest()];
  const at = { lat: 33.35, lng: 44.45 };
  const bump = (dx = 0) => ({ bumps: [{ lat: at.lat + dx, lng: at.lng, strength: 1.2, speed: 11, heading: 90, ts: Date.now() }] });
  assert.equal((await call('POST', '/bumps', bump(), a)).body.created.length, 0);
  assert.equal((await call('POST', '/bumps', bump(), a)).body.created.length, 0); // same driver twice doesn't count
  assert.equal((await call('POST', '/bumps', bump(0.0001), b)).body.created.length, 0);
  const third = await call('POST', '/bumps', bump(0.00005), c);
  assert.equal(third.body.created.length, 1);
  assert.equal(third.body.created[0].subtype, 'pothole');
  // More jolts at the same spot don't make a second report.
  assert.equal((await call('POST', '/bumps', bump(), c)).body.created.length, 0);
  // Walking pace (speed bumps felt while parking, phone dropped) is ignored.
  const slow = await call('POST', '/bumps', { bumps: [{ ...bump().bumps[0], speed: 2 }] }, a);
  assert.equal(slow.body.accepted, 0);
});
