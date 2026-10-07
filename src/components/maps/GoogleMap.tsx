import { useEffect, useRef, useState } from 'react';
import { campusConfig } from '@/config/campus';
import { loadGoogleMaps, onGoogleAuthFailure, roadRoute } from '@/lib/maps/google';
import type { LatLng } from '@/types/domain';
import { cn } from '@/utils/cn';
import type { MapRoute, MapViewProps, MarkerKind } from './MockMap';

/**
 * Real Google Maps (Maps JavaScript API). Draws the same things as the offline map — stop markers,
 * routes, the live driver, the anonymised density cells — on Google's tiles, with routes snapped to real
 * roads via the Directions service (straight lines until/unless that responds). Reports back through
 * `onFailure` when the key is rejected or the script cannot load so the caller can fall back.
 */

const MARKER_COLORS: Record<MarkerKind, string> = {
  origin: '#0D6B52',
  stop: '#334048',
  pickup: '#17a678',
  destination: '#FFB020',
  me: '#2563eb',
};

const ROUTE_COLORS = { primary: '#0D6B52', muted: '#7A8A92', accent: '#F59E0B' } as const;

/** How long to wait for a road route before drawing straight segments in the meantime. */
const ROAD_WAIT_MS = 700;
const PULSE_PERIOD_MS = 4800;

interface Props extends MapViewProps {
  apiKey: string;
  mapId: string;
  onFailure: () => void;
}

const literal = (p: LatLng): google.maps.LatLngLiteral => ({ lat: p.lat, lng: p.lng });

/** Tear-down must never throw: after Google rejects a key its overlays are half-built and choke on removal. */
function safely(action: () => void): void {
  try {
    action();
  } catch {
    // the map is already gone
  }
}

function markerElement(kind: MarkerKind, label: string | undefined): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;transform:translateY(8px)';
  if (label) {
    const chip = document.createElement('span');
    chip.textContent = label; // textContent, never innerHTML: labels can contain member-supplied place names
    chip.style.cssText =
      'font:600 11px/1 Inter,system-ui,sans-serif;color:#0c1a24;background:#fff;padding:3px 7px;border-radius:999px;box-shadow:0 1px 4px rgba(12,26,36,.28);white-space:nowrap;max-width:150px;overflow:hidden;text-overflow:ellipsis';
    root.appendChild(chip);
  }
  const dot = document.createElement('span');
  const size = kind === 'destination' ? 22 : 18;
  dot.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${MARKER_COLORS[kind]};border:3px solid #fff;box-shadow:0 2px 6px rgba(12,26,36,.38)`;
  root.appendChild(dot);
  return root;
}

function driverElement(heading: number, label: string | undefined): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;transform:translateY(12px)';
  if (label) {
    const chip = document.createElement('span');
    chip.textContent = label;
    chip.style.cssText = 'font:600 11px/1 Inter,system-ui,sans-serif;color:#fff;background:#0c1a24;padding:3px 7px;border-radius:999px;white-space:nowrap';
    root.appendChild(chip);
  }
  const disc = document.createElement('span');
  disc.style.cssText =
    'width:30px;height:30px;border-radius:50%;background:#0c1a24;border:3px solid #fff;box-shadow:0 3px 10px rgba(12,26,36,.45);display:flex;align-items:center;justify-content:center';
  disc.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M12 2 4.5 20.3 12 17l7.5 3.3z"/></svg>';
  (disc.firstElementChild as SVGElement).style.transform = `rotate(${heading}deg)`;
  root.appendChild(disc);
  return root;
}

