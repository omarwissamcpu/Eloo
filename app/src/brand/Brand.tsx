// Brand building blocks: the mark, the lockups and the icon set.
import React from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { MARK_PATH, MARK_VIEWBOX } from './markPath';
import { ICONS, type IconName } from './icons';
import { WORDMARK_FONT, typeface } from '../theme';

export type { IconName };

/** The eloo mark. Width:height is 1.6:1 — pass a height. Approved fills: Mint, Ink, Midnight Violet, White. */
export function Mark({ height = 24, color = '#68DBC0', style }: { height?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const [, , w, h] = MARK_VIEWBOX.split(' ').map(Number);
  return (
    <Svg width={(height * w) / h} height={height} viewBox={MARK_VIEWBOX} style={style as any}>
      <Path d={MARK_PATH} fill={color} fillRule="evenodd" />
    </Svg>
  );
}

/**
 * Horizontal lockup. English: mark left of "eloo". Arabic/Kurdish: mirrored, mark on the right, "إيلو".
 * Wordmark x-height ≈ ½ mark height; gap ≈ 3x (the route stroke).
 */
export function Lockup({ height = 28, markColor = '#68DBC0', textColor = '#68DBC0', lang = 'en' }: { height?: number; markColor?: string; textColor?: string; lang?: string }) {
  const arabic = lang === 'ar' || lang === 'ckb';
  return (
    <View style={{ flexDirection: arabic ? 'row-reverse' : 'row', alignItems: 'center' }}>
      <Mark height={height} color={markColor} />
      <View style={{ width: height * 0.3 }} />
      {arabic ? (
        <Text style={{ ...typeface('ar', 'display', '600', height * 0.95), color: textColor, includeFontPadding: false }}>إيلو</Text>
      ) : (
        <Text style={{ fontFamily: WORDMARK_FONT, fontSize: height * 1.05, color: textColor, includeFontPadding: false, marginTop: -height * 0.12 }}>eloo</Text>
      )}
    </View>
  );
}

/** Stacked lockup — square spaces (splash, avatars, stickers). */
export function StackedLockup({ height = 64, color = '#12262E' }: { height?: number; color?: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Mark height={height} color={color} />
      <Text style={{ fontFamily: WORDMARK_FONT, fontSize: height * 0.62, color, marginTop: height * 0.12, includeFontPadding: false }}>eloo</Text>
    </View>
  );
}

/** Brand icon: 24 px grid, 2 px round stroke. Colour should be Ink or White (pins may sit on Coral/SOS). */
export function Icon({ name, size = 24, color = '#12262E', strokeWidth }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  // Redraw small sizes with a lighter stroke (16 px → 1.5 px), never scale the stroke up.
  const sw = strokeWidth ?? (size <= 16 ? 1.5 : 2);
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
}

/** Round map pin with a white ring — colour tells the category, the icon confirms it. */
export function Pin({ name, color, size = 34, iconColor = '#12262E' }: { name: IconName; color: string; size?: number; iconColor?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4 }}>
      <Icon name={name} size={size * 0.52} color={iconColor} />
    </View>
  );
}

/** The Route supergraphic — the flowing line from the mark. Flows left→right in English, right→left in Arabic. */
export function RouteLine({ width = 320, color = '#6B4EFF', strokeWidth = 18, rtl = false }: { width?: number; color?: string; strokeWidth?: number; rtl?: boolean }) {
  const h = (width * 130) / 700;
  return (
    <Svg width={width} height={h} viewBox="-10 20 720 120" style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}>
      <Path d="M0 70 C 50 70, 60 120, 110 120 S 170 40, 220 40 S 290 110, 340 110 S 400 30, 450 30 S 520 100, 570 100 S 640 60, 700 60" stroke={color} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" />
    </Svg>
  );
}
