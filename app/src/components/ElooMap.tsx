// The map: OpenStreetMap tiles, user location, route lines, incident pins.
import React, { forwardRef, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useBrandMapStyle } from '../map/brandStyle';
import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  Map,
  Marker,
  UserLocation,
  useCurrentPosition,
  type CameraRef,
} from '@maplibre/maplibre-react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import type { Incident, LatLng, Mode, Route } from '../api';
import { DEFAULT_CENTER } from '../config';
import { typeOf } from '../catalog';
import { useSettings } from '../state/settings';
import { Pin, type IconName } from '../brand/Brand';
import { brand } from '../theme';

type Props = {
  navigating: boolean;
  routes: Route[];
  selectedRouteId: string | null;
  onSelectRoute?: (id: string) => void;
  incidents: Incident[];
  onIncidentPress: (inc: Incident) => void;
  destination: LatLng | null;
  onLongPress?: (p: LatLng) => void;
  onAreaChange?: (bounds: [number, number, number, number]) => void;
  /** Latest camera view (zoom, bearing, centre) for the zoom buttons and compass. */
  onViewChange?: (v: { zoom: number; bearing: number; center: [number, number] }) => void;
  bottomInset: number;
  travelMode?: Mode;
  /** Places from Around you (restaurants, fuel…) shown as pins. */
  pois?: { id: string; lat: number; lng: number; icon: IconName; color: string }[];
  onPoiPress?: (id: string) => void;
  /** While driving: where you are on the selected route (the line behind you is hidden). */
  progress?: { index: number; point: [number, number] } | null;
  /** Live traffic on the selected route: [fromIndex, toIndex, 1 slow | 2 heavy]. */
  traffic?: [number, number, number][];
  /** Phone compass heading for the location arrow when not driving (−1 = unknown). */
  compassHeading?: number;
  /** Location permission granted: only then start the map's own location (it never retries if started without). */
  locationReady?: boolean;
};

const TRAFFIC_SLOW = '#FFC93C'; // Sun
const TRAFFIC_HEAVY = '#FF5B45'; // Pulse Coral

