import { motion, useReducedMotion } from 'motion/react';
import { useId, useMemo, useRef, type MouseEvent } from 'react';
import { KNOWN_PLACES } from '@/config/places';
import { boundsOf, createProjector, haversineMeters, type Bounds, type Projector } from '@/lib/geo';
import type { DensityCell, LatLng } from '@/types/domain';
import { cn } from '@/utils/cn';

export type MarkerKind = 'origin' | 'stop' | 'destination' | 'pickup' | 'me';

export interface MapMarker {
  id: string;
  position: LatLng;
  label?: string;
  kind: MarkerKind;
}

export interface MapRoute {
  id: string;
  points: LatLng[];
  tone?: 'primary' | 'muted' | 'accent';
  dashed?: boolean;
  /** Draw the line on and send a pulse along it. */
  animate?: boolean;
}

export interface MapDriver {
  position: LatLng;
  heading: number;
  label?: string;
}

export interface MapViewProps {
  markers?: MapMarker[];
  routes?: MapRoute[];
  driver?: MapDriver | null;
  density?: DensityCell[];
  /** Points that must be inside the viewport (defaults to markers + routes). */
  fitPoints?: LatLng[];
  onPick?: (point: LatLng) => void;
  className?: string;
  ariaLabel: string;
  showLandmarks?: boolean;
  padding?: number;
  /** Looping pulse travelling along animated routes. */
  travelPulse?: boolean;
  /**
   * Which of several routes matters most. Renderers that can show every route emphasise this one (and
   * fit to it); the keyless Google embed, which can only draw a single route, shows exactly this one.
   */
  focusRouteId?: string;
}

const WIDTH = 800;
const HEIGHT = 500;

const ROUTE_COLORS = { primary: '#0D6B52', muted: '#7A8A92', accent: '#F59E0B' } as const;

/** Catmull–Rom spline through projected points, as an SVG cubic path. Gives routes a road-like curve. */
function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M${points[0]!.x},${points[0]!.y}`;
  const path = [`M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path.push(`C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`);
  }
  return path.join(' ');
}

