// Speed limits from OpenStreetMap (roads tagged with maxspeed). Roads are downloaded in
// ~3 km tiles (from the eloo server, or straight from Overpass if the server is down), kept on
// the phone for the session, and matched to your position and direction of travel.
// Only posted numbers are shown; when a road has no limit in OpenStreetMap we show nothing.
import { ENDPOINTS, firstOk, placesServer } from '../map/places';
import { bearing, type LngLat } from './geo';

const TILE = 0.03;
type Road = { s: number; o: number; g: LngLat[] };
const tiles = new Map<string, Road[] | 'loading' | { failedAt: number }>();

function parseMaxspeed(v?: string): number | null {
  const m = String(v ?? '').trim().match(/^(\d{1,3})(\s*mph)?$/i);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? 1.609 : 1);
  return n >= 5 && n <= 160 ? Math.round(n) : null;
}

async function loadTile(tx: number, ty: number) {
  const key = `${tx}:${ty}`;
  tiles.set(key, 'loading');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const s = (ty * TILE).toFixed(3), w = (tx * TILE).toFixed(3), n = ((ty + 1) * TILE).toFixed(3), e = ((tx + 1) * TILE).toFixed(3);
    const q = `[out:json][timeout:20];way[highway][maxspeed](${s},${w},${n},${e});out tags geom;`;
    const tries: Promise<Road[]>[] = ENDPOINTS.map(async (u) => {
      const r = await fetch(`${u}?data=${encodeURIComponent(q)}`, { signal: ctrl.signal });
      if (!r.ok) throw new Error('http');
      const els: any[] = (await r.json()).elements || [];
      const out: Road[] = [];
      for (const el of els) {
        const kmh = parseMaxspeed(el.tags?.maxspeed);
        if (kmh && Array.isArray(el.geometry)) out.push({ s: kmh, o: el.tags.oneway === 'yes' ? 1 : 0, g: el.geometry.map((p: any) => [p.lon, p.lat]) });
      }
      return out;
    });
    const server = placesServer();
    if (server) tries.unshift(server<{ roads: Road[] }>(`/speedlimits?tx=${tx}&ty=${ty}`, { signal: ctrl.signal }).then((r) => r.roads));
    tiles.set(key, await firstOk(tries));
  } catch {
    tiles.set(key, { failedAt: Date.now() });
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

const rad = (d: number) => (d * Math.PI) / 180;
/** Metres from p to segment ab (flat projection, fine at street scale). */
function toSegment(p: LngLat, a: LngLat, b: LngLat) {
  const k = Math.cos(rad(p[1]));
  const ax = (a[0] - p[0]) * k, ay = a[1] - p[1], bx = (b[0] - p[0]) * k, by = b[1] - p[1];
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy) * 111320;
}

const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * The posted limit (km/h) of the road you're on, or null when unknown.
 * heading < 0 means unknown direction (then only distance decides).
 */
export function speedLimitAt(p: LngLat, heading: number): number | null {
  const tx = Math.floor(p[0] / TILE), ty = Math.floor(p[1] / TILE);
  let best: { d: number; s: number } | null = null;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const key = `${tx + dx}:${ty + dy}`;
    const tile = tiles.get(key);
    const near = Math.abs(dx) + Math.abs(dy) === 0 ||
      (dx !== 0 && Math.abs(p[0] - (tx + (dx > 0 ? 1 : 0)) * TILE) < 0.004) ||
      (dy !== 0 && Math.abs(p[1] - (ty + (dy > 0 ? 1 : 0)) * TILE) < 0.004);
    if (!near) continue;
    if (!tile || (typeof tile === 'object' && 'failedAt' in tile && Date.now() - tile.failedAt > 60000)) {
      loadTile(tx + dx, ty + dy);
      continue;
    }
    if (!Array.isArray(tile)) continue;
    for (const road of tile) {
      for (let i = 0; i < road.g.length - 1; i++) {
        const a = road.g[i], b = road.g[i + 1];
        if (Math.abs(a[1] - p[1]) > 0.003 && Math.abs(b[1] - p[1]) > 0.003) continue;
        const d = toSegment(p, a, b);
        if (d > 20 || (best && d >= best.d)) continue;
        if (heading >= 0) {
          const brg = bearing(a, b);
          const diff = angleDiff(brg, heading);
          if (road.o ? diff > 50 : Math.min(diff, 180 - diff) > 50) continue;
        }
        best = { d, s: road.s };
      }
    }
  }
  return best?.s ?? null;
}
