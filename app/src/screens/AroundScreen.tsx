// Around you: restaurants, cafés, shops, malls, fuel, EV charging, hospitals, pharmacies, ATMs,
// parking, hotels, mosques, landmarks and places that need permission — from OpenStreetMap.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSettings } from '../state/settings';
import { Btn, Txt } from '../components/ui';
import { Icon } from '../brand/Brand';
import { brand, radius, space } from '../theme';
import { AROUND_ORDER, CATEGORIES, nearby, type NearbyPlace, type PlaceCategory } from '../map/places';
import type { StringKey } from '../i18n/strings';
import { Header } from './Trips';
import { PlaceRow } from './HelpScreen';

export function AroundScreen({ me, initial, title, onClose, onNavigate, onShowOnMap }: {
  me: { lat: number; lng: number } | null;
  initial?: PlaceCategory;
  title?: string;
  onClose: () => void;
  onNavigate: (p: { name: string; lat: number; lng: number }) => void;
  onShowOnMap: (category: PlaceCategory, places: NearbyPlace[]) => void;
}) {
  const { c, t, row, effectiveLang } = useSettings();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<PlaceCategory>(initial ?? 'restaurants');
  const [list, setList] = useState<NearbyPlace[] | null>(null);
  const [err, setErr] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!me) return;
    const ctrl = new AbortController();
    setList(null);
    setErr(false);
    nearby(cat, me, effectiveLang, ctrl.signal)
      .then((l) => !ctrl.signal.aborted && setList(l))
      .catch(() => !ctrl.signal.aborted && setErr(true));
    return () => ctrl.abort();
  }, [cat, me?.lat, me?.lng, effectiveLang, retry]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opened as "Landmarks" or "Places that need permission": that list only, no category picker.
  const single = initial === 'landmarks' || initial === 'restricted';

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={title || t('aroundTitle')} onBack={onClose} />
      {!single ? (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space(4), gap: space(2), flexDirection: row }}>
            {AROUND_ORDER.filter((k) => k !== 'landmarks' && k !== 'restricted').map((k) => {
              const on = k === cat;
              return (
                <Pressable key={k} onPress={() => setCat(k)} style={[s.cat, { backgroundColor: on ? c.primary : c.card }]}>
                  <View style={[s.catDot, { backgroundColor: CATEGORIES[k].color }]}><Icon name={CATEGORIES[k].icon} size={20} color={brand.ink} /></View>
                  <Txt size={12} weight="600" center numberOfLines={2} color={on ? c.primaryText : c.text}>{t(('cat_' + k) as StringKey)}</Txt>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={{ padding: space(4), gap: space(2), paddingBottom: insets.bottom + space(10) }}>
        {cat === 'restricted' ? (
          <View style={[s.note, { backgroundColor: '#FFD6D0', flexDirection: row }]}>
            <Icon name="closure" size={22} color={brand.ink} />
            <Txt kind="body" weight="500" color={brand.ink} style={{ flex: 1, marginHorizontal: space(3) }}>{t('restrictedNote')}</Txt>
          </View>
        ) : null}
        {!me ? <Txt muted center style={{ marginTop: space(8) }}>{t('locationNeeded')}</Txt> : null}
        {me && !list && !err ? <ActivityIndicator color={c.link} style={{ marginTop: space(8) }} /> : null}
        {err ? (
          <View style={{ alignItems: 'center', marginTop: space(8), gap: space(3) }}>
            <Txt muted center>{t('placesError')}</Txt>
            <Btn small variant="secondary" title={t('retry')} onPress={() => setRetry((n) => n + 1)} />
          </View>
        ) : null}
        {list && list.length === 0 ? <Txt muted center style={{ marginTop: space(8) }}>{t('noPlaces')}</Txt> : null}
        {list && list.length > 0 ? (
          <Btn small variant="secondary" icon="place" title={t('showOnMap')} onPress={() => onShowOnMap(cat, list)} style={{ alignSelf: row === 'row' ? 'flex-start' : 'flex-end', marginBottom: space(1) }} />
        ) : null}
        {list?.map((p) => <PlaceRow key={p.id} place={p} onGo={() => onNavigate({ name: p.name, lat: p.lat, lng: p.lng })} />)}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  cat: { width: 84, borderRadius: radius.md, paddingVertical: space(2), paddingHorizontal: space(1), alignItems: 'center', gap: space(1), marginVertical: space(2) },
  catDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  note: { borderRadius: radius.md, padding: space(3), alignItems: 'center' },
});
