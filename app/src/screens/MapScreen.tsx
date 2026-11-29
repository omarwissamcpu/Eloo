// The main screen. Modes: browse the map → preview routes → navigate.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { requestLocation, watchLocation } from '../nav/location';
import { gyroCompass } from '../nav/motion';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import type { Incident, LatLng, Mode, Route, TripDetail } from '../api';
import { modeOf, typeOf } from '../catalog';
import { distance as geoDistance } from '../nav/geo';
import type { RecordedTrip, NavState, TrafficRange } from '../nav/useNavigation';
import { TripsList, TripDetailScreen, TripStats, placeLabel } from './Trips';
import { EMERGENCY_NUMBER } from '../config';
import { useSettings } from '../state/settings';
import { useSession } from '../state/session';
import { useIncidents } from '../hooks/useIncidents';
import { useNavigation } from '../nav/useNavigation';
import { bounds, cumulative, project, type LngLat } from '../nav/geo';
import { say } from '../nav/voice';
import type { Lang, StringKey } from '../i18n/strings';
import { errorKey } from '../errors';
import { ElooMap } from '../components/ElooMap';
import { SearchPanel, type Destination, type SearchPurpose } from '../components/SearchPanel';
import { RoutePanel } from '../components/RoutePanel';
import { NavPanel } from '../components/NavPanel';
import { ReportSheet } from '../components/ReportSheet';
import { IncidentSheet } from '../components/IncidentSheet';
import { Avatar, Btn, Card, RoundButton, Sheet, Txt, shadowStyle } from '../components/ui';
import { Settings } from './Settings';
import { brand, radius, space } from '../theme';
import { Icon, Mark } from '../brand/Brand';
import { directRoute, isServerDown, placeName } from '../direct';
import { saveTrip } from '../state/tripStore';
import { CATEGORIES, setPlacesServer, type NearbyPlace, type PlaceCategory } from '../map/places';
import { HelpScreen } from './HelpScreen';
import { AroundScreen } from './AroundScreen';
import { HikingScreen } from './HikingScreen';
import { MenuSheet } from '../components/MenuSheet';

type Me = LatLng & { heading: number };

