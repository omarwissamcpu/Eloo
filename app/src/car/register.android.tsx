// eloo on Android Auto.
// When the phone is plugged into a car (or connected wirelessly), Android Auto shows eloo's own
// map on the car screen, with:
//  - "Where to?": Home, Work and saved places from your eloo account → turn-by-turn on the car screen
//    (turn card, distance, ETA, voice through the car speakers), live traffic colours, rerouting;
//  - "Report": one tap to report a jam, crash, closed road or hazard where you are;
//  - arrival: the trip ends by itself and is saved to My trips.
// The car runs its own navigation, so it works even when the eloo app isn't open on the phone.
import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  HybridAutoPlay,
  ListTemplate,
  ManeuverType,
  MapTemplate,
  TrafficSide,
  TurnType,
  KeepType,
  ForkType,
  OffRampType,
  OnRampType,
  setIconFont,
  useMapTemplate,
  type RoutingManeuver,
  type TravelEstimates,
} from '@iternio/react-native-auto-play';
import { Camera, GeoJSONSource, Layer, Map, Marker } from '@maplibre/maplibre-react-native';
import { GLYPHS, type GlyphName } from './glyphs';
import { api, type Place, type Route, type Step, type Incident } from '../api';
import { directRoute, isServerDown } from '../direct';
import { load } from '../state/storage';
import { saveTrip } from '../state/tripStore';
import { useBrandMapStyle } from '../map/brandStyle';
import { setPlacesServer } from '../map/places';
import { useNavigation, type TrafficRange } from '../nav/useNavigation';
import { instruction, isSilent } from '../nav/instructions';
import { watchLocation, type Fix } from '../nav/location';
import { t as tr, type Lang, type StringKey } from '../i18n/strings';
import { DestinationPin, ElooPuck } from '../components/ElooMap';
import { brand } from '../theme';
import type { LngLat } from '../nav/geo';

// ---------- small store shared by the car templates and the car map ----------
type Dest = { name: string; lat: number; lng: number };
type CarState = {
  scheme: 'light' | 'dark';
  dest: Dest | null;
  route: Route | null;
  navId: number; // changes for every new trip so the navigation hook restarts
  recenter: number;
};
let state: CarState = { scheme: 'light', dest: null, route: null, navId: 0, recenter: 0 };
const listeners = new Set<() => void>();
const setState = (p: Partial<CarState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
const useCar = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);

// ---------- account + settings (read from the phone's storage) ----------
type Prefs = { token: string | null; lang: Lang; voiceOn: boolean; voiceId: string | null };
let prefs: Prefs = { token: null, lang: 'ar', voiceOn: true, voiceId: null };
async function loadPrefs() {
  const s = await load<{ token: string | null }>('session', { token: null });
  const st = await load<{ lang: Lang | null; voiceOn: boolean; voiceId: string | null }>('settings', { lang: null, voiceOn: true, voiceId: null });
  prefs = { token: s.token, lang: st.lang ?? 'ar', voiceOn: st.voiceOn, voiceId: st.voiceId };
  if (prefs.token) setPlacesServer((path, opts) => api(path, { ...opts, token: prefs.token }));
}
const call = <T,>(path: string, opts: { method?: string; body?: unknown } = {}) => api<T>(path, { ...opts, token: prefs.token });
const T = (k: StringKey, vars?: Record<string, string | number>) => tr(prefs.lang, k, vars);

// Latest GPS fix on the car screen (for reports and for starting a trip).
let lastFix: Fix | null = null;

let alertSeq = 1;
const notify = (text: string) =>
  root?.showAlert({ id: alertSeq++, title: { text }, primaryAction: { title: 'OK', onPress: () => {} }, durationMs: 4000, priority: 'low' });

const glyph = (name: GlyphName, color?: string) => ({ type: 'glyph' as const, name, codepoint: GLYPHS[name], ...(color ? { color } : {}) });

// ---------- templates ----------
let root: MapTemplate | null = null;

function onConnect(sessionId: number) {
  const current = () => HybridAutoPlay.getCurrentSessionId() === sessionId;
  setIconFont('material_symbols', GLYPHS as unknown as Record<string, number>);
  loadPrefs().finally(() => {
    if (!current()) return;
    root = new MapTemplate({
      component: CarRoot,
      headerActions: {
        android: [
          { type: 'image', image: glyph('search'), onPress: () => openPlaces() },
          { type: 'image', image: glyph('report', brand.coral), onPress: () => openReport() },
        ],
      },
      mapButtons: [{ type: 'custom', image: glyph('my_location'), onPress: () => setState({ recenter: state.recenter + 1 }) }],
      onAppearanceDidChange: (cs) => setState({ scheme: cs === 'dark' ? 'dark' : 'light' }),
      onStopNavigation: () => setState({ dest: null, route: null }),
    });
    root.setRootTemplate();
  });
}