export const ElooMap = forwardRef<CameraRef, Props>(function ElooMap(
  { navigating, routes, selectedRouteId, onSelectRoute, incidents, onIncidentPress, destination, onLongPress, onAreaChange, onViewChange, bottomInset, pois, onPoiPress, travelMode = 'car', progress, traffic, compassHeading = -1, locationReady = true },
  cameraRef,
) {
  const { scheme, c, map3d } = useSettings();
  const mapStyle = useBrandMapStyle(scheme);

  // Route lines by mode (brand p. 27): car solid 10 px Mint with Ink casing, bike dashed 8 px, walk dotted 8 px.
  const footOrBike = travelMode === 'walk' || travelMode === 'bike';
  const dash = travelMode === 'walk' ? { 'line-dasharray': [0.1, 1.8] } : travelMode === 'bike' ? { 'line-dasharray': [1.6, 1.2] } : {};

  // While driving, the selected line starts where you are, so it shrinks behind you as you go.
  const cut = navigating && progress ? progress : null;
  const routeData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      // Selected route last so it draws on top.
      features: [...routes]
        .sort((a, b) => Number(a.id === selectedRouteId) - Number(b.id === selectedRouteId))
        .map((r) => {
          const sel = r.id === selectedRouteId;
          const coords = sel && cut ? [cut.point, ...r.geometry.coordinates.slice(cut.index + 1)] : r.geometry.coordinates;
          return {
            type: 'Feature',
            id: r.id,
            properties: { id: r.id, selected: sel },
            geometry: { type: 'LineString', coordinates: coords.length > 1 ? coords : r.geometry.coordinates.slice(-2) },
          };
        }),
    }),
    [routes, selectedRouteId, cut?.index, cut?.point[0], cut?.point[1]], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Slow (Sun) and heavy (Coral) stretches drawn over the selected route, also trimmed behind you.
  const trafficData = useMemo<GeoJSON.FeatureCollection | null>(() => {
    const sel = routes.find((r) => r.id === selectedRouteId);
    const ranges = traffic ?? sel?.traffic;
    if (!sel || !ranges?.length || footOrBike) return null;
    const coords = sel.geometry.coordinates;
    const features: GeoJSON.Feature[] = [];
    for (const [from, to, level] of ranges) {
      if (cut && to <= cut.index) continue;
      const start = cut && from <= cut.index ? cut.index + 1 : from;
      const line = [...(cut && from <= cut.index ? [cut.point] : []), ...coords.slice(start, to + 1)];
      if (line.length > 1) features.push({ type: 'Feature', properties: { level }, geometry: { type: 'LineString', coordinates: line } });
    }
    return features.length ? { type: 'FeatureCollection', features } : null;
  }, [routes, selectedRouteId, traffic, footOrBike, cut?.index, cut?.point[0], cut?.point[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hold the map until the brand style is ready (max 5 s), so the default colours never flash.
  if (!mapStyle) return <View style={[StyleSheet.absoluteFill, { backgroundColor: scheme === 'dark' ? '#10222A' : '#EEF3F1' }]} />;

  return (
    <Map
      style={StyleSheet.absoluteFill}
      mapStyle={mapStyle as any}
      logo={false}
      attribution
      attributionPosition={{ bottom: bottomInset + 8, left: 8 }}
      compass={false}
      onLongPress={(e) => onLongPress?.({ lng: e.nativeEvent.lngLat[0], lat: e.nativeEvent.lngLat[1] })}
      onRegionDidChange={(e) => {
        onAreaChange?.(e.nativeEvent.bounds);
        onViewChange?.({ zoom: e.nativeEvent.zoom, bearing: e.nativeEvent.bearing, center: e.nativeEvent.center as [number, number] });
      }}
    >
      {navigating ? (
        <Camera
          ref={cameraRef}
          trackUserLocation="course"
          zoom={17}
          pitch={map3d ? 55 : 0}
          padding={{ top: 160, bottom: bottomInset + 40, left: 0, right: 0 }}
          duration={600}
        />
      ) : (
        <Camera ref={cameraRef} initialViewState={{ center: DEFAULT_CENTER, zoom: 12 }} />
      )}

      {locationReady ? <ElooPuck navigating={navigating} compassHeading={compassHeading} /> : null}

      {routes.length > 0 && (
        <GeoJSONSource
          id="routes"
          data={routeData}
          hitbox={{ top: 12, bottom: 12, left: 12, right: 12 }}
          onPress={(e) => {
            const id = e.nativeEvent.features?.[0]?.properties?.id;
            if (id) onSelectRoute?.(String(id));
          }}
        >
          <Layer
            id="route-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round', visibility: footOrBike ? 'none' : 'visible' }}
            paint={{
              'line-color': ['case', ['get', 'selected'], c.routeCasing, c.routeAlt],
              'line-width': ['case', ['get', 'selected'], 14, 9],
            }}
          />
          <Layer
            id="route-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': ['case', ['get', 'selected'], footOrBike && scheme === 'light' ? brand.mintDeep : c.routeMain, c.routeAlt],
              'line-width': ['case', ['get', 'selected'], footOrBike ? 8 : 10, 6],
              ...dash,
            }}
          />
        </GeoJSONSource>
      )}

      {trafficData && (
        <GeoJSONSource id="traffic" data={trafficData}>
          <Layer
            id="traffic-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': ['case', ['==', ['get', 'level'], 2], TRAFFIC_HEAVY, TRAFFIC_SLOW], 'line-width': 7 }}
          />
        </GeoJSONSource>
      )}

      {incidents.map((inc) => {
        const type = typeOf(inc.type);
        return (
          <Marker key={inc.id} id={inc.id} lngLat={[inc.lng, inc.lat]} anchor="bottom" onPress={() => onIncidentPress(inc)}>
            <Pin name={type.icon} color={type.color} size={type.key === 'help' ? 44 : 38} iconColor={type.key === 'help' ? '#FFFFFF' : undefined} />
          </Marker>
        );
      })}

      {!navigating &&
        pois?.map((p) => (
          <Marker key={'poi-' + p.id} id={'poi-' + p.id} lngLat={[p.lng, p.lat]} anchor="bottom" onPress={() => onPoiPress?.(p.id)}>
            <Pin name={p.icon} color={p.color} size={34} />
          </Marker>
        ))}

      {destination && (
        <Marker id="destination" lngLat={[destination.lng, destination.lat]} anchor="center">
          <DestinationPin />
        </Marker>
      )}
    </Map>
  );
});

