// Trip history: the list of past trips and one trip's details (map, numbers, stops).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, GeoJSONSource, Layer, Map, Marker } from '@maplibre/maplibre-react-native';
import type { Trip, TripDetail } from '../api';
import { MAP_STYLES } from '../config';
import { useBrandMapStyle } from '../map/brandStyle';
import { deleteLocalTrip, isLocalTrip, localTrip, localTrips, syncTrips } from '../state/tripStore';
import { modeOf } from '../catalog';
import { useSettings } from '../state/settings';
import { useSession } from '../state/session';
import { fmtClock, fmtDistance, fmtDuration } from '../format';
import { bounds, type LngLat } from '../nav/geo';
import { errorKey } from '../errors';
import type { StringKey } from '../i18n/strings';
import { BackButton, Btn, Card, Txt } from '../components/ui';
import { Icon, Pin } from '../brand/Brand';
import { brand, radius, space } from '../theme';

type T = ReturnType<typeof useSettings>['t'];

export const placeLabel = (p: { label: string | null; lat: number; lng: number }) => p.label || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;

export function dayLabel(ms: number, t: T, lang: string) {
  const d = new Date(ms);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (d >= start) return t('today');
  if (d >= new Date(start.getTime() - 86400000)) return t('yesterday');
  try {
    return d.toLocaleDateString(lang === 'en' ? 'en-GB' : lang === 'ar' ? 'ar-IQ' : 'ckb-IQ', { weekday: 'long', day: 'numeric', month: 'short' });
  } catch {
    return d.toDateString();
  }
}

export function Header({ title, onBack }: { title: string; onBack: () => void }) {
  const { row, rtl } = useSettings();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.header, { paddingTop: insets.top + space(2), flexDirection: row }]}>
      <BackButton onPress={onBack} label={title} />
      <Txt size={24} weight="600" style={{ marginHorizontal: space(3) }}>{title}</Txt>
    </View>
  );
}

/** The numbers grid used by the trip summary sheet and the detail screen. */
export function TripStats({ trip }: { trip: Trip }) {
  const { t, c, row } = useSettings();
  const items: [string, StringKey][] = [
    [fmtDuration(trip.duration, t), 'duration'],
    [fmtDistance(trip.distance, t), 'distance'],
    [`${trip.avgKmh} ${t('kmh')}`, 'avgSpeed'],
    [`${trip.maxKmh} ${t('kmh')}`, 'topSpeed'],
    [trip.trafficDelay >= 60 ? `+${fmtDuration(trip.trafficDelay, t)}` : '0', 'delayLabel'],
    [`+${trip.points}`, 'pointsEarned'],
  ];
  return (
    <View style={[s.grid, { flexDirection: row }]}>
      {items.map(([value, label]) => (
        <View key={label} style={[s.stat, { backgroundColor: c.cardAlt }]}>
          <Txt size={18} weight="600" kind="display" center numberOfLines={1}>{value}</Txt>
          <Txt size={12} muted center>{t(label)}</Txt>
        </View>
      ))}
    </View>
  );
}

