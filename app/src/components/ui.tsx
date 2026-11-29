// Small shared building blocks so every screen looks the same and flips for RTL.
// Styled to the eloo Brand Guidelines: buttons 52 px / radius 16, sentence case,
// Outfit + Inter (English), Readex Pro / IBM Plex Sans Arabic (Arabic, Kurdish).
import React from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path } from 'react-native-svg';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View, type TextProps, type ViewStyle, type StyleProp } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSettings } from '../state/settings';
import { BUTTON_HEIGHT, radius, space, typeface, type TypeRole, type Weight } from '../theme';
import { avatarById } from '../catalog';
import { Icon, type IconName } from '../brand/Brand';

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
/** Arabic & Kurdish copy uses Arabic-Indic digits (٣٠٠); English uses Western (300). */
export function localDigits(s: string, lang: string) {
  if (lang !== 'ar' && lang !== 'ckb') return s;
  return s.replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]).replace(/(\d)\.(\d)/g, '$1٫$2');
}
function mapDigits(node: React.ReactNode, lang: string): React.ReactNode {
  if (typeof node === 'string') return localDigits(node, lang);
  if (typeof node === 'number') return localDigits(String(node), lang);
  if (Array.isArray(node)) return node.map((n) => mapDigits(n, lang));
  return node;
}

type TxtProps = TextProps & {
  muted?: boolean;
  size?: number;
  weight?: Weight | '800';
  center?: boolean;
  /** display = headlines, numbers, maneuvers · ui = labels, buttons · body = long text */
  kind?: TypeRole;
  latinDigits?: boolean;
  color?: string;
};

export function Txt({ style, muted, size = 16, weight = '400', center, kind, latinDigits, color, children, ...rest }: TxtProps) {
  const { c, align, rtl, effectiveLang } = useSettings();
  const w = (weight === '800' ? '700' : weight) as Weight;
  const r: TypeRole = kind ?? (size >= 22 ? 'display' : 'ui');
  return (
    <Text
      {...rest}
      style={[
        { color: color ?? (muted ? c.muted : c.text), textAlign: center ? 'center' : align, writingDirection: rtl ? 'rtl' : 'ltr', ...typeface(effectiveLang, r, w, size) },
        style,
      ]}
    >
      {latinDigits ? children : mapDigits(children, effectiveLang)}
    </Text>
  );
}

type BtnProps = {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'accent' | 'secondary' | 'danger' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
};

export function Btn({ title, onPress, variant = 'primary', loading, disabled, icon, style, small }: BtnProps) {
  const { c, row } = useSettings();
  const bg = { primary: c.primary, accent: c.accent, secondary: c.card, danger: c.danger, ghost: 'transparent' }[variant];
  const fg = { primary: c.primaryText, accent: c.accentText, secondary: c.text, danger: '#FFFFFF', ghost: c.link }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        {
          backgroundColor: bg,
          flexDirection: row,
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
          minHeight: small ? 40 : BUTTON_HEIGHT,
          paddingHorizontal: small ? space(4) : space(5),
          borderWidth: variant === 'secondary' ? 1.5 : 0,
          borderColor: c.text,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <View style={{ marginHorizontal: 6 }}><Icon name={icon} size={small ? 18 : 20} color={fg} /></View> : null}
          <Txt size={small ? 15 : 17} weight="600" color={fg} style={{ textAlign: 'center' }}>{title}</Txt>
        </>
      )}
    </Pressable>
  );
}

/** Pill chip. Active = Mint with Ink text. `tone` colours preset report comments. */
export function Chip({ label, onPress, active, icon, tone }: { label: string; onPress?: () => void; active?: boolean; icon?: IconName; tone?: string }) {
  const { c, row } = useSettings();
  const bg = tone ?? (active ? c.primary : c.cardAlt);
  const fg = tone || active ? c.primaryText : c.text;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.chip, { flexDirection: row, backgroundColor: bg, opacity: pressed ? 0.8 : 1, borderWidth: active && tone ? 2 : 0, borderColor: c.text }]}
    >
      {icon ? <View style={{ marginHorizontal: 4 }}><Icon name={icon} size={18} color={fg} /></View> : null}
      <Txt size={15} weight="500" color={fg}>{label}</Txt>
    </Pressable>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useSettings();
  return <View style={[s.card, { backgroundColor: c.card }, style]}>{children}</View>;
}