async function openPlaces() {
  let places: Place[] = [];
  try {
    if (prefs.token) places = (await call<{ places: Place[] }>('/places')).places;
  } catch {
    // offline: show the hint row below
  }
  const order = { home: 0, work: 1, favorite: 2 } as const;
  places.sort((a, b) => order[a.kind] - order[b.kind]);
  const items = places.slice(0, 12).map((p) => ({
    type: 'default' as const,
    title: { text: p.kind === 'favorite' ? p.label || p.address || T('favorites') : T(p.kind) },
    detailedText: p.address ? { text: p.address } : undefined,
    image: glyph(p.kind === 'home' ? 'home' : p.kind === 'work' ? 'work' : 'star'),
    onPress: () => {
      HybridAutoPlay.popTemplate().catch(() => {});
      startTrip({ name: p.kind === 'favorite' ? p.label || p.address || '' : T(p.kind), lat: p.lat, lng: p.lng });
    },
  }));
  const list = new ListTemplate({
    title: { text: T('carPlaces') },
    headerActions: { android: { startHeaderAction: { type: 'back', onPress: () => HybridAutoPlay.popTemplate().catch(() => {}) } } },
    sections: { type: 'default', items: items.length ? items : [{ type: 'text', title: { text: T('carSavePlaces') } }] },
  });
  list.push();
}

const REPORTS: { type: string; subtype?: string; key: StringKey; icon: GlyphName }[] = [
  { type: 'jam', subtype: 'heavy', key: 'inc_jam', icon: 'traffic' },
  { type: 'accident', subtype: 'minor', key: 'inc_accident', icon: 'directions_car' },
  { type: 'closed', subtype: 'road', key: 'inc_closed', icon: 'stop' },
  { type: 'hazard', subtype: 'pothole', key: 'inc_hazard', icon: 'warning' },
];

function openReport() {
  const list = new ListTemplate({
    title: { text: T('report') },
    headerActions: { android: { startHeaderAction: { type: 'back', onPress: () => HybridAutoPlay.popTemplate().catch(() => {}) } } },
    sections: {
      type: 'default',
      items: REPORTS.map((r) => ({
        type: 'default' as const,
        title: { text: T(r.key) },
        image: glyph(r.icon),
        onPress: async () => {
          HybridAutoPlay.popTemplate().catch(() => {});
          if (!lastFix || !prefs.token) return;
          try {
            await call<{ incident: Incident }>('/incidents', { body: { type: r.type, subtype: r.subtype, lat: lastFix.lat, lng: lastFix.lng, heading: (lastFix.heading ?? -1) >= 0 ? lastFix.heading : undefined } });
            notify(T('carReported'));
          } catch {
            // ignore: reporting is best-effort on the car screen
          }
        },
      })),
    },
  });
  list.push();
}

async function routeTo(dest: Dest): Promise<Route | null> {
  if (!lastFix) return null;
  const from = { lat: lastFix.lat, lng: lastFix.lng };
  try {
    if (prefs.token) {
      const r = await call<{ routes: Route[] }>('/route', { body: { from, to: { lat: dest.lat, lng: dest.lng }, mode: 'car' } });
      return r.routes[0] ?? null;
    }
  } catch (e) {
    if (!isServerDown(e)) throw e;
  }
  return (await directRoute(from, dest, 'car'))[0] ?? null;
}

async function startTrip(dest: Dest) {
  if (!root) return;
  if (!lastFix) {
    notify(T('carNoGps'));
    return;
  }
  root.updateManeuvers({ type: 'loading', cardBackgroundColor: brand.ink, text: T('carRouting') });
  try {
    const route = await routeTo(dest);
    if (!route) throw new Error('no_route');
    await root.startNavigation({
      id: 'trip-' + Date.now(),
      routeChoice: { id: route.id, summaryVariants: [dest.name], additionalInformationVariants: [], selectionSummaryVariants: [], steps: [tripPoint(dest, route.distance, route.duration)] },
    });
    setState({ dest, route, navId: state.navId + 1 });
  } catch {
    root.updateManeuvers({ type: 'message', title: T('carNoRoute'), cardBackgroundColor: brand.ink });
  }
}

// ---------- maneuvers for the car's turn card ----------
const estimates = (meters: number, seconds: number): TravelEstimates => ({
  distanceRemaining: meters >= 1000 ? { value: Math.round(meters / 100) / 10, unit: 'kilometers' } : { value: Math.max(0, Math.round(meters / 10) * 10), unit: 'meters' },
  timeRemaining: { timezone: 'Asia/Baghdad', seconds: Math.max(0, Math.round(seconds)) },
});
const tripPoint = (d: Dest, meters: number, seconds: number) => ({ latitude: d.lat, longitude: d.lng, name: d.name, travelEstimates: estimates(meters, seconds) });