export function MapScreen() {
  const { c, t, row, voiceOn, voiceId, effectiveLang, defaultMode, scheme } = useSettings();
  const session = useSession();
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraRef>(null);
  const { incidents, loadArea, upsert, remove, online } = useIncidents();

  useEffect(() => setPlacesServer(session.call), [session.call]);
  const [permission, setPermission] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<'browse' | 'preview' | 'nav'>('browse');
  const [search, setSearch] = useState<SearchPurpose | null>(null);
  const [backToSettings, setBackToSettings] = useState(false);
  const [page, setPage] = useState<'map' | 'settings' | 'trips' | 'trip' | 'help' | 'around' | 'landmarks' | 'restricted' | 'hiking'>('map');
  const [menuOpen, setMenuOpen] = useState(false);
  const [tripsBack, setTripsBack] = useState<'settings' | 'map'>('settings');
  // Places from Around you shown as pins on the map (tap one to get directions).
  const [poi, setPoi] = useState<{ category: PlaceCategory; places: NearbyPlace[] } | null>(null);
  const [tripId, setTripId] = useState<string | null>(null);
  const [summary, setSummary] = useState<TripDetail | null>(null);
  const [travelMode, setTravelMode] = useState<Mode>(defaultMode);
  const finishRef = useRef<(() => RecordedTrip) | null>(null);
  const navReports = useRef(0);
  const startPlace = useRef<{ label: string | null; lat: number; lng: number } | null>(null);
  const setShowSettings = (on: boolean) => setPage(on ? 'settings' : 'map');
  const [destination, setDestination] = useState<Destination | null>(null);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [openIncident, setOpenIncident] = useState<Incident | null>(null);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Driving: progress on the route (to trim the line behind you) and live traffic colours.
  const [navLine, setNavLine] = useState<{ progress: NavState['progress']; traffic: TrafficRange[] } | null>(null);
  // Phone compass for the location arrow while browsing the map.
  const [compass, setCompass] = useState(-1);
  const centeredOnce = useRef(false);
  const view = useRef<{ zoom: number; bearing: number; center: [number, number] } | null>(null);
  const [bearing, setBearing] = useState(0);
  const zoomBy = (d: number) => {
    const v = view.current;
    if (!v) return;
    camera.current?.easeTo({ center: v.center, zoom: Math.max(3, Math.min(19, v.zoom + d)), duration: 250 });
  };
  const northUp = () => view.current && camera.current?.easeTo({ center: view.current.center, zoom: view.current.zoom, bearing: 0, duration: 300 });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  }, []);

  // ---- Location ------------------------------------------------------------
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      if (!(await requestLocation())) {
        setPermission('denied');
        return;
      }
      setPermission('granted');
      if (cancelled) return;
      stop = watchLocation('browse', (f) => {
        const next = { lat: f.lat, lng: f.lng, heading: f.heading ?? 0 };
        setMe(next);
        if (!centeredOnce.current) {
          centeredOnce.current = true;
          camera.current?.flyTo({ center: [next.lng, next.lat], zoom: 15, duration: 800 });
        }
      });
    })().catch(() => setPermission('denied'));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  const recenter = () => me && camera.current?.flyTo({ center: [me.lng, me.lat], zoom: 15, duration: 600 });

  // ---- Routing -------------------------------------------------------------
  const fetchRoutes = useCallback(
    async (from: LatLng, to: LatLng, m: Mode) => {
      try {
        return (await session.call<{ routes: Route[] }>('/route', { body: { from, to, mode: m } })).routes;
      } catch (e) {
        // eloo server unreachable: route straight from OpenStreetMap (no live traffic/reports).
        if (isServerDown(e)) return directRoute(from, to, m);
        throw e;
      }
    },
    [session],
  );

  // Follow the default vehicle from Settings while not planning a trip.
  useEffect(() => {
    if (mode === 'browse') setTravelMode(defaultMode);
  }, [defaultMode, mode]);

  const preview = useCallback(
    async (d: Destination, m: Mode = travelMode) => {
      setTravelMode(m);
      setDestination(d);
      setMode('preview');
      setRoutes([]);
      setSelectedId(null);
      setRouteError(null);
      if (!me) {
        setRouteError(t('locationNeeded'));
        camera.current?.flyTo({ center: [d.lng, d.lat], zoom: 15, duration: 600 });
        return;
      }
      setRouteLoading(true);
      try {
        const rs = await fetchRoutes(me, d, m);
        setRoutes(rs);
        setSelectedId(rs[0]?.id ?? null);
        if (rs.length) {
          const all = rs.flatMap((r) => r.geometry.coordinates) as LngLat[];
          camera.current?.fitBounds(bounds(all), { padding: { top: insets.top + 80, bottom: 380, left: 40, right: 40 }, duration: 700 });
        }
      } catch (e) {
        setRouteError(t(errorKey(e)));
      } finally {
        setRouteLoading(false);
      }
    },
    [me, fetchRoutes, insets.top, t, travelMode],
  );

  // Label the start of a trip with a saved place when we are at one.
  const labelFor = (p: LatLng) => {
    const near = session.places.find((x) => geoDistance([x.lng, x.lat], [p.lng, p.lat]) < 200);
    return near ? (near.kind === 'favorite' ? near.label : t(near.kind)) : null;
  };

  const startNav = () => {
    if (!me) return;
    navReports.current = 0;
    startPlace.current = { label: labelFor(me), lat: me.lat, lng: me.lng };
    setMode('nav');
  };

  useEffect(() => {
    if (mode === 'nav' || page !== 'map') return;
    let last = -1, lastAt = 0;
    return gyroCompass((deg) => {
      // Only re-render when it turned noticeably (keeps the map smooth).
      const now = Date.now();
      if (deg < 0 || (Math.abs(((deg - last + 540) % 360) - 180) < 3 && now - lastAt < 1000)) return;
      last = deg;
      lastAt = now;
      setCompass(Math.round(deg));
    });
  }, [mode, page]);

  const endNav = async (sel: Route | null, dest: Destination | null, arrivedMsg = false) => {
    const rec = finishRef.current?.();
    finishRef.current = null;
    setNavLine(null);
    closePreview();
    if (arrivedMsg) showToast(t('arrivedAuto'));
    recenter();
    if (!rec || !dest || !startPlace.current || rec.distance < 50) return; // nothing worth keeping
    // Saved on the server, or kept on the phone until the server answers (never lost).
    const trip = await saveTrip(session.call, {
      mode: travelMode,
      from: startPlace.current,
      to: { label: dest.name, lat: dest.lat, lng: dest.lng },
      ...rec,
      trafficDelay: sel?.trafficDelay ?? 0,
      reports: navReports.current,
    });
    setSummary(trip);
  };

  const closePreview = () => {
    setMode('browse');
    setRoutes([]);
    setDestination(null);
  };

  const onPick = async (d: Destination) => {
    const purpose = search;
    setSearch(null);
    if (purpose === 'home' || purpose === 'work') {
      try {
        await session.savePlace({ kind: purpose, label: t(purpose), address: [d.name, d.address].filter(Boolean).join('، '), lat: d.lat, lng: d.lng });
        showToast(t('saved'));
      } catch (e) {
        showToast(t(errorKey(e)));
      }
      if (backToSettings) setShowSettings(true);
      setBackToSettings(false);
      return;
    }
    preview(d);
  };

  const isSaved = !!destination && session.places.some((p) => Math.abs(p.lat - destination.lat) < 1e-5 && Math.abs(p.lng - destination.lng) < 1e-5);

  // ---- Pages (drawn over the map, so the map stays loaded underneath) --------
  const goTo = (p: { name: string; lat: number; lng: number }, m?: Mode) => {
    setPage('map');
    // Let the map come back on screen before framing the route.
    setTimeout(() => preview({ name: p.name, address: '', lat: p.lat, lng: p.lng }, m), 50);
  };
  let pageView: React.ReactNode = null;
  if (page === 'trips') {
    pageView = <TripsList onBack={() => setPage(tripsBack)} onOpen={(id) => { setTripId(id); setPage('trip'); }} />;
  } else if (page === 'trip' && tripId) {
    pageView = (
      <TripDetailScreen
        id={tripId}
        onBack={() => setPage('trips')}
        onDeleted={() => setPage('trips')}
        onGoAgain={(tr) => goTo({ name: placeLabel(tr.to), lat: tr.to.lat, lng: tr.to.lng }, tr.mode)}
      />
    );
  } else if (page === 'settings') {
    pageView = (
      <Settings
        onClose={() => setShowSettings(false)}
        onOpenTrips={() => { setTripsBack('settings'); setPage('trips'); }}
        onSetPlace={(kind) => {
          setShowSettings(false);
          setBackToSettings(true);
          setSearch(kind);
        }}
      />
    );
  } else if (page === 'help') {
    pageView = (
      <HelpScreen
        me={me}
        onClose={() => setPage('map')}
        onNavigate={(p) => goTo(p)}
        onCreated={(inc) => upsert(inc)}
        onClosed={(id) => remove(id)}
      />
    );
  } else if (page === 'around' || page === 'landmarks' || page === 'restricted') {
    pageView = (
      <AroundScreen
        key={page}
        me={me}
        initial={page === 'around' ? undefined : page}
        title={page === 'landmarks' ? t('menuLandmarks') : page === 'restricted' ? t('menuRestricted') : undefined}
        onClose={() => setPage('map')}
        onNavigate={(p) => goTo(p)}
        onShowOnMap={(category, places) => {
          setPoi({ category, places });
          setPage('map');
          setTimeout(() => {
            const pts = places.map((p) => [p.lng, p.lat] as LngLat);
            if (me) pts.push([me.lng, me.lat]);
            if (pts.length) camera.current?.fitBounds(bounds(pts), { padding: { top: insets.top + 140, bottom: 160, left: 50, right: 50 }, duration: 700 });
          }, 80);
        }}
      />
    );
  } else if (page === 'hiking') {
    pageView = <HikingScreen onClose={() => setPage('map')} onSaved={showToast} />;
  }

  const selected = routes.find((r) => r.id === selectedId) || null;
  const bottomInset = mode === 'preview' ? 330 : mode === 'nav' ? 110 : insets.bottom;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ElooMap
        ref={camera}
        navigating={mode === 'nav'}
        routes={mode === 'nav' && selected ? [selected] : routes}
        selectedRouteId={selectedId}
        onSelectRoute={setSelectedId}
        incidents={incidents}
        onIncidentPress={setOpenIncident}
        destination={destination}
        onLongPress={
          mode === 'browse'
            ? (p) => {
                const d = { name: t('droppedPin'), address: `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`, ...p };
                preview(d);
                // Name the pin after the nearest street or place.
                placeName(p).then((n) => n && setDestination((cur) => (cur && cur.lat === p.lat && cur.lng === p.lng ? { ...cur, name: n.name, address: n.address || cur.address } : cur)));
              }
            : undefined
        }
        pois={poi?.places.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, icon: CATEGORIES[p.category].icon, color: CATEGORIES[p.category].color }))}
        onPoiPress={(id) => {
          const p = poi?.places.find((x) => x.id === id);
          if (p && p.category !== 'restricted') preview({ name: p.name, address: p.detail || '', lat: p.lat, lng: p.lng });
          else if (p) showToast(t('restrictedNote'));
        }}
        progress={mode === 'nav' ? navLine?.progress : null}
        traffic={mode === 'nav' ? navLine?.traffic : undefined}
        compassHeading={compass}
        locationReady={permission === 'granted'}
        onAreaChange={loadArea}
        onViewChange={(v) => {
          view.current = v;
          setBearing(v.bearing);
        }}
        bottomInset={bottomInset}
        travelMode={travelMode}
      />

      {mode === 'browse' && (
        <>
          <View style={[s.topBar, { top: insets.top + space(2), flexDirection: row }]}>
            <Pressable onPress={() => setMenuOpen(true)} style={[s.menuBtn, { backgroundColor: c.card }]} accessibilityRole="button" accessibilityLabel={t('menu')}>
              <Icon name="menu" size={24} color={c.text} />
            </Pressable>
            <Pressable onPress={() => setSearch('go')} style={[s.searchPill, { backgroundColor: c.card, flexDirection: row }]}>
              <Mark height={20} color={scheme === 'dark' ? brand.mint : brand.midnight} />
              <Txt muted size={17} style={{ flex: 1, marginHorizontal: space(3) }}>{t('searchPlaceholder')}</Txt>
              <Icon name="search" size={22} color={c.muted} />
            </Pressable>
            <Pressable onPress={() => setShowSettings(true)} style={[s.avatarBtn, { backgroundColor: c.card }]} accessibilityLabel={t('settings')}>
              <Avatar id={session.user?.avatar} size={44} />
            </Pressable>
          </View>

          {poi && (
            <View style={{ position: 'absolute', left: space(4), right: space(4), top: insets.top + 76 + (online ? 0 : 40), alignItems: 'center' }}>
              <Pressable onPress={() => setPoi(null)} style={[s.offline, { backgroundColor: c.card, flexDirection: row, ...shadowStyle }]}>
                <Icon name={CATEGORIES[poi.category].icon} size={16} color={c.text} />
                <Txt size={13} weight="600" style={{ marginHorizontal: space(1.5) }}>{t('showingOnMap', { name: t(('cat_' + poi.category) as StringKey) })}</Txt>
                <Icon name="close" size={16} color={c.muted} />
              </Pressable>
            </View>
          )}

          {!online && (
            <View pointerEvents="none" style={{ position: 'absolute', left: space(4), right: space(4), top: insets.top + 76, alignItems: 'center' }}>
              <View style={[s.offline, { backgroundColor: brand.sun, flexDirection: row }]}>
                <Icon name="offline" size={16} color={brand.ink} />
                <Txt size={13} weight="600" color={brand.ink} style={{ marginHorizontal: space(1.5) }}>{t('reportsOffline')}</Txt>
              </View>
            </View>
          )}

          {permission === 'denied' && (
            <Card style={[s.permission, { top: insets.top + 80 }]}>
              <Txt weight="600">{t('locationNeeded')}</Txt>
              <Txt muted size={14} style={{ marginVertical: space(2) }}>{t('locationNeededBody')}</Txt>
              <Btn small title={t('openSettings')} onPress={() => Linking.openSettings()} />
            </Card>
          )}

          {/* Zoom + compass (compass only when the map is rotated). */}
          <View style={[s.zoomBox, { top: insets.top + 124, [row === 'row' ? 'right' : 'left']: space(4), backgroundColor: c.card }]}>
            <Pressable onPress={() => zoomBy(1)} style={s.zoomBtn} accessibilityRole="button" accessibilityLabel={t('zoomIn')}>
              <Icon name="plus" size={22} color={c.text} />
            </Pressable>
            <View style={{ height: 1, backgroundColor: c.border }} />
            <Pressable onPress={() => zoomBy(-1)} style={s.zoomBtn} accessibilityRole="button" accessibilityLabel={t('zoomOut')}>
              <Icon name="minus" size={22} color={c.text} />
            </Pressable>
          </View>
          {Math.abs(bearing) > 2 && Math.abs(bearing) < 358 ? (
            <Pressable onPress={northUp} accessibilityRole="button" accessibilityLabel={t('northUp')} style={[s.compass, { top: insets.top + 124 + 112, [row === 'row' ? 'right' : 'left']: space(4) + 2, backgroundColor: c.card }]}>
              <View style={{ transform: [{ rotate: `${-bearing}deg` }] }}>
                <Icon name="compass" size={24} color={c.text} />
              </View>
            </Pressable>
          ) : null}

          <View style={[s.sideStack, { bottom: insets.bottom + space(8), [row === 'row' ? 'right' : 'left']: space(4) }]}>
            <RoundButton icon="recenter" label={t('myLocation')} onPress={recenter} style={{ marginBottom: space(3) }} />
            <RoundButton icon="report" label={t('report')} onPress={() => setReportOpen(true)} color={c.report} textColor={c.reportText} />
          </View>
        </>
      )}

      {mode === 'browse' && (
        <Pressable
          onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBER}`)}
          accessibilityRole="button"
          accessibilityLabel={t('call911')}
          style={({ pressed }) => [
            s.sos,
            { backgroundColor: c.danger, opacity: pressed ? 0.85 : 1, bottom: insets.bottom + space(8), [row === 'row' ? 'left' : 'right']: space(4) },
          ]}
        >
          <Icon name="emergency" size={22} color="#FFFFFF" />
          <Txt size={13} weight="700" color="#FFFFFF" center latinDigits>{EMERGENCY_NUMBER}</Txt>
        </Pressable>
      )}

      {mode === 'preview' && destination && (
        <RoutePanel
          destination={destination}
          routes={routes}
          loading={routeLoading}
          error={routeError}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onClose={closePreview}
          saved={isSaved}
          onSave={() => {
            if (isSaved) return;
            session.savePlace({ kind: 'favorite', label: destination.name, address: destination.address, lat: destination.lat, lng: destination.lng })
              .then(() => showToast(t('saved')))
              .catch((e) => showToast(t(errorKey(e))));
          }}
          onGo={() => selected && startNav()}
          bottomInset={insets.bottom}
          travelMode={travelMode}
          onModeChange={(m) => destination && preview(destination, m)}
        />
      )}

      {mode === 'nav' && selected && destination && (
        <ActiveNav
          route={selected}
          destination={destination}
          lang={effectiveLang}
          voiceOn={voiceOn && !muted}
          voiceId={voiceId}
          fetchRoutes={(from, to) => fetchRoutes(from, to, travelMode)}
          roadMode={modeOf(travelMode).road}
          registerFinish={(f) => { finishRef.current = f; }}
          sendProbes={(points) => session.call('/traffic/probes', { body: { points } })}
          fetchTraffic={(coords, expected) => session.call<{ traffic: TrafficRange[] }>('/traffic/levels', { body: { coords, expected } }).then((r) => r.traffic)}
          sendBumps={(bumps) => session.call<{ created: Incident[] }>('/bumps', { body: { bumps } }).then((r) => r.created.forEach(upsert))}
          onLine={setNavLine}
          onArrived={() => endNav(selected, destination, true)}
          onRouteChange={(r) => {
            setRoutes([r]);
            setSelectedId(r.id);
          }}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          onReport={() => setReportOpen(true)}
          onEnd={() => endNav(selected, destination)}
          onPosition={(p) => setMe(p)}
          incidents={incidents}
        />
      )}

      {search && <SearchPanel purpose={search} near={me} onPick={onPick} onClose={() => { setSearch(null); if (backToSettings) { setBackToSettings(false); setShowSettings(true); } }} onAskSet={(k) => setSearch(k)} />}

      <ReportSheet visible={reportOpen} onClose={() => setReportOpen(false)} position={me} onReported={(inc, msg) => { upsert(inc); showToast(msg); if (mode === 'nav') navReports.current += 1; }} />

      <Sheet visible={!!summary} onClose={() => setSummary(null)}>
        {summary ? (
          <View style={{ gap: space(3) }}>
            <Txt size={22} weight="600">{t('tripDone')}</Txt>
            <View style={{ flexDirection: row, alignItems: 'center', gap: space(2) }}>
              <Icon name={modeOf(summary.mode).icon} size={20} color={c.muted} />
              <Txt muted style={{ flex: 1 }} numberOfLines={1}>{placeLabel(summary.from)} {row === 'row' ? '→' : '←'} {placeLabel(summary.to)}</Txt>
            </View>
            <TripStats trip={summary} />
            <View style={{ flexDirection: row, gap: space(3) }}>
              <Btn title={t('done')} variant="secondary" onPress={() => setSummary(null)} style={{ flex: 1 }} />
              <Btn title={t('tripDetails')} onPress={() => { setTripId(summary.id); setSummary(null); setPage('trip'); }} style={{ flex: 1 }} />
            </View>
          </View>
        ) : null}
      </Sheet>
      <IncidentSheet incident={openIncident} me={me} onClose={() => setOpenIncident(null)} onChanged={(inc) => { upsert(inc); setOpenIncident(inc); }} onRemoved={remove} onNavigate={(inc) => { setOpenIncident(null); preview({ name: t('inc_help'), address: '', lat: inc.lat, lng: inc.lng }); }} />

      {pageView ? <View style={StyleSheet.absoluteFill}>{pageView}</View> : null}

      <MenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        onPick={(p) => {
          setMenuOpen(false);
          if (p === 'trips') setTripsBack('map');
          setPage(p);
        }}
      />

      {toast && (
        <View pointerEvents="none" style={[s.toast, { top: insets.top + (mode === 'nav' ? 140 : 76), backgroundColor: scheme === 'dark' ? brand.mint : brand.ink }]}>
          <Txt center weight="600" color={scheme === 'dark' ? brand.ink : '#FFFFFF'}>{toast}</Txt>
        </View>
      )}
    </View>
  );
}

// Lives only while driving, so the GPS/voice hook starts and stops with navigation.
function ActiveNav(props: {
  route: Route;
  destination: Destination;
  lang: ReturnType<typeof useSettings>['effectiveLang'];
  voiceOn: boolean;
  voiceId: string | null;
  fetchRoutes: (from: LatLng, to: LatLng) => Promise<Route[]>;
  sendProbes: (points: object[]) => Promise<unknown>;
  fetchTraffic: (coords: LngLat[], expected: number[]) => Promise<TrafficRange[]>;
  sendBumps: (bumps: object[]) => Promise<unknown>;
  onLine: (l: { progress: NavState['progress']; traffic: TrafficRange[] }) => void;
  onArrived: () => void;
  roadMode: boolean;
  registerFinish: (f: () => RecordedTrip) => void;
  onRouteChange: (r: Route) => void;
  muted: boolean;
  onToggleMute: () => void;
  onReport: () => void;
  onEnd: () => void;
  onPosition: (p: Me) => void;
  incidents: Incident[];
}) {
  const nav = useNavigation({
    initialRoute: props.route,
    lang: props.lang,
    voiceOn: props.voiceOn,
    voiceId: props.voiceId,
    sendProbes: props.sendProbes,
    fetchTraffic: props.fetchTraffic,
    sendBumps: props.sendBumps,
    roadMode: props.roadMode,
    reroute: async (from) => {
      const rs = await props.fetchRoutes({ lng: from[0], lat: from[1] }, props.destination);
      return rs[0] ?? null;
    },
  });

  const { onRouteChange, onPosition, onLine, onArrived } = props;
  useEffect(() => {
    onLine({ progress: nav.progress, traffic: nav.traffic });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.progress, nav.traffic]);
  // Arrived: show "You have arrived" for a few seconds, then end the trip by itself and save it.
  useEffect(() => {
    if (!nav.arrived) return;
    const timer = setTimeout(onArrived, 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.arrived]);
  props.registerFinish(nav.finish);
  useEffect(() => {
    if (nav.route !== props.route) onRouteChange(nav.route);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.route]);
  useEffect(() => {
    if (nav.position) onPosition({ lng: nav.position.coord[0], lat: nav.position.coord[1], heading: nav.position.heading });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.position]);

  // The nearest live report on the route ahead (within 40 m of the line, up to 5 km away).
  const { t } = useSettings();
  const ahead = useMemo(() => {
    const coords = nav.route.geometry.coordinates as LngLat[];
    if (!nav.position || coords.length < 2 || !props.incidents.length) return null;
    const cum = cumulative(coords);
    const me = project(nav.position.coord, coords, cum, 0, coords.length);
    let best: { incident: Incident; distance: number } | null = null;
    for (const inc of props.incidents) {
      const p = project([inc.lng, inc.lat], coords, cum, 0, coords.length);
      const d = p.along - me.along;
      if (p.dist < 40 && d > 20 && d < 5000 && (!best || d < best.distance)) best = { incident: inc, distance: d };
    }
    return best;
  }, [nav.route, nav.position, props.incidents]);

  // Say it once per report, about a kilometre before.
  const announced = useRef(new Set<string>());
  useEffect(() => {
    if (!ahead || ahead.distance > 1000 || announced.current.has(ahead.incident.id) || !props.voiceOn) return;
    announced.current.add(ahead.incident.id);
    say(t('reportAhead', { type: t(('inc_' + typeOf(ahead.incident.type).key) as StringKey) }), props.lang as Lang, props.voiceId);
  }, [ahead, props.voiceOn, props.lang, props.voiceId, t]);

  return <NavPanel nav={nav} ahead={ahead} muted={props.muted} onToggleMute={props.onToggleMute} onEnd={props.onEnd} onReport={props.onReport} />;
}

const s = StyleSheet.create({
  offline: { borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: space(1.5), alignItems: 'center' },
  zoomBox: { position: 'absolute', width: 48, borderRadius: radius.md, overflow: 'hidden', ...shadowStyle },
  zoomBtn: { height: 48, alignItems: 'center', justifyContent: 'center' },
  compass: { position: 'absolute', width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', ...shadowStyle },
  topBar: { position: 'absolute', left: space(4), right: space(4), alignItems: 'center', gap: space(3) },
  searchPill: { flex: 1, minHeight: 56, borderRadius: radius.pill, alignItems: 'center', paddingHorizontal: space(5), ...shadowStyle },
  menuBtn: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', ...shadowStyle },
  avatarBtn: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', ...shadowStyle },
  permission: { position: 'absolute', left: space(4), right: space(4) },
  sideStack: { position: 'absolute' },
  sos: { position: 'absolute', width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', ...shadowStyle },
  toast: { position: 'absolute', left: space(8), right: space(8), borderRadius: radius.md, padding: space(3), opacity: 0.95 },
});
