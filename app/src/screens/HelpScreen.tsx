// Emergency help: flat tire, medical emergency, out of fuel, car stopped.
// One tap to call 911 / 122 / 104 / 115, the nearest help from OpenStreetMap, and a request that
// nearby eloo drivers see on their map (they can answer "On my way" and drive there).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSettings } from '../state/settings';
import { useSession } from '../state/session';
import { Btn, Card, Txt } from '../components/ui';
import { Icon, type IconName } from '../brand/Brand';
import { brand, radius, space } from '../theme';
import { CATEGORIES, nearby, type NearbyPlace, type PlaceCategory } from '../map/places';
import { fmtDistance } from '../format';
import { errorKey } from '../errors';
import type { StringKey } from '../i18n/strings';
import type { Incident } from '../api';
import { Header } from './Trips';

export type HelpKind = 'flat_tire' | 'medical' | 'fuel' | 'breakdown';
type Me = { lat: number; lng: number } | null;

const KINDS: { key: HelpKind; icon: IconName; color: string; places: PlaceCategory[] }[] = [
  { key: 'flat_tire', icon: 'flat_tire', color: brand.sun, places: ['tyres', 'repair'] },
  { key: 'medical', icon: 'medical', color: '#FF8C7D', places: ['hospitals', 'pharmacies'] },
  { key: 'fuel', icon: 'fuel', color: brand.sun, places: ['fuel'] },
  { key: 'breakdown', icon: 'breakdown', color: brand.sun, places: ['repair', 'tyres'] },
];

const LINES = [
  { label: 'call911', number: '911' },
  { label: 'callAmbulance', number: '122' },
  { label: 'callPolice', number: '104' },
  { label: 'callFire', number: '115' },
] as const;

const MY_HELP = 'eloo.myHelpRequest';

