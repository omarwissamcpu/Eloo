// The map: OpenStreetMap tiles, user location, route lines, incident pins.
import React, { forwardRef, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useBrandMapStyle } from '../map/brandStyle';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  NativeUserLocation,
  type CameraRef,
} from '@maplibre/maplibre-react-native';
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
};

export const ElooMap = forwardRef<CameraRef, Props>(function ElooMap(
  { navigating, routes, selectedRouteId, onSelectRoute, incidents, onIncidentPress, destination, onLongPress, onAreaChange, onViewChange, bottomInset, pois, onPoiPress, travelMode = 'car' },
  cameraRef,
) {
  const { scheme, c, map3d } = useSettings();
  const mapStyle = useBrandMapStyle(scheme);

  // Route lines by mode (brand p. 27): car solid 10 px Mint with Ink casing, bike dashed 8 px, walk dotted 8 px.
  const footOrBike = travelMode === 'walk' || travelMode === 'bike';
  const dash = travelMode === 'walk' ? { 'line-dasharray': [0.1, 1.8] } : travelMode === 'bike' ? { 'line-dasharray': [1.6, 1.2] } : {};

  const routeData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      // Selected route last so it draws on top.
      features: [...routes]
        .sort((a, b) => Number(a.id === selectedRouteId) - Number(b.id === selectedRouteId))
        .map((r) => ({
          type: 'Feature',
          id: r.id,
          properties: { id: r.id, selected: r.id === selectedRouteId },
          geometry: r.geometry,
        })),
    }),
    [routes, selectedRouteId],
  );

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

      <NativeUserLocation mode={navigating ? 'course' : 'heading'} />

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
        <Marker id="destination" lngLat={[destination.lng, destination.lat]} anchor="bottom">
          <Pin name="place" color={brand.violet} iconColor="#FFFFFF" size={40} />
        </Marker>
      )}
    </Map>
  );
});