/** A soft round light: strongest in the middle, fading to nothing at the edge. */
function Glow({ size, color, opacity = 0.55 }: { size: number; color: string; opacity?: number }) {
  return (
    <Svg width={size} height={size} style={{ position: 'absolute' }} pointerEvents="none">
      <Defs>
        <RadialGradient id="g" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={size / 2} fill="url(#g)" />
    </Svg>
  );
}

/** Destination: a big, clear violet pin standing on a small glowing spot. */
export function DestinationPin() {
  // 96 × 160 box; the exact spot is the centre (48, 80), where the glow sits on the ground.
  return (
    <View style={{ width: 96, height: 160 }} pointerEvents="box-none">
      <View style={{ position: 'absolute', top: 32, left: 0, width: 96, height: 96, alignItems: 'center', justifyContent: 'center' }}>
        <Glow size={96} color={brand.violet} opacity={0.6} />
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: brand.violet, borderWidth: 2, borderColor: '#FFFFFF' }} />
      </View>
      <View style={{ position: 'absolute', top: 16, left: 23, alignItems: 'center' }}>
        <Pin name="place" color={brand.violet} iconColor="#FFFFFF" size={50} />
        <View style={{ width: 4, height: 14, backgroundColor: brand.violet, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }} />
      </View>
    </View>
  );
}

/**
 * Your location: a violet arrow (or dot when the direction is unknown) with a soft light around it,
 * drawn by the map itself so it moves smoothly. Driving: points the way you're moving (GPS course).
 * Otherwise: points where the phone faces (compass).
 */
export function ElooPuck({ navigating, compassHeading }: { navigating: boolean; compassHeading: number }) {
  const pos = useCurrentPosition({});
  const course = pos?.coords.heading;
  const moving = (pos?.coords.speed ?? 0) > 1.5;
  const heading = navigating && moving && course != null && course >= 0 ? course : compassHeading >= 0 ? compassHeading : navigating && course != null && course >= 0 ? course : -1;
  return (
    <>
      <Images images={{ 'eloo-arrow': require('../../assets/map/user-arrow.png'), 'eloo-dot': require('../../assets/map/user-dot.png') }} />
      <UserLocation animated>
        {/* the light */}
        <Layer
          type="circle"
          id="eloo-puck-glow"
          source="mlrn-user-location"
          paint={{ 'circle-radius': navigating ? 34 : 28, 'circle-color': brand.violet, 'circle-opacity': 0.28, 'circle-blur': 1, 'circle-pitch-alignment': 'map' }}
        />
        <Layer
          type="circle"
          id="eloo-puck-core-glow"
          source="mlrn-user-location"
          paint={{ 'circle-radius': 16, 'circle-color': brand.violet, 'circle-opacity': 0.35, 'circle-blur': 0.6, 'circle-pitch-alignment': 'map' }}
        />
        <Layer
          type="symbol"
          id="eloo-puck"
          source="mlrn-user-location"
          layout={{
            'icon-image': heading >= 0 ? 'eloo-arrow' : 'eloo-dot',
            'icon-size': navigating ? 1.15 : 0.9,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-rotate': heading >= 0 ? heading : 0,
          }}
        />
      </UserLocation>
    </>
  );
}
