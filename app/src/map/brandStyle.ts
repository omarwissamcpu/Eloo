// Brand map: the OpenFreeMap "liberty" style (OpenStreetMap data) recoloured to the eloo palette.
// Calm neutral land, Sky water, Mint parks, Sun main roads, Ink labels — the route stays the hero.
// Road number shields are hidden: they add noise and don't help in Baghdad.
import { useEffect, useState } from 'react';
import { MAP_STYLES } from '../config';

type Scheme = 'light' | 'dark';

const PAL = {
  light: {
    background: '#EEF3F1', residential: '#E8EFED', park: '#D9F6EF', wood: '#CDEFE5', water: '#A3DEFF', waterText: '#1B4D79',
    building: '#E1E8E6', casing: '#D5DCDA', major: '#FFE7A7', secondary: '#FFF2CE', minor: '#FFFFFF', path: '#FFFFFF',
    rail: '#C3CCCA', label: '#12262E', labelMuted: '#53656B', halo: '#FFFFFF', boundary: '#9DB2B5', hospital: '#FFD1E6', school: '#FFF2CE',
  },
  dark: {
    background: '#10222A', residential: '#132730', park: '#183A3A', wood: '#17352F', water: '#14405F', waterText: '#70CBFF',
    building: '#1A3039', casing: '#0B191F', major: '#4A4A3A', secondary: '#33454C', minor: '#2C3A40', path: '#2C3A40',
    rail: '#2C3A40', label: '#F3F7F6', labelMuted: '#9DB2B5', halo: '#0B191F', boundary: '#53656B', hospital: '#3A2A3A', school: '#2E3A2E',
  },
};

function colorFor(id: string, type: string, p: (typeof PAL)['light']): Record<string, unknown> | null {
  if (type === 'background') return { 'background-color': p.background };
  if (type === 'fill') {
    if (id === 'water') return { 'fill-color': p.water };
    if (id === 'park' || id === 'landcover_grass' || id === 'landuse_pitch' || id === 'landuse_track' || id === 'landuse_cemetery') return { 'fill-color': p.park };
    if (id === 'landcover_wood') return { 'fill-color': p.wood };
    if (id === 'landuse_residential') return { 'fill-color': p.residential };
    if (id === 'landuse_hospital') return { 'fill-color': p.hospital };
    if (id === 'landuse_school') return { 'fill-color': p.school };
    if (id === 'building') return { 'fill-color': p.building };
    if (id === 'landcover_sand' || id === 'aeroway_fill') return { 'fill-color': p.residential };
    return null;
  }
  if (type === 'fill-extrusion' && id === 'building-3d') return { 'fill-extrusion-color': p.building };
  if (type === 'line') {
    if (id.startsWith('waterway')) return { 'line-color': p.water };
    if (id.includes('casing')) return { 'line-color': p.casing };
    if (id.includes('rail')) return { 'line-color': p.rail };
    if (/motorway|trunk_primary/.test(id)) return { 'line-color': p.major };
    if (/secondary_tertiary|_link\b|road_link|bridge_link|tunnel_link/.test(id)) return { 'line-color': p.secondary };
    if (/minor|street|service_track/.test(id)) return { 'line-color': p.minor };
    if (/path_pedestrian/.test(id)) return { 'line-color': p.path };
    if (id.startsWith('boundary')) return { 'line-color': p.boundary };
    if (id === 'park_outline') return { 'line-color': p.park };
    return null;
  }
  if (type === 'symbol') {
    if (id.startsWith('water') ) return { 'text-color': p.waterText, 'text-halo-color': p.halo };
    if (id.startsWith('label_') || id === 'airport') return { 'text-color': p.label, 'text-halo-color': p.halo };
    if (id.startsWith('highway-name') || id.startsWith('poi')) return { 'text-color': p.labelMuted, 'text-halo-color': p.halo };
    return null;
  }
  return null;
}

const cache: Partial<Record<Scheme, object>> = {};
let base: Promise<any> | null = null;

async function load(scheme: Scheme) {
  if (cache[scheme]) return cache[scheme]!;
  base ??= fetch(MAP_STYLES.light).then((r) => {
    if (!r.ok) throw new Error('style');
    return r.json();
  });
  const src = await base;
  const p = PAL[scheme];
  const style = JSON.parse(JSON.stringify(src));
  style.layers = style.layers
    .filter((l: any) => !/shield/.test(l.id) && l.id !== 'natural_earth')
    .map((l: any) => {
      const c = colorFor(l.id, l.type, p);
      return c ? { ...l, paint: { ...(l.paint || {}), ...c } } : l;
    });
  cache[scheme] = style;
  return style;
}

/** Brand-coloured style object; falls back to the plain style URL if it can't be loaded. */
export function useBrandMapStyle(scheme: Scheme): string | object | null {
  const [style, setStyle] = useState<string | object | null>(cache[scheme] ?? null);
  useEffect(() => {
    let live = true;
    if (cache[scheme]) {
      setStyle(cache[scheme]!);
      return;
    }
    const fallback = setTimeout(() => live && setStyle((s) => s ?? (scheme === 'dark' ? MAP_STYLES.dark : MAP_STYLES.light)), 5000);
    load(scheme)
      .then((s) => live && setStyle(s))
      .catch(() => live && setStyle(scheme === 'dark' ? MAP_STYLES.dark : MAP_STYLES.light))
      .finally(() => clearTimeout(fallback));
    return () => {
      live = false;
      clearTimeout(fallback);
    };
  }, [scheme]);
  return style;
}