export function HelpScreen({ me, onClose, onNavigate, onCreated, onClosed }: {
  me: Me;
  onClose: () => void;
  onNavigate: (p: { name: string; lat: number; lng: number }) => void;
  onCreated: (inc: Incident) => void;
  onClosed: (id: string) => void;
}) {
  const { c, t, row, effectiveLang } = useSettings();
  const session = useSession();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<HelpKind | null>(null);
  const [places, setPlaces] = useState<NearbyPlace[] | null>(null);
  const [placesErr, setPlacesErr] = useState(false);
  const [myRequest, setMyRequest] = useState<{ id: string; kind: HelpKind } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(MY_HELP).then((v) => v && setMyRequest(JSON.parse(v))).catch(() => {});
  }, []);

  // Nearest help for the chosen problem.
  useEffect(() => {
    if (!kind || !me) return;
    const ctrl = new AbortController();
    setPlaces(null);
    setPlacesErr(false);
    const cats = KINDS.find((k) => k.key === kind)!.places;
    Promise.all(cats.map((cat) => nearby(cat, me, effectiveLang, ctrl.signal).catch(() => [] as NearbyPlace[])))
      .then((lists) => {
        const all = lists.flat().sort((a, b) => a.distance - b.distance).slice(0, 12);
        setPlaces(all);
      })
      .catch(() => !ctrl.signal.aborted && setPlacesErr(true));
    return () => ctrl.abort();
  }, [kind, me?.lat, me?.lng, effectiveLang]); // eslint-disable-line react-hooks/exhaustive-deps

  const call = (n: string) => Linking.openURL(`tel:${n}`);

  const ask = async () => {
    if (!me || !kind) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await session.call<{ incident: Incident }>('/incidents', { body: { type: 'help', subtype: kind, lat: me.lat, lng: me.lng } });
      const mine = { id: r.incident.id, kind };
      setMyRequest(mine);
      AsyncStorage.setItem(MY_HELP, JSON.stringify(mine)).catch(() => {});
      onCreated(r.incident);
      setNote(t('helpSent'));
    } catch (e) {
      setNote(t(errorKey(e)));
    } finally {
      setBusy(false);
    }
  };

  const closeRequest = async () => {
    if (!myRequest) return;
    setBusy(true);
    try {
      await session.call(`/incidents/${myRequest.id}`, { method: 'DELETE' });
    } catch {
      // already gone or offline: forget it locally either way
    }
    onClosed(myRequest.id);
    setMyRequest(null);
    AsyncStorage.removeItem(MY_HELP).catch(() => {});
    setNote(t('requestClosed'));
    setBusy(false);
  };

  const share = () => {
    if (!me) return;
    const url = `https://maps.google.com/?q=${me.lat.toFixed(6)},${me.lng.toFixed(6)}`;
    Share.share({ message: t('shareLocationText', { url }) }).catch(() => {});
  };

  const def = kind ? KINDS.find((k) => k.key === kind)! : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={kind ? t(('help_' + kind) as StringKey) : t('helpTitle')} onBack={kind ? () => { setKind(null); setNote(null); } : onClose} />
      <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), paddingBottom: insets.bottom + space(10) }}>
        {/* Emergency lines: always one tap away. */}
        <Pressable onPress={() => call('911')} accessibilityRole="button" style={({ pressed }) => [s.sos, { backgroundColor: c.danger, flexDirection: row, opacity: pressed ? 0.85 : 1 }]}>
          <Icon name="emergency" size={30} color="#FFFFFF" />
          <Txt size={22} weight="700" color="#FFFFFF" style={{ marginHorizontal: space(3) }}>{t('call911')}</Txt>
        </Pressable>
        <View style={{ flexDirection: row, gap: space(2) }}>
          {LINES.slice(1).map((l) => (
            <Pressable key={l.number} onPress={() => call(l.number)} style={({ pressed }) => [s.line, { backgroundColor: c.card, borderColor: c.danger, opacity: pressed ? 0.8 : 1 }]}>
              <Txt size={13} weight="600" center color={c.danger}>{t(l.label)}</Txt>
            </Pressable>
          ))}
        </View>

        {myRequest ? (
          <Card style={{ borderWidth: 2, borderColor: brand.violet }}>
            <View style={{ flexDirection: row, alignItems: 'center' }}>
              <View style={[s.dot, { backgroundColor: brand.violet }]}><Icon name="helper" size={22} color="#FFFFFF" /></View>
              <Txt weight="600" style={{ flex: 1, marginHorizontal: space(3) }}>{t('helpSent')}</Txt>
            </View>
            <Btn title={t('closeRequest')} variant="secondary" icon="check" onPress={closeRequest} loading={busy} style={{ marginTop: space(3) }} />
          </Card>
        ) : null}

        {!kind ? (
          <>
            <Txt muted style={{ marginTop: space(2) }}>{t('helpSub')}</Txt>
            <View style={[s.grid, { flexDirection: row }]}>
              {KINDS.map((k) => (
                <Pressable key={k.key} onPress={() => setKind(k.key)} style={({ pressed }) => [s.tile, { backgroundColor: c.card, opacity: pressed ? 0.8 : 1 }]}>
                  <View style={[s.bigDot, { backgroundColor: k.color }]}><Icon name={k.icon} size={30} color={brand.ink} /></View>
                  <Txt weight="600" center style={{ marginTop: space(2) }}>{t(('help_' + k.key) as StringKey)}</Txt>
                </Pressable>
              ))}
            </View>
          </>
        ) : (
          <>
            <Card style={{ backgroundColor: def!.color }}>
              <View style={{ flexDirection: row, alignItems: 'flex-start' }}>
                <Icon name={def!.icon} size={26} color={brand.ink} />
                <Txt kind="body" color={brand.ink} weight="500" style={{ flex: 1, marginHorizontal: space(3) }}>{t(('tip_' + kind) as StringKey)}</Txt>
              </View>
            </Card>
            {kind === 'medical' ? <Btn title={t('callAmbulance')} variant="danger" icon="phone" onPress={() => call('122')} /> : null}
            {!myRequest ? <Btn title={t('askDrivers')} variant="accent" icon="helper" onPress={ask} loading={busy} disabled={!me} /> : null}
            <Btn title={t('shareLocation')} variant="secondary" icon="share" onPress={share} disabled={!me} />
            {note ? <Txt center weight="600" color={c.link}>{note}</Txt> : null}

            <Txt weight="600" muted size={13} style={{ marginTop: space(3) }}>{t('nearestHelp')}</Txt>
            {!me ? <Txt muted>{t('locationNeeded')}</Txt> : null}
            {me && !places && !placesErr ? <ActivityIndicator color={c.link} style={{ marginVertical: space(4) }} /> : null}
            {placesErr ? <Txt muted>{t('placesError')}</Txt> : null}
            {places && places.length === 0 ? <Txt muted>{t('noPlaces')}</Txt> : null}
            {places?.map((p) => <PlaceRow key={p.id} place={p} onGo={() => onNavigate({ name: p.name, lat: p.lat, lng: p.lng })} />)}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** One nearby place: coloured icon, name, distance, hours; Go and Call. */
export function PlaceRow({ place, onGo }: { place: NearbyPlace; onGo?: () => void }) {
  const { c, t, row } = useSettings();
  const def = CATEGORIES[place.category];
  const restricted = place.category === 'restricted';
  return (
    <View style={[s.place, { backgroundColor: c.card, flexDirection: row }]}>
      <View style={[s.dot, { backgroundColor: def.color }]}><Icon name={def.icon} size={20} color={brand.ink} /></View>
      <View style={{ flex: 1, marginHorizontal: space(3) }}>
        <Txt weight="600" numberOfLines={1}>{place.name || t('restrictedArea')}</Txt>
        <Txt size={13} muted numberOfLines={2}>
          {fmtDistance(place.distance, t)}
          {place.detail ? ` · ${place.detail}` : ''}
          {place.opening ? ` · ${t('openingHours', { h: place.opening })}` : ''}
        </Txt>
        {restricted ? <Txt size={13} color={c.danger} weight="500">{t('restrictedNote')}</Txt> : null}
      </View>
      {place.phone ? (
        <Pressable onPress={() => Linking.openURL(`tel:${place.phone!.replace(/[^\d+]/g, '')}`)} hitSlop={8} accessibilityLabel={t('callPlace')} style={[s.small, { backgroundColor: c.cardAlt }]}>
          <Icon name="phone" size={18} color={c.text} />
        </Pressable>
      ) : null}
      {onGo && !restricted ? (
        <Pressable onPress={onGo} hitSlop={8} accessibilityLabel={t('go')} style={[s.small, { backgroundColor: c.primary }]}>
          <Icon name="start" size={18} color={c.primaryText} />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  sos: { borderRadius: radius.lg, minHeight: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(4) },
  line: { flex: 1, borderRadius: radius.md, borderWidth: 1.5, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(1) },
  grid: { flexWrap: 'wrap', gap: space(3) },
  tile: { width: '47%', flexGrow: 1, borderRadius: radius.lg, paddingVertical: space(5), alignItems: 'center' },
  bigDot: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  place: { borderRadius: radius.md, padding: space(3), alignItems: 'center', gap: space(2) },
  small: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
