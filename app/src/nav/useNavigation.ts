// Active turn-by-turn navigation: follows GPS, tracks progress along the route,
// speaks instructions, re-routes when the driver leaves the route, and shares
// anonymous speed samples so everyone gets live traffic.
import { useEffect, useMemo, useRef, useState } from 'react';
import { watchLocation, type Fix } from './location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type { Route, Step, TripStop } from '../api';
import type { Lang } from '../i18n/strings';
import { NAV } from '../config';
import { cumulative, distance, nearestVertex, project, type LngLat } from './geo';
import { instruction, isSilent, thenText, withDistance } from './instructions';
import { say, speechLang, stopSpeaking, voices } from './voice';
import { bumpDetector, type Bump } from './motion';
import { speedLimitAt } from './speedLimits';
import { t as tr } from '../i18n/strings';

export type TrafficRange = [number, number, number]; // [fromIndex, toIndex, 1 slow | 2 heavy]

export type NavState = {
  route: Route;
  position: { coord: LngLat; heading: number; speed: number; accuracy: number } | null;
  next: Step | null;
  after: Step | null;
  distanceToNext: number;
  remainingDistance: number;
  remainingDuration: number;
  rerouting: boolean;
  arrived: boolean;
  weakGps: boolean;
  /** Current speed in km/h (GPS). */
  speedKmh: number;
  /** Posted speed limit of the road you're on (km/h), or null when OpenStreetMap doesn't know it. */
  speedLimit: number | null;
  /** Traffic colours along route.geometry (refreshed while driving). */
  traffic: TrafficRange[];
  /** Where you are on the route line: segment index and the snapped point. The line behind you is hidden. */
  progress: { index: number; point: LngLat } | null;
  /** Ends recording and returns what was driven (for the trip history). */
  finish: () => RecordedTrip;
};

export type RecordedTrip = {
  startedAt: number;
  endedAt: number;
  distance: number; // metres actually travelled
  maxKmh: number;
  path: LngLat[];
  stops: TripStop[];
  arrived: boolean;
};

const STOP_SPEED = 1; // m/s: below this we are standing still
const STOP_MIN_MS = 2 * 60 * 1000; // standing still this long counts as a stop
const PATH_STEP_M = 20; // keep a route point every 20 m

type Options = {
  initialRoute: Route;
  lang: Lang;
  voiceOn: boolean;
  voiceId: string | null;
  reroute: (from: LngLat, heading: number) => Promise<Route | null>;
  sendProbes: (points: object[]) => Promise<unknown>;
  /** Road vehicles share anonymous speeds for live traffic; bike and walk don't. */
  roadMode?: boolean;
  /** Fresh traffic colours for the road ahead. */
  fetchTraffic?: (coords: LngLat[], expected: number[]) => Promise<TrafficRange[]>;
  /** Jolts felt by the phone (potholes); several drivers at one spot become a pothole report. */
  sendBumps?: (bumps: Bump[]) => Promise<unknown>;
};

const TRAFFIC_REFRESH_MS = 90 * 1000;
const LIMIT_HOLD_MS = 8000; // keep showing the last limit through short gaps (bridges, junctions)