function toManeuver(step: Step, meters: number, seconds: number, lang: Lang, idx: number): RoutingManeuver {
  const m = step.modifier || '';
  const left = m.includes('left');
  const base = { id: `m${idx}`, travelEstimates: estimates(meters, seconds), trafficSide: TrafficSide.Right, roadName: step.name ? [step.name] : undefined };
  const visual = { attributedInstructionVariants: [{ text: instruction(step, lang) }], cardBackgroundColor: brand.ink, type: 'routing' as const };
  const sym = (n: GlyphName) => ({ symbolImage: glyph(n, '#FFFFFF') });
  if (step.type === 'arrive') return { ...base, ...visual, ...sym('flag'), maneuverType: ManeuverType.Arrive };
  if (step.type === 'depart') return { ...base, ...visual, ...sym('navigation'), maneuverType: ManeuverType.Depart };
  if (step.type.includes('roundabout') || step.type.includes('rotary'))
    return { ...base, ...visual, ...sym('roundabout_right'), maneuverType: ManeuverType.Roundabout, exitNumber: step.exit ?? undefined };
  if (step.type === 'fork') return { ...base, ...visual, ...sym(left ? 'fork_left' : 'fork_right'), maneuverType: ManeuverType.Fork, forkType: left ? ForkType.Left : ForkType.Right };
  if (step.type === 'off ramp') return { ...base, ...visual, ...sym(left ? 'ramp_left' : 'ramp_right'), maneuverType: ManeuverType.OffRamp, offRampType: left ? OffRampType.NormalLeft : OffRampType.NormalRight };
  if (step.type === 'on ramp' || step.type === 'merge') return { ...base, ...visual, ...sym('merge'), maneuverType: ManeuverType.OnRamp, onRampType: left ? OnRampType.NormalLeft : OnRampType.NormalRight };
  if (m === 'uturn') return { ...base, ...visual, ...sym('u_turn_left'), maneuverType: ManeuverType.Turn, turnType: TurnType.UTurnLeft };
  if (m === 'straight' || !m) return { ...base, ...visual, ...sym('straight'), maneuverType: ManeuverType.Straight };
  if (step.type === 'continue' && m.startsWith('slight')) return { ...base, ...visual, ...sym(left ? 'turn_slight_left' : 'turn_slight_right'), maneuverType: ManeuverType.Keep, keepType: left ? KeepType.Left : KeepType.Right };
  const turn: Record<string, [TurnType, GlyphName]> = {
    'slight left': [TurnType.SlightLeft, 'turn_slight_left'],
    'slight right': [TurnType.SlightRight, 'turn_slight_right'],
    left: [TurnType.NormalLeft, 'turn_left'],
    right: [TurnType.NormalRight, 'turn_right'],
    'sharp left': [TurnType.SharpLeft, 'turn_sharp_left'],
    'sharp right': [TurnType.SharpRight, 'turn_sharp_right'],
  };
  const [tt, g] = turn[m] ?? [TurnType.NormalRight, 'turn_right'];
  return { ...base, ...visual, ...sym(g), maneuverType: ManeuverType.Turn, turnType: tt };
}

// ---------- the car screen ----------
function CarRoot() {
  const car = useCar();
  const style = useBrandMapStyle(car.scheme);
  const cam = useRef<any>(null);

  useEffect(() => watchLocation('browse', (f) => { lastFix = f; }), []);
  useEffect(() => {
    if (lastFix) cam.current?.flyTo?.({ center: [lastFix.lng, lastFix.lat], zoom: 15, duration: 600 });
  }, [car.recenter]);

  if (!style) return <View style={[StyleSheet.absoluteFill, { backgroundColor: car.scheme === 'dark' ? '#10222A' : '#EEF3F1' }]} />;
  return (
    <View style={StyleSheet.absoluteFill}>
      {car.route && car.dest ? (
        <CarNav key={car.navId} route={car.route} dest={car.dest} style={style} />
      ) : (
        <Map style={StyleSheet.absoluteFill} mapStyle={style as any} logo={false} attribution={false} compass={false}>
          <Camera ref={cam} trackUserLocation="default" zoom={15} />
          <ElooPuck navigating={false} compassHeading={-1} />
        </Map>
      )}
    </View>
  );
}