export default function GoogleMap({ apiKey, mapId, onFailure, markers = [], routes = [], driver, density = [], fitPoints, onPick, travelPulse, className, ariaLabel }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const failureRef = useRef(onFailure);
  failureRef.current = onFailure;
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const driverMarker = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);

  const signature = JSON.stringify({
    markers,
    routes: routes.map((r) => [r.id, r.tone, r.dashed, r.animate, r.points.map((p) => [p.lat, p.lng])]),
    density,
    fitPoints,
    travelPulse,
  });

  /* 1 — create the map once. */
  useEffect(() => {
    let cancelled = false;
    let instance: google.maps.Map | null = null;
    const stopListening = onGoogleAuthFailure(() => failureRef.current());

    (async () => {
      await loadGoogleMaps(apiKey);
      const { Map } = (await google.maps.importLibrary('maps')) as google.maps.MapsLibrary;
      await google.maps.importLibrary('marker');
      if (cancelled || !container.current) return;
      instance = new Map(container.current, {
        mapId,
        center: literal(campusConfig.collegeLocation),
        zoom: 12,
        disableDefaultUI: true,
        zoomControl: true,
        fullscreenControl: true,
        clickableIcons: false,
        // Two-finger / ctrl+scroll, so the map never hijacks page scrolling on a phone.
        gestureHandling: 'cooperative',
        draggableCursor: pickRef.current ? 'crosshair' : undefined,
      });
      instance.addListener('click', (event: google.maps.MapMouseEvent) => {
        if (event.latLng) pickRef.current?.({ lat: event.latLng.lat(), lng: event.latLng.lng() });
      });
      setMap(instance);
    })().catch(() => {
      if (!cancelled) failureRef.current();
    });

    return () => {
      cancelled = true;
      stopListening();
      const created = instance;
      if (created) safely(() => google.maps.event.clearInstanceListeners(created));
    };
  }, [apiKey, mapId]);

  /* 2 — (re)draw markers, routes and density whenever their inputs change. */
  useEffect(() => {
    if (!map) return;
    let cancelled = false;
    const disposers: Array<() => void> = [];
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    try {
      markers.forEach((marker) => {
        const advanced = new google.maps.marker.AdvancedMarkerElement({
          map,
          position: literal(marker.position),
          content: markerElement(marker.kind, marker.label),
          title: marker.label,
          zIndex: marker.kind === 'destination' ? 30 : marker.kind === 'me' ? 25 : 20,
        });
        disposers.push(() => {
          advanced.map = null;
        });
      });

      const maxDensity = Math.max(1, ...density.map((cell) => cell.count));
      density.forEach((cell) => {
        const half = 0.005;
        const rectangle = new google.maps.Rectangle({
          map,
          bounds: { north: cell.lat + half, south: cell.lat - half, east: cell.lng + half, west: cell.lng - half },
          strokeColor: '#0D6B52',
          strokeOpacity: 0.35,
          strokeWeight: 1,
          fillColor: '#0D6B52',
          fillOpacity: 0.18 + 0.5 * (cell.count / maxDensity),
          clickable: false,
          zIndex: 5,
        });
        disposers.push(() => rectangle.setMap(null));
      });

      const drawRoute = (route: MapRoute, path: LatLng[]): google.maps.Polyline => {
        const color = ROUTE_COLORS[route.tone ?? 'primary'];
        const dash: google.maps.IconSequence = { icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: color, scale: 3 }, offset: '0', repeat: '14px' };
        const polyline = new google.maps.Polyline({
          map,
          path: path.map(literal),
          geodesic: false,
          strokeColor: color,
          strokeOpacity: route.dashed ? 0 : route.tone === 'muted' ? 0.75 : 0.95,
          strokeWeight: route.tone === 'muted' ? 4 : 6,
          icons: route.dashed ? [dash] : undefined,
          zIndex: route.tone === 'muted' ? 8 : 10,
        });
        disposers.push(() => polyline.setMap(null));
        return polyline;
      };

      routes.forEach((route) => {
        if (route.points.length < 2) return;
        let polyline: google.maps.Polyline | null = null;
        let frame = 0;

        const startPulse = (line: google.maps.Polyline) => {
          if (!travelPulse || !route.animate || reduceMotion) return;
          const color = ROUTE_COLORS[route.tone ?? 'primary'];
          const begin = performance.now();
          const tick = (now: number) => {
            const progress = ((now - begin) % PULSE_PERIOD_MS) / PULSE_PERIOD_MS;
            line.set('icons', [
              { icon: { path: google.maps.SymbolPath.CIRCLE, scale: 7, fillColor: '#ffffff', fillOpacity: 1, strokeColor: color, strokeWeight: 3 }, offset: `${(progress * 100).toFixed(1)}%` },
            ]);
            frame = requestAnimationFrame(tick);
          };
          frame = requestAnimationFrame(tick);
        };

        // Real roads when Google can supply them; the stops joined by straight lines if it is slow or unavailable.
        const straightTimer = setTimeout(() => {
          if (cancelled || polyline) return;
          polyline = drawRoute(route, route.points);
          startPulse(polyline);
        }, ROAD_WAIT_MS);

        void roadRoute(apiKey, route.points).then((road) => {
          if (cancelled) return;
          clearTimeout(straightTimer);
          if (polyline) {
            if (road) polyline.setPath(road.path.map(literal));
            return;
          }
          polyline = drawRoute(route, road?.path ?? route.points);
          startPulse(polyline);
        });

        disposers.push(() => {
          clearTimeout(straightTimer);
          cancelAnimationFrame(frame);
        });
      });

      // Fit everything that matters into view.
      const points: LatLng[] = fitPoints?.length
        ? fitPoints
        : [...markers.map((m) => m.position), ...routes.flatMap((r) => r.points), ...density.map((c) => ({ lat: c.lat, lng: c.lng }))];
      if (points.length > 1) {
        const bounds = new google.maps.LatLngBounds();
        points.forEach((p) => bounds.extend(literal(p)));
        map.fitBounds(bounds, 56);
        google.maps.event.addListenerOnce(map, 'idle', () => {
          if (!cancelled && (map.getZoom() ?? 0) > 16) map.setZoom(16);
        });
      } else if (points.length === 1) {
        map.setCenter(literal(points[0]!));
        map.setZoom(15);
      }

    } catch {
      // Google throws from here when it has rejected the key mid-draw; undo and let the caller fall back.
      disposers.forEach(safely);
      failureRef.current();
      return;
    }

    return () => {
      cancelled = true;
      disposers.forEach(safely);
    };
    // `signature` captures every input that should redraw the overlays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, signature, apiKey]);

  /* 3 — the live driver moves without redrawing anything else. */
  const driverLat = driver?.position.lat;
  const driverLng = driver?.position.lng;
  const driverHeading = driver?.heading ?? 0;
  const driverLabel = driver?.label;
  useEffect(() => {
    if (!map) return;
    if (driverLat === undefined || driverLng === undefined) {
      const stale = driverMarker.current;
      if (stale) safely(() => (stale.map = null));
      driverMarker.current = null;
      return;
    }
    try {
      const content = driverElement(driverHeading, driverLabel);
      if (driverMarker.current) {
        driverMarker.current.position = { lat: driverLat, lng: driverLng };
        driverMarker.current.content = content;
      } else {
        driverMarker.current = new google.maps.marker.AdvancedMarkerElement({ map, position: { lat: driverLat, lng: driverLng }, content, title: driverLabel ?? 'Driver', zIndex: 40 });
      }
    } catch {
      failureRef.current();
    }
  }, [map, driverLat, driverLng, driverHeading, driverLabel]);

  useEffect(
    () => () => {
      const stale = driverMarker.current;
      if (stale) safely(() => (stale.map = null));
      driverMarker.current = null;
    },
    [],
  );

  return <div ref={container} role="region" aria-label={ariaLabel} className={cn('h-full w-full bg-muted', className)} />;
}
