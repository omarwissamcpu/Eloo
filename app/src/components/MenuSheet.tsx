// القائمة — the app menu: emergency help, around you, landmarks, places that need permission,
// hiking & compass, my trips, settings.
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSettings } from '../state/settings';
import { Sheet, Txt } from './ui';
import { Icon, type IconName } from '../brand/Brand';
import { brand, radius, space } from '../theme';
import type { StringKey } from '../i18n/strings';

export type MenuPage = 'help' | 'around' | 'landmarks' | 'restricted' | 'hiking' | 'trips' | 'settings';

const ITEMS: { page: MenuPage; label: StringKey; icon: IconName; color: string; iconColor?: string }[] = [
  { page: 'help', label: 'menuHelp', icon: 'emergency', color: brand.sos, iconColor: '#FFFFFF' },
  { page: 'around', label: 'menuAround', icon: 'place', color: brand.mint },
  { page: 'landmarks', label: 'menuLandmarks', icon: 'landmark', color: brand.lilac },
  { page: 'restricted', label: 'menuRestricted', icon: 'closure', color: '#FF8C7D' },
  { page: 'hiking', label: 'menuHiking', icon: 'compass', color: brand.lime },
  { page: 'trips', label: 'trips', icon: 'route', color: brand.ice },
  { page: 'settings', label: 'settings', icon: 'settings', color: '#E6EEEC' },
];

export function MenuSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (p: MenuPage) => void }) {
  const { c, t, row } = useSettings();
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Txt size={22} weight="600" style={{ marginBottom: space(3) }}>{t('menu')}</Txt>
      <View style={{ gap: space(2) }}>
        {ITEMS.map((it) => (
          <Pressable
            key={it.page}
            onPress={() => onPick(it.page)}
            accessibilityRole="button"
            style={({ pressed }) => [s.item, { flexDirection: row, backgroundColor: it.page === 'help' ? '#FDE3E6' : c.cardAlt, opacity: pressed ? 0.8 : 1 }]}
          >
            <View style={[s.dot, { backgroundColor: it.color }]}>
              <Icon name={it.icon} size={22} color={it.iconColor ?? brand.ink} />
            </View>
            <Txt weight="600" size={17} color={it.page === 'help' ? brand.ink : undefined} style={{ flex: 1, marginHorizontal: space(3) }}>{t(it.label)}</Txt>
            <Icon name={row === 'row' ? 'forward' : 'back'} size={20} color={it.page === 'help' ? brand.ink : c.muted} />
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  item: { borderRadius: radius.md, padding: space(3), alignItems: 'center' },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