/** Turn-by-turn on the car screen: the same engine as the phone (voice, rerouting, traffic, speed limits). */
function CarNav({ route: initial, dest, style }: { route: Route; dest: Dest; style: string | object }) {
  const template = useMapTemplate();
  const nav = useNavigation({
    initialRoute: initial,
    lang: prefs.lang,
    voiceOn: prefs.voiceOn,
    voiceId: prefs.voiceId,
    reroute: async (from) => {
      lastFix = lastFix ?? { lat: from[1], lng: from[0], heading: null, speed: null, accuracy: null, altitude: null, timestamp: Date.now() };
      return routeTo(dest);
    },
    sendProbes: (points) => (prefs.token ? call('/traffic/probes', { body: { points } }) : Promise.resolve()),
    fetchTraffic: (coords, expected) => call<{ traffic: TrafficRange[] }>('/traffic/levels', { body: { coords, expected } }).then((r) => r.traffic),
    sendBumps: (bumps) => (prefs.token ? call('/bumps', { body: { bumps } }) : Promise.resolve()),
  });

  // Turn card + ETA, at most once a second.
  const lastSent = useRef(0);
  useEffect(() => {
    if (!template || nav.arrived) return;
    const now = Date.now();
    if (now - lastSent.current < 1000) return;
    lastSent.current = now;
    const steps = nav.route.steps;
    const i = nav.next ? steps.indexOf(nav.next) : -1;
    const secsPerM = nav.remainingDuration / Math.max(1, nav.remainingDistance);
    const out: RoutingManeuver[] = [];
    if (nav.next) out.push(toManeuver(nav.next, nav.distanceToNext, nav.distanceToNext * secsPerM, prefs.lang, i));
    if (nav.after && !isSilent(nav.after)) out.push(toManeuver(nav.after, nav.distanceToNext + (nav.next?.distance ?? 0), 0, prefs.lang, i + 1));
    if (out.length) template.updateManeuvers(out.slice(0, 2) as any);
    template.updateTravelEstimates([tripPoint(dest, nav.remainingDistance, nav.remainingDuration)]);
  });

  // Arrived: say so, then end and save the trip by itself.
  useEffect(() => {
    if (!nav.arrived || !template) return;
    template.updateManeuvers({ type: 'message', title: T('arrived'), image: glyph('flag', '#FFFFFF'), cardBackgroundColor: brand.ink });
    const timer = setTimeout(async () => {
      const rec = nav.finish();
      template.stopNavigation();
      setState({ dest: null, route: null });
      if (rec.distance >= 50 && lastFix) {
        const start = rec.path[0];
        saveTrip(call as any, {
          mode: 'car',
          from: { label: '', lat: start?.[1] ?? lastFix.lat, lng: start?.[0] ?? lastFix.lng },
          to: { label: dest.name, lat: dest.lat, lng: dest.lng },
          ...rec,
          trafficDelay: initial.trafficDelay ?? 0,
          reports: 0,
        }).catch(() => {});
      }
    }, 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.arrived]);

  // Route ahead (the part behind you is hidden) and live traffic.
  const line = useMemo(() => {
    const c = nav.route.geometry.coordinates as LngLat[];
    const p = nav.progress;
    const ahead = p ? [p.point, ...c.slice(p.index + 1)] : c;
    const feats: GeoJSON.Feature[] = [{ type: 'Feature', properties: { k: 0 }, geometry: { type: 'LineString', coordinates: ahead.length > 1 ? ahead : c.slice(-2) } }];
    for (const [from, to, level] of nav.traffic) {
      if (p && to <= p.index) continue;
      const seg = [...(p && from <= p.index ? [p.point] : []), ...c.slice(p && from <= p.index ? p.index + 1 : from, to + 1)];
      if (seg.length > 1) feats.push({ type: 'Feature', properties: { k: level }, geometry: { type: 'LineString', coordinates: seg } });
    }
    return { type: 'FeatureCollection', features: feats } as GeoJSON.FeatureCollection;
  }, [nav.route, nav.progress, nav.traffic]);

  return (
    <Map style={StyleSheet.absoluteFill} mapStyle={style as any} logo={false} attribution={false} compass={false}>
      <Camera trackUserLocation="course" zoom={16.5} pitch={45} padding={{ top: 120, bottom: 40, left: 0, right: 0 }} duration={600} />
      <GeoJSONSource id="car-route" data={line}>
        <Layer id="car-route-casing" type="line" filter={['==', ['get', 'k'], 0]} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': brand.ink, 'line-width': 16 }} />
        <Layer id="car-route-line" type="line" filter={['==', ['get', 'k'], 0]} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': brand.mint, 'line-width': 11 }} />
        <Layer id="car-traffic" type="line" filter={['>', ['get', 'k'], 0]} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': ['case', ['==', ['get', 'k'], 2], brand.coral, brand.sun], 'line-width': 8 }} />
      </GeoJSONSource>
      <Marker id="car-dest" lngLat={[dest.lng, dest.lat]} anchor="center">
        <DestinationPin />
      </Marker>
      <ElooPuck navigating compassHeading={-1} />
    </Map>
  );
}

export function registerCar() {
  HybridAutoPlay.addListener('didConnect', onConnect);
  HybridAutoPlay.addListener('didDisconnect', () => {
    root = null;
    setState({ dest: null, route: null });
  });
}
