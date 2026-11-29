// Hiking & compass: a live compass from the phone's sensors, altitude, and a hike recorder
// (distance, time, climb, the trail on a map, and an arrow back to where you started).
// Finished hikes are saved to My trips (as a walk).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Camera, GeoJSONSource, Layer, Map, NativeUserLocation } from '@maplibre/maplibre-react-native';
import { useSettings } from '../state/settings';
import { useSession } from '../state/session';
import { Btn, Card, Txt } from '../components/ui';
import { Icon } from '../brand/Brand';
import { brand, radius, space, typeface } from '../theme';
import { watchLocation, type Fix } from '../nav/location';
import { gyroCompass, watchTilt } from '../nav/motion';
import { bearing, distance, type LngLat } from '../nav/geo';
import { fmtDistance, fmtDuration } from '../format';
import { saveTrip } from '../state/tripStore';
import { useBrandMapStyle } from '../map/brandStyle';
import { MAP_STYLES } from '../config';
import type { StringKey } from '../i18n/strings';
import { Header } from './Trips';

const DIRS: StringKey[] = ['dirN', 'dirNE', 'dirE', 'dirSE', 'dirS', 'dirSW', 'dirW', 'dirNW'];
const dirOf = (deg: number) => DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

export function HikingScreen({ onClose, onSaved }: { onClose: () => void; onSaved: (msg: string) => void }) {
  const { c, t, row, scheme, effectiveLang } = useSettings();
  const session = useSession();
  const insets = useSafeAreaInsets();
  const mapStyle = useBrandMapStyle(scheme);

  const [heading, setHeading] = useState<number | null>(null);
  const [calib, setCalib] = useState(3);
  const [fix, setFix] = useState<Fix | null>(null);
  const [hiking, setHiking] = useState(false);
  const [now, setNow] = useState(Date.now());
  const hike = useRef({ startedAt: 0, path: [] as LngLat[], distance: 0, gain: 0, lastAlt: null as number | null, maxKmh: 0 });
  const [, force] = useState(0);

  // Compass: magnetometer for true direction, gyroscope for smooth, instant turning.
  useEffect(() => {
    return gyroCompass((deg, acc) => {
      setHeading(deg);
      if (deg >= 0) setCalib(acc);
    });
  }, []);

  // Level (bubble) from the gyroscope/accelerometer.
  const [tilt, setTilt] = useState<{ pitch: number; roll: number } | null>(null);
  useEffect(() => watchTilt(setTilt), []);

  // Position (and the hike recording).
  useEffect(() => {
    return watchLocation('drive', (f) => {
      setFix(f);
      const h = hike.current;
      if (!h.startedAt || (f.accuracy ?? 99) > 30) return;
      const p: LngLat = [f.lng, f.lat];
      const prev = h.path[h.path.length - 1];
      const step = prev ? distance(prev, p) : 0;
      if (!prev || step >= 8) {
        h.path.push(p);
        h.distance += step;
        h.maxKmh = Math.max(h.maxKmh, Math.round((f.speed ?? 0) * 3.6));
        force((n) => n + 1);
      }
      if (f.altitude != null) {
        if (h.lastAlt == null) h.lastAlt = f.altitude;
        else if (f.altitude - h.lastAlt > 3) {
          h.gain += f.altitude - h.lastAlt;
          h.lastAlt = f.altitude;
        } else if (h.lastAlt - f.altitude > 3) h.lastAlt = f.altitude;
      }
    });
  }, []);

  useEffect(() => {
    if (!hiking) return;
    activateKeepAwakeAsync('eloo-hike').catch(() => {});
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      deactivateKeepAwake('eloo-hike').catch(() => {});
    };
  }, [hiking]);

  const start = () => {
    hike.current = { startedAt: Date.now(), path: fix ? [[fix.lng, fix.lat]] : [], distance: 0, gain: 0, lastAlt: fix?.altitude ?? null, maxKmh: 0 };
    setHiking(true);
  };

  const finish = async () => {
    const h = hike.current;
    setHiking(false);
    hike.current = { ...h, startedAt: 0 };
    if (h.path.length < 2 || h.distance < 30) return;
    const a = h.path[0], b = h.path[h.path.length - 1];
    await saveTrip(session.call, {
      mode: 'walk',
      from: { label: t('hikeName'), lat: a[1], lng: a[0] },
      to: { label: t('hikeName'), lat: b[1], lng: b[0] },
      startedAt: h.startedAt,
      endedAt: Date.now(),
      distance: h.distance,
      maxKmh: h.maxKmh,
      trafficDelay: 0,
      reports: 0,
      arrived: true,
      path: h.path.slice(0, 1000),
      stops: [],
    });
    onSaved(t('hikeSaved'));
  };

  const h = hike.current;
  const startPt = h.path[0];
  const here: LngLat | null = fix ? [fix.lng, fix.lat] : null;
  const toStart = hiking && startPt && here && distance(here, startPt) > 15 ? { bearing: bearing(here, startPt), dist: distance(here, startPt) } : null;
  const trail = useMemo<GeoJSON.Feature | null>(
    () => (h.path.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...h.path] } } : null),
    [h.path.length], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const hd = heading != null && heading >= 0 ? heading : null;
  const dial = 240;
  const ink = c.text;
  const labelFont = typeface(effectiveLang, 'display', '600', 16).fontFamily;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={t('hikingTitle')} onBack={onClose} />
      <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: insets.bottom + space(10), alignItems: 'stretch' }}>
        {/* Compass */}
        <Card style={{ alignItems: 'center', paddingVertical: space(5) }}>
          {heading === -1 ? (
            <Txt muted center>{t('noCompass')}</Txt>
          ) : (
            <>
              <Svg width={dial} height={dial + 16} viewBox={`0 -16 ${dial} ${dial + 16}`}>
                {/* fixed pointer: the way you're facing */}
                <Path d={`M${dial / 2 - 10} -14 L${dial / 2 + 10} -14 L${dial / 2} 4 Z`} fill={brand.mint} />
                <G rotation={hd != null ? -hd : 0} origin={`${dial / 2}, ${dial / 2}`}>
                  <Circle cx={dial / 2} cy={dial / 2} r={dial / 2 - 4} stroke={c.border} strokeWidth={2} fill={c.cardAlt} />
                  {Array.from({ length: 36 }, (_, i) => {
                    const a = (i * 10 * Math.PI) / 180;
                    const r1 = dial / 2 - 6, r2 = r1 - (i % 9 === 0 ? 16 : 8);
                    const cx = dial / 2, cy = dial / 2;
                    return <Line key={i} x1={cx + r1 * Math.sin(a)} y1={cy - r1 * Math.cos(a)} x2={cx + r2 * Math.sin(a)} y2={cy - r2 * Math.cos(a)} stroke={i === 0 ? brand.coral : ink} strokeWidth={i % 9 === 0 ? 3 : 1.5} strokeLinecap="round" />;
                  })}
                  {(['dirN', 'dirE', 'dirS', 'dirW'] as StringKey[]).map((k, i) => {
                    const a = (i * 90 * Math.PI) / 180;
                    const r = dial / 2 - 42;
                    const label = t(k);
                    return (
                      <SvgText key={k} x={dial / 2 + r * Math.sin(a)} y={dial / 2 - r * Math.cos(a) + 7} fontSize={label.length > 3 ? 12 : 22} fontFamily={labelFont} fill={i === 0 ? brand.coral : ink} textAnchor="middle">
                        {label}
                      </SvgText>
                    );
                  })}
                  {/* back-to-start arrow (violet) */}
                  {toStart ? (
                    <G rotation={toStart.bearing} origin={`${dial / 2}, ${dial / 2}`}>
                      <Path d={`M${dial / 2} ${dial / 2 - 64} L${dial / 2 + 12} ${dial / 2 - 40} L${dial / 2 - 12} ${dial / 2 - 40} Z`} fill={brand.violet} />
                      <Line x1={dial / 2} y1={dial / 2 - 42} x2={dial / 2} y2={dial / 2} stroke={brand.violet} strokeWidth={4} strokeLinecap="round" />
                    </G>
                  ) : null}
                </G>
                <Circle cx={dial / 2} cy={dial / 2} r={6} fill={ink} />
              </Svg>
              <Txt size={36} weight="600" kind="display" center style={{ marginTop: space(2) }}>
                {hd != null ? `\u2066${Math.round(hd)}°\u2069 ${t(dirOf(hd))}` : '—'}
              </Txt>
              {calib <= 1 && hd != null ? <Txt size={13} center color={c.danger} style={{ marginTop: space(1) }}>{t('compassCalibrate')}</Txt> : null}
              <Txt size={12} muted center style={{ marginTop: space(1) }}>{t('gyroCompass')}</Txt>
              {toStart ? (
                <View style={{ flexDirection: row, alignItems: 'center', marginTop: space(2), gap: space(2) }}>
                  <View style={[s.dot, { backgroundColor: brand.violet }]}><Icon name="home" size={16} color="#FFFFFF" /></View>
                  <Txt weight="600">{t('backToStart')} · {fmtDistance(toStart.dist, t)}</Txt>
                </View>
              ) : null}
            </>
          )}
        </Card>

        {/* Level */}
        {tilt ? <Level tilt={tilt} /> : null}

        {/* Numbers */}
        <View style={{ flexDirection: row, gap: space(2) }}>
          <Stat label={t('altitude')} value={fix?.altitude != null ? `${Math.round(fix.altitude)} ${t('m')}` : '—'} />
          <Stat label={t('hikeDistance')} value={hiking || h.distance ? fmtDistance(h.distance, t) : '—'} />
        </View>
        <View style={{ flexDirection: row, gap: space(2) }}>
          <Stat label={t('hikeTime')} value={hiking ? fmtDuration((now - h.startedAt) / 1000, t) : '—'} />
          <Stat label={t('elevationGain')} value={hiking || h.gain ? `+${Math.round(h.gain)} ${t('m')}` : '—'} />
        </View>

        {/* Trail */}
        <View style={s.map}>
          {mapStyle ? (
            <Map style={StyleSheet.absoluteFill} mapStyle={(mapStyle ?? MAP_STYLES.light) as any} logo={false} attribution={false} compass={false}>
              <Camera trackUserLocation="default" zoom={15} />
              <NativeUserLocation />
              {trail ? (
                <GeoJSONSource id="trail" data={trail}>
                  <Layer id="trail-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': brand.violet, 'line-width': 6, 'line-dasharray': [0.1, 1.6] }} />
                </GeoJSONSource>
              ) : null}
            </Map>
          ) : null}
        </View>
        {fix ? <Txt size={12} muted center latinDigits>{t('yourPosition')}: {fix.lat.toFixed(5)}, {fix.lng.toFixed(5)}</Txt> : null}

        {hiking ? (
          <Btn title={t('stopHike')} variant="secondary" icon="flag" onPress={finish} />
        ) : (
          <Btn title={t('startHike')} icon="hiking" onPress={start} disabled={!fix} />
        )}
      </ScrollView>
    </View>
  );
}