function niceScale(pixelsPerMeter: number): { meters: number; pixels: number; label: string } {
  const candidates = [100, 200, 500, 1000, 2000, 5000, 10_000];
  const chosen = candidates.find((m) => m * pixelsPerMeter >= 70) ?? 10_000;
  return { meters: chosen, pixels: chosen * pixelsPerMeter, label: chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m` };
}

function padBounds(bounds: Bounds, fraction: number): Bounds {
  const latPad = Math.max((bounds.maxLat - bounds.minLat) * fraction, 0.004);
  const lngPad = Math.max((bounds.maxLng - bounds.minLng) * fraction, 0.004);
  return { minLat: bounds.minLat - latPad, maxLat: bounds.maxLat + latPad, minLng: bounds.minLng - lngPad, maxLng: bounds.maxLng + lngPad };
}

interface Labelled {
  marker: MapMarker;
  x: number;
  y: number;
}

/** Place each label in the first of several slots that does not collide with earlier labels. */
function layoutLabels(items: Labelled[]): Map<string, { x: number; y: number; anchor: 'start' | 'end'; width: number }> {
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  const result = new Map<string, { x: number; y: number; anchor: 'start' | 'end'; width: number }>();
  const slots: Array<{ dx: number; dy: number; anchor: 'start' | 'end' }> = [
    { dx: 14, dy: -14, anchor: 'start' },
    { dx: -14, dy: -14, anchor: 'end' },
    { dx: 14, dy: 24, anchor: 'start' },
    { dx: -14, dy: 24, anchor: 'end' },
    { dx: 14, dy: 5, anchor: 'start' },
    { dx: -14, dy: 5, anchor: 'end' },
  ];
  for (const item of items) {
    const text = item.marker.label ?? '';
    const width = Math.min(190, text.length * 6.6 + 18);
    for (const slot of slots) {
      const x = item.x + slot.dx;
      const y = item.y + slot.dy;
      const left = slot.anchor === 'start' ? x : x - width;
      const rect = { x: left, y: y - 15, w: width, h: 22 };
      const inside = rect.x > 6 && rect.x + rect.w < WIDTH - 6 && rect.y > 6 && rect.y + rect.h < HEIGHT - 6;
      const clash = placed.some((p) => rect.x < p.x + p.w + 4 && rect.x + rect.w + 4 > p.x && rect.y < p.y + p.h + 3 && rect.y + rect.h + 3 > p.y);
      if (inside && !clash) {
        placed.push(rect);
        result.set(item.marker.id, { x, y, anchor: slot.anchor, width });
        break;
      }
    }
    if (!result.has(item.marker.id)) {
      const slot = slots[0]!;
      result.set(item.marker.id, { x: item.x + slot.dx, y: item.y + slot.dy, anchor: slot.anchor, width });
    }
  }
  return result;
}

export function MockMap({
  markers = [],
  routes = [],
  driver,
  density = [],
  fitPoints,
  onPick,
  className,
  ariaLabel,
  showLandmarks = true,
  padding = 70,
  travelPulse = false,
}: MapViewProps) {
  const reduce = useReducedMotion();
  const svgRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/:/g, '');

  const allPoints = useMemo<LatLng[]>(() => {
    if (fitPoints && fitPoints.length > 0) return fitPoints;
    const points = [...markers.map((m) => m.position), ...routes.flatMap((r) => r.points)];
    if (driver) points.push(driver.position);
    points.push(...density.map((cell) => ({ lat: cell.lat, lng: cell.lng })));
    return points.length > 0 ? points : [{ lat: 17.5, lng: 78.36 }];
  }, [fitPoints, markers, routes, driver, density]);

  const projector: Projector = useMemo(
    () => createProjector(padBounds(boundsOf(allPoints), 0.08), WIDTH, HEIGHT, padding),
    [allPoints, padding],
  );

  const view = useMemo(() => {
    const visible = (point: LatLng) => {
      const { x, y } = projector.project(point);
      return x > -40 && x < WIDTH + 40 && y > -40 && y < HEIGHT + 40;
    };
    const places = KNOWN_PLACES.filter(visible);

    // Decorative street network: connect each nearby place to its two closest neighbours.
    const roads: string[] = [];
    const seen = new Set<string>();
    places.forEach((place, index) => {
      const neighbours = places
        .filter((other) => other.id !== place.id)
        .map((other) => ({ other, distance: haversineMeters(place, other) }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 2);
      for (const { other } of neighbours) {
        const key = [place.id, other.id].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const a = projector.project(place);
        const b = projector.project(other);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const nx = -(b.y - a.y);
        const ny = b.x - a.x;
        const bend = (index % 2 === 0 ? 0.14 : -0.14) * 0.5;
        roads.push(`M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${(mx + nx * bend).toFixed(1)},${(my + ny * bend).toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
      }
    });
    return { places, roads };
  }, [projector]);

  const projectedRoutes = useMemo(
    () => routes.map((route) => ({ route, d: smoothPath(route.points.map((p) => projector.project(p))) })),
    [routes, projector],
  );

  const labelled: Labelled[] = markers
    .filter((m) => m.label)
    .map((marker) => ({ marker, ...projector.project(marker.position) }));
  const labels = layoutLabels(labelled);
  const scale = niceScale(projector.pixelsPerMeter);

  const handleClick = (event: MouseEvent<SVGSVGElement>) => {
    if (!onPick || !svgRef.current) return;
    const svg = svgRef.current;
    if (typeof svg.createSVGPoint !== 'function') return;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const local = point.matrixTransform(matrix.inverse());
    onPick(projector.unproject(local.x, local.y));
  };

  const markerLabelIds = new Set(labelled.map((l) => l.marker.id));
  const landmarkPlaces = showLandmarks
    ? view.places.filter((place) => !markers.some((m) => haversineMeters(m.position, place) < 350))
    : [];
  const maxDensity = Math.max(1, ...density.map((cell) => cell.count));

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={ariaLabel}
      onClick={handleClick}
      className={cn('block h-full w-full select-none', onPick && 'cursor-crosshair', className)}
    >
      <defs>
        <pattern id={`${uid}-grid`} width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M48 0H0V48" fill="none" stroke="#d3ddd7" strokeWidth="0.6" opacity="0.7" />
        </pattern>
        <filter id={`${uid}-shadow`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="1.6" floodColor="#0c1a24" floodOpacity="0.28" />
        </filter>
      </defs>

      <rect width={WIDTH} height={HEIGHT} fill="var(--map-land)" />
      <rect width={WIDTH} height={HEIGHT} fill={`url(#${uid}-grid)`} />

      <g fill="none" strokeLinecap="round">
        {view.roads.map((d, i) => (
          <path key={`c${i}`} d={d} stroke="var(--map-road-casing)" strokeWidth="9" />
        ))}
        {view.roads.map((d, i) => (
          <path key={`r${i}`} d={d} stroke="var(--map-road)" strokeWidth="6" />
        ))}
      </g>

      {density.map((cell) => {
        const { x, y } = projector.project(cell);
        const radius = 14 + Math.sqrt(cell.count / maxDensity) * 34;
        return (
          <g key={`${cell.lat}:${cell.lng}`}>
            <circle cx={x} cy={y} r={radius} fill="#17a678" opacity="0.2" />
            <circle cx={x} cy={y} r={radius * 0.55} fill="#0d6b52" opacity="0.35" />
            <text x={x} y={y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#052a21">
              {cell.count}
            </text>
          </g>
        );
      })}

      {landmarkPlaces.map((place) => {
        const { x, y } = projector.project(place);
        return (
          <g key={place.id} opacity="0.85">
            <circle cx={x} cy={y} r="3.5" fill="#a6b2b8" />
            <text x={x + 7} y={y + 4} fontSize="10.5" fontWeight="500" fill="var(--map-label)" paintOrder="stroke" stroke="var(--map-land)" strokeWidth="3">
              {place.name.replace(/ (Metro|Railway) Station| X Roads/, '')}
            </text>
          </g>
        );
      })}

      {projectedRoutes.map(({ route, d }) => {
        const color = ROUTE_COLORS[route.tone ?? 'primary'];
        return (
          <g key={route.id} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={d} stroke="#fff" strokeWidth="9" opacity="0.95" />
            <motion.path
              d={d}
              stroke={color}
              strokeWidth="4.5"
              strokeDasharray={route.dashed ? '2 9' : undefined}
              initial={route.animate && !reduce ? { pathLength: 0 } : false}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
            />
            {route.animate && travelPulse && !reduce && (
              <circle r="6.5" fill="#fff" stroke={color} strokeWidth="3">
                <animateMotion dur="5.5s" repeatCount="indefinite" path={d} rotate="auto" />
              </circle>
            )}
          </g>
        );
      })}

      {markers.map((marker) => {
        const { x, y } = projector.project(marker.position);
        return (
          <g key={marker.id} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} filter={`url(#${uid}-shadow)`}>
            {marker.kind === 'origin' && (
              <>
                <circle r="10" fill="#fff" stroke="#0D6B52" strokeWidth="3.5" />
                <circle r="3.8" fill="#0D6B52" />
              </>
            )}
            {marker.kind === 'stop' && <circle r="6.5" fill="#fff" stroke="#334048" strokeWidth="2.5" />}
            {marker.kind === 'pickup' && (
              <>
                <circle r="16" fill="#17a678" opacity="0.18" />
                <circle r="9" fill="#17a678" stroke="#fff" strokeWidth="3" />
              </>
            )}
            {marker.kind === 'destination' && (
              <>
                <circle r="13" fill="#FFB020" stroke="#fff" strokeWidth="3.5" />
                <rect x="-4.5" y="-4.5" width="9" height="9" rx="2" fill="#0c1a24" />
              </>
            )}
            {marker.kind === 'me' && (
              <>
                <circle r="16" fill="#2563eb" opacity="0.18" />
                <circle r="7.5" fill="#2563eb" stroke="#fff" strokeWidth="3" />
              </>
            )}
          </g>
        );
      })}

      {labelled.map(({ marker }) => {
        const slot = labels.get(marker.id);
        if (!slot || !markerLabelIds.has(marker.id)) return null;
        const left = slot.anchor === 'start' ? slot.x : slot.x - slot.width;
        return (
          <g key={`label-${marker.id}`} pointerEvents="none">
            <rect x={left} y={slot.y - 15} width={slot.width} height="22" rx="7" fill="#fff" opacity="0.96" stroke="#d9e2dc" />
            <text
              x={slot.anchor === 'start' ? slot.x + 9 : slot.x - 9}
              y={slot.y}
              textAnchor={slot.anchor}
              fontSize="12"
              fontWeight="650"
              fill="#1d2a33"
            >
              {marker.label!.length > 26 ? `${marker.label!.slice(0, 25)}…` : marker.label}
            </text>
          </g>
        );
      })}

      {driver && (
        <motion.g
          initial={false}
          animate={{ x: projector.project(driver.position).x, y: projector.project(driver.position).y }}
          transition={reduce ? { duration: 0 } : { duration: 1.8, ease: 'linear' }}
        >
          <g filter={`url(#${uid}-shadow)`}>
            {!reduce && <circle r="14" fill="#17a678" opacity="0.4" className="origin-center animate-pulse-ring" style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />}
            <circle r="14" fill="#0c1a24" stroke="#fff" strokeWidth="3.5" />
            <path d="M0 -7 L5.5 5.5 L0 3 L-5.5 5.5 Z" fill="#fff" transform={`rotate(${driver.heading.toFixed(0)})`} />
          </g>
        </motion.g>
      )}

      <g pointerEvents="none" transform={`translate(18 ${HEIGHT - 22})`}>
        <path d={`M0 0 V-6 M0 -3 H${scale.pixels.toFixed(0)} M${scale.pixels.toFixed(0)} 0 V-6`} stroke="#44545c" strokeWidth="1.6" fill="none" />
        <text x={scale.pixels + 8} y="1" fontSize="10.5" fontWeight="600" fill="#44545c">
          {scale.label}
        </text>
      </g>
      <g pointerEvents="none" transform={`translate(${WIDTH - 28} 30)`}>
        <circle r="13" fill="#fff" opacity="0.92" stroke="#d9e2dc" />
        <path d="M0 -8 L4 4 L0 1.5 L-4 4 Z" fill="#334048" />
        <text y="-15" textAnchor="middle" fontSize="9" fontWeight="700" fill="#334048">
          N
        </text>
      </g>
    </svg>
  );
}