export function TripsList({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const { t, c, row, rtl, effectiveLang } = useSettings();
  const { call } = useSession();
  const insets = useSafeAreaInsets();
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Upload anything kept on the phone first, then show server trips plus any still waiting.
  useEffect(() => {
    let live = true;
    (async () => {
      await syncTrips(call);
      const local = await localTrips();
      try {
        const r = await call<{ trips: Trip[] }>('/trips');
        if (live) setTrips([...local, ...r.trips].sort((a, b) => b.startedAt - a.startedAt));
      } catch (e) {
        if (!live) return;
        if (local.length) setTrips(local);
        else setError(t(errorKey(e)));
      }
    })();
    return () => {
      live = false;
    };
  }, [call, t]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={t('trips')} onBack={onBack} />
      {!trips && !error ? <ActivityIndicator style={{ marginTop: space(10) }} color={c.primary} /> : null}
      {error ? <Txt center style={{ color: c.danger, marginTop: space(8) }}>{error}</Txt> : null}
      {trips && (
        <FlatList
          data={trips}
          keyExtractor={(x) => x.id}
          contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: insets.bottom + space(8) }}
          ListEmptyComponent={<Txt muted center style={{ marginTop: space(10) }}>{t('noTrips')}</Txt>}
          renderItem={({ item }) => (
            <Pressable onPress={() => onOpen(item.id)} style={({ pressed }) => [s.trip, { backgroundColor: c.card, flexDirection: row, opacity: pressed ? 0.7 : 1 }]}>
              <View style={[s.icon, { backgroundColor: c.primary }]}><Icon name={modeOf(item.mode).icon} size={24} color={c.primaryText} /></View>
              <View style={{ flex: 1, marginHorizontal: space(3) }}>
                <Txt weight="600" numberOfLines={1}>{placeLabel(item.from)} {rtl ? '←' : '→'} {placeLabel(item.to)}</Txt>
                <Txt size={13} muted>
                  {dayLabel(item.startedAt, t, effectiveLang)} · {fmtClock(new Date(item.startedAt), effectiveLang)}–{fmtClock(new Date(item.endedAt), effectiveLang)}
                </Txt>
                <Txt size={13} muted>
                  {fmtDuration(item.duration, t)} · {fmtDistance(item.distance, t)}{item.stopCount ? ` · ${item.stopCount} ${t('stops')}` : ''}
                </Txt>
              </View>
              <Icon name={rtl ? 'back' : 'forward'} size={20} color={c.muted} />
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

export function TripDetailScreen({ id, onBack, onDeleted, onGoAgain }: { id: string; onBack: () => void; onDeleted: () => void; onGoAgain: (trip: TripDetail) => void }) {
  const { t, c, row, rtl, scheme, effectiveLang } = useSettings();
  const { call } = useSession();
  const insets = useSafeAreaInsets();
  const [trip, setTrip] = useState<TripDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isLocalTrip(id)) {
      localTrip(id).then((tr) => (tr ? setTrip(tr) : setError(t('errorGeneric'))));
      return;
    }
    call<{ trip: TripDetail }>('/trips/' + id).then((r) => setTrip(r.trip)).catch((e) => setError(t(errorKey(e))));
  }, [call, id, t]);

  const line = useMemo<GeoJSON.Feature | null>(
    () => (trip && trip.path.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: trip.path } } : null),
    [trip],
  );

  const remove = useCallback(() => {
    Alert.alert(t('deleteTrip'), t('deleteTripConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('deleteTrip'), style: 'destructive', onPress: () => (isLocalTrip(id) ? deleteLocalTrip(id) : call('/trips/' + id, { method: 'DELETE' })).then(onDeleted).catch(() => {}) },
    ]);
  }, [call, id, onDeleted, t]);
  const miniStyle = useBrandMapStyle(scheme);

  if (!trip) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title={t('tripDetails')} onBack={onBack} />
        {error ? <Txt center style={{ color: c.danger, marginTop: space(8) }}>{error}</Txt> : <ActivityIndicator style={{ marginTop: space(10) }} color={c.primary} />}
      </View>
    );
  }

  const pts = (trip.path.length ? trip.path : [[trip.from.lng, trip.from.lat], [trip.to.lng, trip.to.lat]]) as LngLat[];
  const share = () =>
    Share.share({
      message: t('shareText', { from: placeLabel(trip.from), to: placeLabel(trip.to), km: fmtDistance(trip.distance, t), time: fmtDuration(trip.duration, t) }),
    }).catch(() => {});

  const Step = ({ color, title, sub }: { color: string; title: string; sub: string }) => (
    <View style={{ flexDirection: row, alignItems: 'flex-start', paddingVertical: space(2) }}>
      <View style={[s.dot, { backgroundColor: color, borderColor: c.card, shadowColor: color }]} />
      <View style={{ flex: 1, marginHorizontal: space(3) }}>
        <Txt weight="600">{title}</Txt>
        <Txt size={13} muted>{sub}</Txt>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={t('tripDetails')} onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: insets.bottom + space(10) }}>
        <View style={s.mini}>
          <Map style={StyleSheet.absoluteFill} mapStyle={(miniStyle ?? (scheme === 'dark' ? MAP_STYLES.dark : MAP_STYLES.light)) as any} logo={false} attribution={false} dragPan={false} touchZoom={false} touchRotate={false} touchPitch={false} compass={false}>
            <Camera initialViewState={{ bounds: bounds(pts), padding: { top: 30, bottom: 30, left: 30, right: 30 } }} />
            {line && (
              <GeoJSONSource id="trip" data={line}>
                <Layer id="trip-casing" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': c.routeCasing, 'line-width': 11 }} />
                <Layer id="trip-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': c.routeMain, 'line-width': 7 }} />
              </GeoJSONSource>
            )}
            <Marker id="from" lngLat={[trip.from.lng, trip.from.lat]}><View style={[s.pin, { backgroundColor: c.primary }]} /></Marker>
            {trip.stops.map((st, i) => (
              <Marker key={i} id={'stop' + i} lngLat={[st.lng, st.lat]}><View style={[s.pin, { backgroundColor: c.warning }]} /></Marker>
            ))}
            <Marker id="to" lngLat={[trip.to.lng, trip.to.lat]}><Pin name="flag" color={brand.violet} iconColor="#FFFFFF" size={30} /></Marker>
          </Map>
        </View>

        <View>
          <Txt size={20} weight="600">{placeLabel(trip.from)} {rtl ? '←' : '→'} {placeLabel(trip.to)}</Txt>
          <Txt size={14} muted>
            {t(('mode_' + trip.mode) as StringKey)} · {dayLabel(trip.startedAt, t, effectiveLang)}
          </Txt>
        </View>

        <TripStats trip={trip} />

        <Txt weight="600" muted size={13}>{t('stops')}</Txt>
        <Card style={{ paddingVertical: space(2) }}>
          <Step color={c.success} title={`${t('started')} · ${fmtClock(new Date(trip.startedAt), effectiveLang)}`} sub={placeLabel(trip.from)} />
          {trip.stops.map((st, i) => (
            <Step key={i} color={c.warning} title={`${t('stopLabel')} · ${fmtClock(new Date(st.startedAt), effectiveLang)}`} sub={t('stopFor', { n: Math.max(1, Math.round(st.duration / 60)) })} />
          ))}
          <Step color={c.danger} title={`${t(trip.arrived ? 'arrivedAt' : 'endedAt')} · ${fmtClock(new Date(trip.endedAt), effectiveLang)}`} sub={placeLabel(trip.to)} />
        </Card>

        <Card style={{ flexDirection: row, justifyContent: 'space-between' }}>
          <Txt weight="600">{t('yourReports')}</Txt>
          <Txt>{trip.reports}</Txt>
        </Card>

        <Btn title={t('goAgain')} icon="start" onPress={() => onGoAgain(trip)} />
        <View style={{ flexDirection: row, gap: space(3) }}>
          <Btn title={t('shareTrip')} variant="secondary" onPress={share} style={{ flex: 1 }} />
          <Btn title={t('deleteTrip')} variant="ghost" onPress={remove} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  header: { paddingHorizontal: space(4), paddingBottom: space(2), alignItems: 'center' },
  trip: { borderRadius: radius.md, padding: space(3), alignItems: 'center' },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  grid: { flexWrap: 'wrap', gap: space(2) },
  stat: { width: '31.5%', borderRadius: radius.md, paddingVertical: space(2.5), paddingHorizontal: space(1) },
  mini: { height: 220, borderRadius: radius.lg, overflow: 'hidden' },
  pin: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: '#fff' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, marginTop: 4, shadowOpacity: 1, shadowRadius: 0, shadowOffset: { width: 0, height: 0 } },
});