export function useNavigation({ initialRoute, lang, voiceOn, voiceId, reroute, sendProbes, roadMode = true, fetchTraffic, sendBumps }: Options): NavState {
  const [route, setRoute] = useState(initialRoute);
  const [position, setPosition] = useState<NavState['position']>(null);
  const [along, setAlong] = useState(0);
  const [progress, setProgress] = useState<NavState['progress']>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [traffic, setTraffic] = useState<TrafficRange[]>(initialRoute.traffic ?? []);
  const limitRef = useRef({ value: null as number | null, at: 0, warnedAt: 0, overSince: 0 });
  const lastFix = useRef<{ lat: number; lng: number; speed: number; heading: number; accuracy: number } | null>(null);
  const bumps = useRef<Bump[]>([]);
  const [rerouting, setRerouting] = useState(false);
  const [arrived, setArrived] = useState(false);

  const prepared = useMemo(() => {
    const coords = route.geometry.coordinates as LngLat[];
    const cum = cumulative(coords);
    let from = 0;
    const stepAlong = route.steps.map((s) => {
      from = nearestVertex(s.location, coords, from);
      return cum[from];
    });
    return { coords, cum, stepAlong, total: cum[cum.length - 1] || route.distance };
  }, [route]);

  // Mutable progress that must not trigger re-renders.
  const r = useRef({ index: 0, off: 0, lastReroute: 0, spoken: new Set<string>(), probes: [] as object[], arrived: false });
  // Trip recorder.
  const rec = useRef({
    startedAt: Date.now(),
    endedAt: 0,
    distance: 0,
    maxSpeed: 0,
    last: null as LngLat | null,
    path: [] as LngLat[],
    stops: [] as TripStop[],
    stillSince: 0,
    stillAt: null as LngLat | null,
  });
  const voiceRef = useRef({ on: voiceOn, lang: lang as Lang, id: voiceId as string | null });

  // Work out which language/voice the phone can actually speak.
  useEffect(() => {
    let alive = true;
    (async () => {
      const sl = await speechLang(lang);
      const all = await voices();
      const chosen = all.find((v) => v.identifier === voiceId);
      const idOk = voiceId?.startsWith('eloo:') || (chosen && chosen.language?.toLowerCase().startsWith(sl === 'ckb' ? 'ckb' : sl));
      if (alive) voiceRef.current = { on: voiceOn, lang: sl, id: idOk ? voiceId : null };
    })();
    return () => { alive = false; };
  }, [lang, voiceOn, voiceId]);

  const speak = (key: string, text: string) => {
    if (r.current.spoken.has(key)) return;
    r.current.spoken.add(key);
    if (voiceRef.current.on) say(text, voiceRef.current.lang, voiceRef.current.id);
  };

  const nextIndex = (a: number) => {
    const { stepAlong } = prepared;
    for (let i = 0; i < route.steps.length; i++) {
      if (stepAlong[i] > a + 3 && !isSilent(route.steps[i])) return i;
    }
    return route.steps.length - 1;
  };

  // Keep the screen on and follow GPS while navigating.
  useEffect(() => {
    activateKeepAwakeAsync('eloo-nav').catch(() => {});
    const stopGps = watchLocation('drive', (f) => onFix(f));

    const uploader = setInterval(() => {
      const batch = r.current.probes.splice(0, 120);
      if (batch.length) sendProbes(batch).catch(() => {});
      const b = bumps.current.splice(0, 30);
      if (b.length && sendBumps) sendBumps(b).catch(() => {});
    }, NAV.probeUploadMs);

    // Potholes: only for cars/motorcycles/taxis (bikes and walkers shake all the time).
    const stopBumps = roadMode ? bumpDetector(() => lastFix.current, (b) => bumps.current.push(b)) : () => {};

    return () => {
      stopGps();
      stopBumps();
      clearInterval(uploader);
      deactivateKeepAwake('eloo-nav').catch(() => {});
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live traffic colours: start with the route's own, refresh the road ahead every 90 s.
  useEffect(() => {
    setTraffic(route.traffic ?? []);
    if (!roadMode || !fetchTraffic || !route.expected?.length) return;
    const timer = setInterval(() => {
      const from = r.current.index;
      const coords = (route.geometry.coordinates as LngLat[]).slice(from, from + 1200);
      if (coords.length < 2) return;
      fetchTraffic(coords, route.expected!.slice(from, from + coords.length - 1))
        .then((ranges) => setTraffic(ranges.map(([a, b, l]) => [a + from, b + from, l] as TrafficRange)))
        .catch(() => {});
    }, TRAFFIC_REFRESH_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  // Fresh closure for each route so onFix always sees the current one.
  const onFixRef = useRef<(loc: Fix) => void>(() => {});
  const onFix = (loc: Fix) => onFixRef.current(loc);

  onFixRef.current = (loc) => {
    if (r.current.arrived) return;
    const coord: LngLat = [loc.lng, loc.lat];
    const speed = Math.max(0, loc.speed ?? 0);
    const heading = loc.heading ?? -1;
    const accuracy = loc.accuracy ?? 99;
    setPosition({ coord, heading: Math.max(0, heading), speed, accuracy });
    lastFix.current = { lat: loc.lat, lng: loc.lng, speed, heading, accuracy };

    // Speed limit of this road (held briefly through gaps), and a spoken warning when well over it.
    if (roadMode && accuracy <= 40) {
      const L = limitRef.current;
      const found = speedLimitAt(coord, speed > 2 ? heading : -1);
      const tNow = Date.now();
      if (found != null) { L.value = found; L.at = tNow; }
      else if (tNow - L.at > LIMIT_HOLD_MS) L.value = null;
      setLimit(L.value);
      const kmh = speed * 3.6;
      if (L.value != null && kmh > L.value + 5) {
        if (!L.overSince) L.overSince = tNow;
        if (tNow - L.overSince > 4000 && tNow - L.warnedAt > 120000 && voiceRef.current.on) {
          L.warnedAt = tNow;
          say(tr(voiceRef.current.lang as Lang, 'speedingWarn', { limit: L.value }), voiceRef.current.lang, voiceRef.current.id);
        }
      } else L.overSince = 0;
    }

    if (roadMode && speed > 0.5 && heading >= 0 && accuracy <= 40) {
      r.current.probes.push({ lat: coord[1], lng: coord[0], speed, heading, accuracy, ts: loc.timestamp });
    }

    // Record the trip: distance travelled, top speed, route line and stops.
    const t = rec.current;
    if (accuracy <= 40) {
      if (t.last) {
        const step = distance(t.last, coord);
        if (step < 200) t.distance += step; // ignore GPS jumps
      }
      t.last = coord;
      t.maxSpeed = Math.max(t.maxSpeed, speed);
      const lastKept = t.path[t.path.length - 1];
      if (!lastKept || distance(lastKept, coord) >= PATH_STEP_M) t.path.push(coord);
      if (speed < STOP_SPEED) {
        if (!t.stillSince) { t.stillSince = loc.timestamp; t.stillAt = coord; }
      } else if (t.stillSince) {
        const ms = loc.timestamp - t.stillSince;
        if (ms >= STOP_MIN_MS && t.stillAt) t.stops.push({ lng: t.stillAt[0], lat: t.stillAt[1], startedAt: t.stillSince, duration: Math.round(ms / 1000) });
        t.stillSince = 0;
        t.stillAt = null;
      }
    }

    const { coords, cum, stepAlong, total } = prepared;
    const proj = project(coord, coords, cum, r.current.index);
    r.current.index = proj.index;

    // Off route → ask for a new route (not too often).
    if (proj.dist > NAV.offRouteMeters && accuracy < 35) r.current.off++;
    else r.current.off = 0;
    if (r.current.off >= NAV.offRouteFixes && Date.now() - r.current.lastReroute > NAV.rerouteCooldownMs) {
      r.current.lastReroute = Date.now();
      r.current.off = 0;
      setRerouting(true);
      reroute(coord, heading)
        .then((nr) => {
          if (!nr) return;
          r.current.index = 0;
          r.current.spoken = new Set();
          setAlong(0);
          setRoute(nr);
        })
        .finally(() => setRerouting(false));
      return;
    }

    const a = proj.along;
    setAlong(a);
    {
      const s0 = coords[proj.index], s1 = coords[proj.index + 1] ?? s0;
      const segLen = cum[proj.index + 1] != null ? cum[proj.index + 1] - cum[proj.index] : 0;
      const f = segLen > 0 ? Math.max(0, Math.min(1, (a - cum[proj.index]) / segLen)) : 0;
      setProgress({ index: proj.index, point: [s0[0] + (s1[0] - s0[0]) * f, s0[1] + (s1[1] - s0[1]) * f] });
    }
    const remaining = total - a;
    const end = coords[coords.length - 1];
    // Arrived: at the end of the line, or simply standing at the destination (even off the line).
    if (remaining < NAV.arriveMeters || (end && distance(coord, end) < NAV.arriveMeters + 10 && accuracy < 40)) {
      r.current.arrived = true;
      rec.current.endedAt = Date.now();
      setArrived(true);
      speak('arrive', instruction(route.steps[route.steps.length - 1], voiceRef.current.lang));
      return;
    }

    const i = nextIndex(a);
    const step = route.steps[i];
    const d = stepAlong[i] - a;
    const sl = voiceRef.current.lang;
    const text = instruction(step, sl);
    const farAt = speed > 20 ? 1500 : speed > 12 ? 800 : 400;
    const nearAt = Math.max(60, speed * 7);

    if (!r.current.spoken.has('start')) {
      r.current.spoken.add('start');
      if (d > nearAt) speak(`${i}:far`, withDistance(text, d, sl));
    }
    if (d <= farAt && d > nearAt * 2.5) speak(`${i}:far`, withDistance(text, d, sl));
    else if (d <= nearAt) {
      // Chain the following maneuver when it comes right after this one.
      const j = i + 1 < route.steps.length ? i + 1 : -1;
      const soon = j > 0 && stepAlong[j] - stepAlong[i] < 150 && !isSilent(route.steps[j]);
      const comma = sl === 'en' ? ', ' : '، ';
      speak(`${i}:now`, soon ? `${text}${comma}${thenText(instruction(route.steps[j], sl), sl)}` : text);
    }
  };

  const i = nextIndex(along);
  const next = route.steps[i] || null;
  let after: Step | null = null;
  for (let j = i + 1; j < route.steps.length; j++) if (!isSilent(route.steps[j])) { after = route.steps[j]; break; }
  const remainingDistance = Math.max(0, prepared.total - along);

  return {
    route,
    position,
    next,
    after,
    distanceToNext: Math.max(0, (prepared.stepAlong[i] ?? 0) - along),
    remainingDistance,
    remainingDuration: route.duration * (remainingDistance / Math.max(1, prepared.total)),
    rerouting,
    arrived,
    weakGps: (position?.accuracy ?? 0) > 50,
    speedKmh: Math.round((position?.speed ?? 0) * 3.6),
    speedLimit: limit,
    traffic,
    progress,
    finish: () => {
      const t = rec.current;
      const end = t.endedAt || Date.now();
      return {
        startedAt: t.startedAt,
        endedAt: end,
        distance: Math.round(t.distance),
        maxKmh: Math.round(t.maxSpeed * 3.6),
        path: t.path.length > 1000 ? t.path.filter((_, i) => i % Math.ceil(t.path.length / 1000) === 0) : t.path,
        stops: t.stops,
        arrived: r.current.arrived,
      };
    },
  };
}
