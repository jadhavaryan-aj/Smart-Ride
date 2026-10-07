import { useEffect, useRef } from 'react';
import type { LatLng } from '@/types/domain';
import { cn } from '@/utils/cn';
import type { MapViewProps } from './MockMap';

/**
 * Mapbox GL renderer. mapbox-gl is loaded from Mapbox's CDN on demand (never bundled), only when
 * VITE_MAP_PROVIDER=mapbox and a public token is configured. Any failure reports back so the
 * caller can fall back to the offline map.
 */

interface MapboxMapInstance {
  on(event: 'load', handler: () => void): void;
  on(event: 'click', handler: (event: { lngLat: { lat: number; lng: number } }) => void): void;
  addSource(id: string, source: unknown): void;
  addLayer(layer: unknown): void;
  fitBounds(bounds: unknown, options: { padding: number; duration: number; maxZoom: number }): void;
  remove(): void;
}

interface MapboxMarkerInstance {
  setLngLat(lngLat: [number, number]): MapboxMarkerInstance;
  addTo(map: MapboxMapInstance): MapboxMarkerInstance;
  remove(): void;
}

interface MapboxBoundsInstance {
  extend(lngLat: [number, number]): MapboxBoundsInstance;
}

interface MapboxGL {
  accessToken: string;
  Map: new (options: { container: HTMLElement; style: string; center: [number, number]; zoom: number; attributionControl?: boolean }) => MapboxMapInstance;
  Marker: new (options: { element: HTMLElement }) => MapboxMarkerInstance;
  LngLatBounds: new () => MapboxBoundsInstance;
}

declare global {
  interface Window {
    mapboxgl?: MapboxGL;
  }
}

const SCRIPT_URL = 'https://api.mapbox.com/mapbox-gl-js/v3.9.1/mapbox-gl.js';
const STYLE_URL = 'https://api.mapbox.com/mapbox-gl-js/v3.9.1/mapbox-gl.css';
let loader: Promise<MapboxGL> | null = null;

function loadMapbox(): Promise<MapboxGL> {
  if (window.mapboxgl) return Promise.resolve(window.mapboxgl);
  loader ??= new Promise<MapboxGL>((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = STYLE_URL;
    document.head.appendChild(link);
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.mapboxgl ? resolve(window.mapboxgl) : reject(new Error('mapbox-gl missing')));
    script.onerror = () => reject(new Error('mapbox-gl failed to load'));
    document.head.appendChild(script);
  });
  return loader;
}

const MARKER_COLORS: Record<string, string> = {
  origin: '#0D6B52',
  stop: '#334048',
  pickup: '#17a678',
  destination: '#FFB020',
  me: '#2563eb',
};

const ROUTE_COLORS = { primary: '#0D6B52', muted: '#7A8A92', accent: '#F59E0B' } as const;

interface Props extends MapViewProps {
  token: string;
  onFailure: () => void;
}

export default function MapboxMap({ token, onFailure, markers = [], routes = [], driver, fitPoints, onPick, className, ariaLabel }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const signature = JSON.stringify({ markers, routes: routes.map((r) => [r.id, r.points.length]), driver, fitPoints });

  useEffect(() => {
    let cancelled = false;
    let map: MapboxMapInstance | null = null;
    const created: MapboxMarkerInstance[] = [];

    loadMapbox()
      .then((mapboxgl) => {
        if (cancelled || !container.current) return;
        mapboxgl.accessToken = token;
        const all: LatLng[] = fitPoints?.length ? fitPoints : [...markers.map((m) => m.position), ...routes.flatMap((r) => r.points), ...(driver ? [driver.position] : [])];
        const first = all[0] ?? { lat: 17.54, lng: 78.38 };
        map = new mapboxgl.Map({ container: container.current, style: 'mapbox://styles/mapbox/light-v11', center: [first.lng, first.lat], zoom: 11 });
        map.on('load', () => {
          if (!map || cancelled) return;
          routes.forEach((route) => {
            map!.addSource(`route-${route.id}`, {
              type: 'geojson',
              data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.points.map((p) => [p.lng, p.lat]) } },
            });
            map!.addLayer({
              id: `route-${route.id}`,
              type: 'line',
              source: `route-${route.id}`,
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: { 'line-color': ROUTE_COLORS[route.tone ?? 'primary'], 'line-width': 5, ...(route.dashed ? { 'line-dasharray': [0.5, 2] } : {}) },
            });
          });
          const bounds = new mapboxgl.LngLatBounds();
          all.forEach((p) => bounds.extend([p.lng, p.lat]));
          if (all.length > 1) map.fitBounds(bounds, { padding: 56, duration: 0, maxZoom: 15 });
        });
        map.on('click', (event) => pickRef.current?.({ lat: event.lngLat.lat, lng: event.lngLat.lng }));

        const addMarker = (position: LatLng, color: string, size = 18) => {
          const element = document.createElement('div');
          element.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 2px 6px rgba(12,26,36,.35)`;
          created.push(new mapboxgl.Marker({ element }).setLngLat([position.lng, position.lat]).addTo(map!));
        };
        markers.forEach((marker) => addMarker(marker.position, MARKER_COLORS[marker.kind] ?? '#334048'));
        if (driver) addMarker(driver.position, '#0c1a24', 24);
      })
      .catch(() => {
        if (!cancelled) onFailure();
      });

    return () => {
      cancelled = true;
      created.forEach((marker) => marker.remove());
      map?.remove();
    };
    // `signature` captures every input that should rebuild the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, token]);

  return <div ref={container} role="img" aria-label={ariaLabel} className={cn('h-full w-full', className)} />;
}