/** A bottom sheet in a modal, for short tasks (report, incident details). */
export function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const { c } = useSettings();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} />
      <View style={[s.sheet, { backgroundColor: c.card, paddingBottom: insets.bottom + space(4) }]}>
        <View style={[s.grabber, { backgroundColor: c.border }]} />
        {children}
      </View>
    </Modal>
  );
}

export function Avatar({ id, size = 44 }: { id: string | null | undefined; size?: number }) {
  const a = avatarById(id);
  const skin = '#E8B48A';
  const hairShape: Record<string, React.ReactNode> = {
    short: <Path d="M30 38a20 20 0 0140 0c-6-6-34-6-40 0z" fill={a.hair} />,
    beard: (
      <G>
        <Path d="M30 38a20 20 0 0140 0c-6-6-34-6-40 0z" fill={a.hair} />
        <Path d="M33 46c2 14 32 14 34 0-4 6-30 6-34 0z" fill={a.hair} />
      </G>
    ),
    curly: <G>{[30, 38, 46, 54, 62, 70].map((x) => <Circle key={x} cx={x} cy={x % 16 ? 30 : 26} r={7} fill={a.hair} />)}</G>,
    long: <Path d="M28 42c0-24 44-24 44 0v26H64V40c-4-6-24-6-28 0v28h-8z" fill={a.hair} />,
    bun: (
      <G>
        <Circle cx={50} cy={18} r={8} fill={a.hair} />
        <Path d="M30 38a20 20 0 0140 0c-6-6-34-6-40 0z" fill={a.hair} />
      </G>
    ),
    hijab: <Path d="M24 50c0-34 52-34 52 0v30H24z" fill={a.hair} />,
  };
  const hijab = a.style === 'hijab';
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <ClipPath id={`av-${a.id}`}>
          <Circle cx={50} cy={50} r={50} />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#av-${a.id})`}>
      <Circle cx={50} cy={50} r={50} fill={a.bg} />
      {hijab ? hairShape.hijab : null}
      <Path d="M20 100c4-22 56-22 60 0z" fill={hijab ? a.hair : '#2C3A40'} />
      {hijab ? <Ellipse cx={50} cy={46} rx={15} ry={18} fill={skin} /> : <Circle cx={50} cy={44} r={18} fill={skin} />}
      {!hijab ? hairShape[a.style] : null}
      </G>
    </Svg>
  );
}

export function RoundButton({ icon, onPress, label, style, color, textColor }: { icon: IconName; onPress: () => void; label: string; style?: StyleProp<ViewStyle>; color?: string; textColor?: string }) {
  const { c } = useSettings();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.round, { backgroundColor: color || c.card, opacity: pressed ? 0.85 : 1 }, style]}
    >
      <Icon name={icon} size={24} color={textColor || c.text} />
    </Pressable>
  );
}

/** Back control that flips for RTL. */
export function BackButton({ onPress, label }: { onPress: () => void; label: string }) {
  const { c, rtl } = useSettings();
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={label} style={{ padding: 4 }}>
      <Icon name={rtl ? 'forward' : 'back'} size={26} color={c.text} />
    </Pressable>
  );
}

const shadow = {
  shadowColor: '#12262E',
  shadowOpacity: 0.14,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 6,
};

const s = StyleSheet.create({
  btn: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  chip: { borderRadius: radius.pill, paddingHorizontal: space(4), paddingVertical: space(2.5), alignItems: 'center', marginBottom: space(2), marginHorizontal: space(1) },
  card: { borderRadius: radius.lg, padding: space(4), ...shadow },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space(5), paddingTop: space(3), maxHeight: '85%' },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, marginBottom: space(4) },
  round: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', ...shadow },
});

export const shadowStyle = shadow;
