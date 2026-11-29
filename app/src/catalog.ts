// Must match backend/src/catalog.js. Labels live in i18n/strings.ts (inc_*, sub_*, cm_*).

import type { IconName } from './brand/icons';

export type IncidentType = {
  key: string;
  icon: IconName;
  color: string;
  subtypes: string[];
  comments: string[];
};

export const INCIDENT_TYPES: IncidentType[] = [
  { key: 'jam', icon: 'traffic', color: '#FF5B45', subtypes: ['moderate', 'heavy', 'standstill'], comments: ['moving_slowly', 'completely_stopped', 'clearing_up', 'use_alternative'] },
  { key: 'accident', icon: 'crash', color: '#FF5B45', subtypes: ['minor', 'major'], comments: ['lane_blocked', 'emergency_on_scene', 'cleared_to_side', 'use_alternative'] },
  { key: 'closed', icon: 'closure', color: '#FF5B45', subtypes: ['road', 'lane'], comments: ['road_works', 'event', 'detour_available', 'use_alternative'] },
  { key: 'flooding', icon: 'flood', color: '#33B5FF', subtypes: ['shallow', 'deep'], comments: ['passable_with_care', 'water_is_deep', 'cars_stuck', 'use_alternative'] },
  { key: 'hazard', icon: 'alert', color: '#FFC93C', subtypes: ['pothole', 'object', 'stopped_vehicle', 'construction', 'animal'], comments: ['on_the_road', 'on_the_shoulder', 'drive_carefully', 'cleared'] },
  { key: 'slowdown', icon: 'slowdown', color: '#FFC93C', subtypes: [], comments: ['moving_slowly', 'long_queue', 'clearing_up', 'use_alternative'] },
  { key: 'visibility', icon: 'visibility', color: '#C9BEFF', subtypes: ['dust', 'fog', 'smoke'], comments: ['very_low_visibility', 'drive_carefully', 'clearing_up'] },
  // Roadside help requests (asked from Emergency help, not from the Report grid).
  { key: 'help', icon: 'helper', color: '#6B4EFF', subtypes: ['flat_tire', 'fuel', 'breakdown', 'medical'], comments: ['on_my_way', 'help_arrived', 'still_waiting', 'no_longer_needed'] },
];

/** Types offered in the Report grid (help requests come from Emergency help). */
export const REPORT_TYPES = INCIDENT_TYPES.filter((t) => t.key !== 'help');

export const typeOf = (key: string) => INCIDENT_TYPES.find((t) => t.key === key) || INCIDENT_TYPES[4];

// Drawn avatars (same art as the preview): background from the brand tints, hair colour, style.
export type AvatarStyle = 'short' | 'beard' | 'curly' | 'long' | 'bun' | 'hijab';
export type AvatarDef = { id: string; bg: string; hair: string; style: AvatarStyle };
export const AVATARS: { male: AvatarDef[]; female: AvatarDef[] } = {
  male: [
    { id: 'm1', bg: '#CDEBFF', hair: '#3B2F2A', style: 'short' },
    { id: 'm2', bg: '#D9F6EF', hair: '#1F1A17', style: 'beard' },
    { id: 'm3', bg: '#FFF2CE', hair: '#4A3426', style: 'curly' },
    { id: 'm4', bg: '#DAD3FF', hair: '#9CA3AF', style: 'short' },
  ],
  female: [
    { id: 'f1', bg: '#FFD1E6', hair: '#3B2F2A', style: 'long' },
    { id: 'f2', bg: '#CDEBFF', hair: '#2A1B7A', style: 'hijab' },
    { id: 'f3', bg: '#FFD6D0', hair: '#4A3426', style: 'bun' },
    { id: 'f4', bg: '#C9BEFF', hair: '#4A36B0', style: 'hijab' },
  ],
};

export const avatarById = (id: string | null | undefined): AvatarDef =>
  [...AVATARS.male, ...AVATARS.female].find((a) => a.id === id) || AVATARS.male[0];

// V1 travel modes. Route lines by mode (brand p. 27): car solid 10 px, bike dashed 8 px, walk dotted 8 px.
export const MODES: { key: import('./api').Mode; icon: IconName; road: boolean }[] = [
  { key: 'car', icon: 'car', road: true },
  { key: 'motorcycle', icon: 'motorcycle', road: true },
  { key: 'taxi', icon: 'taxi', road: true },
  { key: 'bike', icon: 'bike', road: false },
  { key: 'walk', icon: 'walk', road: false },
];
export const modeOf = (key: string | null | undefined) => MODES.find((m) => m.key === key) || MODES[0];

/** Preset report comment colours (brand p. 31): one vivid chip per meaning, Ink text. */
export function commentTone(key: string): string {
  if (/cleared|clearing_up|passable|help_arrived|on_my_way/.test(key)) return '#B5F23D'; // Zest Lime — good news
  if (/still_waiting/.test(key)) return '#FFC93C';
  if (/stopped|slowly|queue|stuck/.test(key)) return '#FFC93C'; // Sun — slow
  if (/blocked|deep|on_the_road|low_visibility|emergency/.test(key)) return '#FF8C7D'; // Coral 300 — blocking
  if (/alternative|detour|event|works/.test(key)) return '#70CBFF'; // Sky 300 — info
  if (/carefully|shoulder/.test(key)) return '#C9BEFF'; // Lilac — care
  return '#A6EDDE'; // Mint Mist
}
