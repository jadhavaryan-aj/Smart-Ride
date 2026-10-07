import { ExternalLink, Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { campusConfig } from '@/config/campus';
import {
  clampZoom,
  fitView,
  panView,
  toLatLng,
  toScreen,
  type MapViewState,
  type Pixel,
  type Size,
} from '@/lib/webMercator';
import type { LatLng } from '@/types/domain';
import { cn } from '@/utils/cn';
import type { MapViewProps, MarkerKind } from './MockMap';

/**
 * Google Maps for the views the keyless embed cannot draw — tap-to-pick, many markers, heat cells — still
 * with no API key: Google's own map is the base layer (an iframe whose centre and zoom we choose) and our
 * markers, routes and tap handling are laid over it using the same web-mercator projection Google uses.
 *
 * The iframe is not interactive (we cannot read what a person does inside it), so panning and zooming are
 * ours: drag, the +/− buttons, or the keyboard. Each change loads a fresh Google map at the new view; the
 * previous one stays in place, transformed to match, until the new one has drawn — so there is no blank flash.
 * With a Maps JavaScript API key the app uses `GoogleMap` instead, which is fully interactive.
 */

/** The embed's own "Open in Maps" card sits in this top strip; it is cropped away (our link replaces it). */
const TOP_CROP = 56;
/** Give the new base map time to paint its tiles before the old one is dropped. */
const SETTLE_MS = 1400;
const DRAG_THRESHOLD = 4;

const MARKER_COLORS: Record<MarkerKind, string> = {
  origin: '#0D6B52',
  stop: '#334048',
  pickup: '#17a678',
  destination: '#FFB020',
  me: '#2563eb',
};
const ROUTE_COLORS = { primary: '#0D6B52', muted: '#7A8A92', accent: '#F59E0B' } as const;
const LABEL_PRIORITY: Record<MarkerKind, number> = { destination: 0, me: 1, pickup: 1, origin: 2, stop: 3 };

interface Layer {
  id: number;
  view: MapViewState;
}

const mapUrl = (view: MapViewState) => `https://www.google.com/maps?ll=${view.lat.toFixed(6)},${view.lng.toFixed(6)}&z=${view.zoom}&output=embed&hl=en`;
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Where a layer's iframe must sit, given the map is now showing `view`, so old tiles stay under the right places. */
function layerStyle(layer: Layer, view: MapViewState, anchor: Pixel): CSSProperties {
  const scale = 2 ** (view.zoom - layer.view.zoom);
  const at = toScreen(layer.view, view, anchor);
  return { transform: `translate(${at.x - anchor.x}px, ${at.y - anchor.y}px) scale(${scale})`, transformOrigin: '50% 50%' };
}

/** Greedy label placement: nearer-to-the-point-of-interest labels win, the rest keep just their dot. */
function placeLabels(items: Array<{ id: string; x: number; y: number; label?: string; kind: MarkerKind }>): Set<string> {
  const shown = new Set<string>();
  const taken: Array<{ l: number; r: number; t: number; b: number }> = [];
  [...items]
    .filter((item) => item.label)
    .sort((a, b) => LABEL_PRIORITY[a.kind] - LABEL_PRIORITY[b.kind])
    .forEach((item) => {
      const width = Math.min(150, item.label!.length * 6.4 + 18);
      const box = { l: item.x - width / 2, r: item.x + width / 2, t: item.y - 40, b: item.y - 16 };
      if (taken.some((other) => box.l < other.r && box.r > other.l && box.t < other.b && box.b > other.t)) return;
      taken.push(box);
      shown.add(item.id);
    });
  return shown;
}

export default function GoogleOverlayMap({ markers = [], routes = [], driver, density = [], fitPoints, onPick, className, ariaLabel, padding = 56 }: MapViewProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [manual, setManual] = useState<{ key: string; view: MapViewState } | null>(null);
  const [drag, setDrag] = useState<Pixel>({ x: 0, y: 0 });
  const [layers, setLayers] = useState<Layer[]>([]);
  const nextLayer = useRef(1);
  const gesture = useRef<{ pointer: number; startX: number; startY: number; moved: boolean } | null>(null);

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const measure = () => setSize({ w: Math.round(element.clientWidth), h: Math.round(element.clientHeight) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const anchor = useMemo<Pixel | null>(() => (size ? { x: size.w / 2, y: size.h / 2 - TOP_CROP / 2 } : null), [size]);

  // Everything that should be in view when nobody has moved the map yet.
  const fitList = useMemo<LatLng[]>(() => {
    if (fitPoints?.length) return fitPoints;
    return [...markers.map((m) => m.position), ...routes.flatMap((r) => r.points), ...density.map((c) => ({ lat: c.lat, lng: c.lng })), ...(driver ? [driver.position] : [])];
  }, [fitPoints, markers, routes, density, driver]);
  const fitKey = JSON.stringify([fitList.map((p) => [round5(p.lat), round5(p.lng)]), padding]);

  const auto = useMemo(
    () => (size && anchor ? fitView(fitList, size, anchor, { padding, fallback: campusConfig.collegeLocation }) : null),
    // `fitKey` stands for `fitList`'s contents; a new array with the same points must not reset the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [size, anchor, fitKey],
  );
  // A view the person chose holds only until what the map is *about* changes.
  const view = manual && manual.key === fitKey ? manual.view : auto;

  // Each new view loads a fresh Google map; older ones are kept (aligned) until the newest has painted.
  const viewKey = view ? `${view.lat.toFixed(5)},${view.lng.toFixed(5)},${view.zoom}` : '';
  const latestView = useRef(view);
  latestView.current = view;
  useEffect(() => {
    const next = latestView.current;
    if (!next) return;
    setLayers((previous) => [{ id: nextLayer.current++, view: next }, ...previous].slice(0, 3));
  }, [viewKey]);

  const move = (next: MapViewState) => setManual({ key: fitKey, view: next });
  const zoomBy = (delta: number) => {
    if (!view) return;
    const zoom = clampZoom(view.zoom + delta);
    if (zoom === view.zoom) return;
    // When choosing a place, zooming is about refining the pin just dropped, so keep it in frame.
    const pin = onPick ? markers[markers.length - 1]?.position : undefined;
    move({ lat: pin?.lat ?? view.lat, lng: pin?.lng ?? view.lng, zoom });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pointer: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (!g.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) g.moved = true;
    if (g.moved) setDrag({ x: dx, y: dy });
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || !view || !anchor) return;
    if (g.moved) {
      move(panView(view, drag.x, drag.y));
      setDrag({ x: 0, y: 0 });
      return;
    }
    const box = wrap.current?.getBoundingClientRect();
    if (onPick && box) onPick(toLatLng({ x: event.clientX - box.left, y: event.clientY - box.top }, view, anchor));
  };
  const onPointerCancel = () => {
    gesture.current = null;
    setDrag({ x: 0, y: 0 });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!view || !size || !anchor) return;
    const step = 0.25;
    const arrows: Record<string, Pixel> = {
      ArrowLeft: { x: size.w * step, y: 0 },
      ArrowRight: { x: -size.w * step, y: 0 },
      ArrowUp: { x: 0, y: size.h * step },
      ArrowDown: { x: 0, y: -size.h * step },
    };
    const pan = arrows[event.key];
    if (pan) {
      event.preventDefault();
      move(panView(view, pan.x, pan.y));
    } else if (event.key === '+' || event.key === '=') zoomBy(1);
    else if (event.key === '-' || event.key === '_') zoomBy(-1);
    else if (event.key === 'Enter' && onPick) {
      event.preventDefault();
      onPick({ lat: view.lat, lng: view.lng });
    }
  };

  const placed = useMemo(() => {
    if (!view || !anchor) return [];
    return markers.map((marker) => ({ marker, ...toScreen(marker.position, view, anchor) }));
  }, [markers, view, anchor]);
  const labelled = useMemo(() => placeLabels(placed.map(({ marker, x, y }) => ({ id: marker.id, x, y, label: marker.label, kind: marker.kind }))), [placed]);
  const maxDensity = Math.max(1, ...density.map((cell) => cell.count));

  const sorted = [...layers].sort((a, b) => b.id - a.id); // newest first = lowest in the stack
  const openInGoogle = view ? `https://www.google.com/maps/@${view.lat.toFixed(5)},${view.lng.toFixed(5)},${view.zoom}z` : 'https://www.google.com/maps';

  return (
    <div
      ref={wrap}
      role="application"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={cn('relative h-full w-full select-none overflow-hidden bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
    >
      {view && anchor && size && (
        <>
          <div className="absolute inset-0" style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>
            {sorted.map((layer) => (
              <iframe
                key={layer.id}
                title={`${ariaLabel} (Google Maps)`}
                src={mapUrl(layer.view)}
                tabIndex={-1}
                aria-hidden="true"
                referrerPolicy="no-referrer-when-downgrade"
                onLoad={() => window.setTimeout(() => setLayers((previous) => previous.filter((l) => l.id >= layer.id)), SETTLE_MS)}
                className="pointer-events-none absolute left-0 border-0 bg-muted"
                style={{ top: -TOP_CROP, width: '100%', height: size.h + TOP_CROP, ...layerStyle(layer, view, anchor) }}
              />
            ))}

            <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
              {density.map((cell) => {
                const a = toScreen({ lat: cell.lat + 0.005, lng: cell.lng - 0.005 }, view, anchor);
                const b = toScreen({ lat: cell.lat - 0.005, lng: cell.lng + 0.005 }, view, anchor);
                return (
                  <rect
                    key={`${cell.lat}:${cell.lng}`}
                    x={a.x}
                    y={a.y}
                    width={b.x - a.x}
                    height={b.y - a.y}
                    fill="#0D6B52"
                    fillOpacity={0.2 + 0.5 * (cell.count / maxDensity)}
                    stroke="#0D6B52"
                    strokeOpacity={0.4}
                  />
                );
              })}
              {routes.map((route) => {
                const line = route.points.map((p) => toScreen(p, view, anchor)).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                const color = ROUTE_COLORS[route.tone ?? 'primary'];
                return (
                  <g key={route.id} fill="none" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points={line} stroke="#ffffff" strokeWidth={route.tone === 'muted' ? 7 : 9} strokeOpacity={0.9} />
                    <polyline points={line} stroke={color} strokeWidth={route.tone === 'muted' ? 4 : 6} strokeDasharray={route.dashed ? '1 11' : undefined} />
                  </g>
                );
              })}
            </svg>

            {placed.map(({ marker, x, y }) => (
              <div key={marker.id} className="pointer-events-none absolute flex flex-col items-center" style={{ left: x, top: y, transform: 'translate(-50%, -100%)' }}>
                {labelled.has(marker.id) && (
                  <span className="mb-1 max-w-[150px] truncate whitespace-nowrap rounded-full bg-white px-2 py-[3px] text-[11px] font-semibold leading-none text-ink-900 shadow-[0_1px_4px_rgba(12,26,36,.28)]">
                    {marker.label}
                  </span>
                )}
                <span
                  className="block translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_2px_6px_rgba(12,26,36,.38)]"
                  style={{ width: marker.kind === 'destination' ? 22 : 18, height: marker.kind === 'destination' ? 22 : 18, background: MARKER_COLORS[marker.kind] }}
                  title={marker.label}
                />
              </div>
            ))}

            {driver &&
              (() => {
                const at = toScreen(driver.position, view, anchor);
                return (
                  <div className="pointer-events-none absolute flex size-[30px] items-center justify-center rounded-full border-[3px] border-white bg-ink-900 shadow-[0_3px_10px_rgba(12,26,36,.45)]" style={{ left: at.x, top: at.y, transform: 'translate(-50%, -50%)' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="#fff" aria-hidden="true" style={{ transform: `rotate(${driver.heading}deg)` }}>
                      <path d="M12 2 4.5 20.3 12 17l7.5 3.3z" />
                    </svg>
                  </div>
                );
              })()}
          </div>

          {/* The gesture surface: sits above the (non-interactive) Google map and our overlay. */}
          <div
            className="absolute inset-0"
            style={{ cursor: onPick ? 'crosshair' : drag.x || drag.y ? 'grabbing' : 'grab', touchAction: onPick ? 'none' : 'pan-y' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          />

          <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border bg-white shadow-md">
            <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1)} className="flex size-9 items-center justify-center text-ink-900 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Plus className="size-4" aria-hidden="true" />
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => zoomBy(-1)} className="flex size-9 items-center justify-center border-t text-ink-900 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Minus className="size-4" aria-hidden="true" />
            </button>
          </div>
          <a
            href={openInGoogle}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1a73e8] shadow-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open in Google Maps <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </>
      )}
    </div>
  );
}