/** Bubble level: the bubble floats to the high side; Mint when the phone lies flat. */
function Level({ tilt }: { tilt: { pitch: number; roll: number } }) {
  const { c, t, row } = useSettings();
  const size = 132, max = 30; // degrees shown to the edge
  const flat = Math.abs(tilt.pitch) < 2 && Math.abs(tilt.roll) < 2;
  const clamp = (v: number) => Math.max(-max, Math.min(max, v)) / max;
  const r = size / 2 - 14;
  // Phone top raised (pitch +) → bubble goes up; right side raised (roll −) → bubble goes right.
  let x = -clamp(tilt.roll) * r, y = -clamp(tilt.pitch) * r;
  const len = Math.hypot(x, y);
  if (len > r) { x = (x / len) * r; y = (y / len) * r; }
  const col = flat ? brand.mint : brand.sun;
  const fmt = (v: number) => `\u2066${Math.abs(Math.round(v))}°\u2069`;
  return (
    <Card style={{ flexDirection: row, alignItems: 'center', gap: space(4) }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={size / 2 - 2} fill={c.cardAlt} stroke={c.border} strokeWidth={2} />
        <Circle cx={size / 2} cy={size / 2} r={16} fill="none" stroke={c.text} strokeWidth={1.5} opacity={0.5} />
        <Line x1={size / 2} y1={8} x2={size / 2} y2={size - 8} stroke={c.border} strokeWidth={1} />
        <Line x1={8} y1={size / 2} x2={size - 8} y2={size / 2} stroke={c.border} strokeWidth={1} />
        <Circle cx={size / 2 + x} cy={size / 2 + y} r={12} fill={col} stroke="#FFFFFF" strokeWidth={2} />
      </Svg>
      <View style={{ flex: 1, gap: space(1) }}>
        <Txt size={18} weight="600">{t('levelTitle')}</Txt>
        {flat ? (
          <Txt weight="600" color={brand.mintDeep}>{t('levelFlat')} ✓</Txt>
        ) : (
          <>
            <Txt muted size={14}>{t('tiltFront')}: {fmt(tilt.pitch)}</Txt>
            <Txt muted size={14}>{t('tiltSide')}: {fmt(tilt.roll)}</Txt>
          </>
        )}
      </View>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { c } = useSettings();
  return (
    <View style={[s.stat, { backgroundColor: c.card }]}>
      <Txt size={20} weight="600" kind="display" center numberOfLines={1}>{value}</Txt>
      <Txt size={12} muted center>{label}</Txt>
    </View>
  );
}

const s = StyleSheet.create({
  stat: { flex: 1, borderRadius: radius.md, paddingVertical: space(3), paddingHorizontal: space(2) },
  map: { height: 220, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#EEF3F1' },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
