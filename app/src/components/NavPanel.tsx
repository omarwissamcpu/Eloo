// Driving view (brand p. 37–38): one instruction at a time. Next turn in the turn card
// (Ink in light mode, Mint in dark), ETA + actions in the bottom sheet, SOS always one tap.
import React from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NavState } from '../nav/useNavigation';
import { instruction, maneuverIcon } from '../nav/instructions';
import { useSettings } from '../state/settings';
import { fmtClock, fmtDistance, fmtDuration } from '../format';
import { Btn, Card, RoundButton, Txt } from './ui';
import { Icon } from '../brand/Brand';
import { brand, radius, space } from '../theme';
import { typeOf } from '../catalog';
import type { Incident } from '../api';
import type { StringKey } from '../i18n/strings';
import { EMERGENCY_NUMBER } from '../config';

type Props = {
  nav: NavState;
  muted: boolean;
  onToggleMute: () => void;
  onEnd: () => void;
  onReport: () => void;
  ahead?: { incident: Incident; distance: number } | null;
};

export function NavPanel({ nav, muted, onToggleMute, onEnd, onReport, ahead }: Props) {
  const { c, t, row, effectiveLang } = useSettings();
  const insets = useSafeAreaInsets();
  const eta = new Date(Date.now() + nav.remainingDuration * 1000);
  const fg = c.turnCardText;

  return (
    <>
      <View style={[s.top, { top: insets.top + space(2) }]}>
        <View style={[s.banner, { backgroundColor: nav.rerouting ? c.warning : c.turnCard, flexDirection: row }]}>
          {nav.rerouting ? (
            <Txt size={20} weight="600" color={c.primaryText} style={{ flex: 1 }}>{t('rerouting')}</Txt>
          ) : nav.arrived ? (
            <>
              <Icon name="flag" size={34} color={fg} />
              <Txt size={24} weight="700" color={fg} style={{ flex: 1, marginHorizontal: space(3) }}>{t('arrived')}</Txt>
            </>
          ) : (
            <>
              <Icon name={maneuverIcon(nav.next)} size={44} color={fg} strokeWidth={2.4} />
              <View style={{ flex: 1, marginHorizontal: space(3) }}>
                <Txt size={30} weight="700" kind="display" color={fg}>{fmtDistance(nav.distanceToNext, t)}</Txt>
                <Txt size={16} weight="500" color={fg} numberOfLines={2} style={{ opacity: 0.9 }}>
                  {nav.next ? instruction(nav.next, effectiveLang) : ''}
                </Txt>
              </View>
            </>
          )}
        </View>
        {nav.after && !nav.rerouting && !nav.arrived ? (
          <View style={[s.then, { backgroundColor: c.turnCard, flexDirection: row, alignSelf: row === 'row' ? 'flex-start' : 'flex-end' }]}>
            <Txt size={15} weight="600" color={fg}>{t('then')} </Txt>
            <Icon name={maneuverIcon(nav.after)} size={18} color={fg} />
          </View>
        ) : null}
        {ahead && !nav.rerouting && !nav.arrived ? (
          <View style={[s.chip, { backgroundColor: typeOf(ahead.incident.type).color, flexDirection: row, alignSelf: row === 'row' ? 'flex-start' : 'flex-end' }]}>
            <Icon name={typeOf(ahead.incident.type).icon} size={16} color={brand.ink} />
            <Txt size={13} weight="600" color={brand.ink} style={{ marginHorizontal: space(1.5) }}>
              {t('reportAhead', { type: t(('inc_' + typeOf(ahead.incident.type).key) as StringKey) })} · {fmtDistance(ahead.distance, t)}
            </Txt>
          </View>
        ) : null}
        {nav.weakGps ? (
          <View style={[s.chip, { backgroundColor: c.warning, flexDirection: row, alignSelf: row === 'row' ? 'flex-start' : 'flex-end' }]}>
            <Icon name="offline" size={16} color={c.primaryText} />
            <Txt size={13} weight="600" color={c.primaryText} style={{ marginHorizontal: space(1.5) }}>{t('gpsWeak')}</Txt>
          </View>
        ) : null}
      </View>

      <View style={[s.side, { bottom: insets.bottom + 150, [row === 'row' ? 'right' : 'left']: space(4) }]}>
        <RoundButton icon={muted ? 'microphone' : 'voice'} label={muted ? t('voiceOff') : t('voiceOn')} onPress={onToggleMute} style={{ marginBottom: space(3), opacity: muted ? 0.6 : 1 }} />
        <RoundButton icon="report" label={t('report')} onPress={onReport} color={c.report} textColor={c.reportText} />
      </View>

      <Card style={[s.bottom, { paddingBottom: insets.bottom + space(3) }]}>
        <View style={{ flexDirection: row, alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Txt size={28} weight="600" kind="display" color={c.link}>{fmtDuration(nav.remainingDuration, t)}</Txt>
            <Txt muted size={15}>
              {fmtDistance(nav.remainingDistance, t)} · {fmtClock(eta, effectiveLang)}
            </Txt>
          </View>
          <RoundButton icon="emergency" label={t('call911')} color={c.danger} textColor="#FFFFFF" onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBER}`)} style={{ marginHorizontal: space(2) }} />
        </View>
        <Btn title={t('endNav')} variant="secondary" icon="stop" onPress={onEnd} style={{ marginTop: space(3) }} />
      </Card>
    </>
  );
}

const s = StyleSheet.create({
  top: { position: 'absolute', left: space(3), right: space(3) },
  banner: { borderRadius: radius.lg, paddingVertical: space(3.5), paddingHorizontal: space(4), alignItems: 'center', minHeight: 92 },
  then: { marginTop: space(1.5), borderRadius: radius.md, paddingHorizontal: space(3), paddingVertical: space(1.5), alignItems: 'center' },
  chip: { marginTop: space(1.5), borderRadius: radius.pill, paddingHorizontal: space(3), paddingVertical: space(1.5), alignItems: 'center' },
  side: { position: 'absolute' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
});
