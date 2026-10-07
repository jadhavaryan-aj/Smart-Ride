import type { LatLng } from '@/types/domain';

/**
 * Web-Mercator maths for laying our own markers, routes and tap targets over a Google base map.
 * Google's map is a 256-px-tile web-mercator projection, so at zoom `z` the whole world is 256·2^z CSS
 * pixels wide; everything here is expressed in those pixels.
 */

export interface MapViewState {
  lat: number;
  lng: number;
  zoom: number;
}

export interface Pixel {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

const TILE = 256;
const MAX_LAT = 85.0511287798;

export const MIN_ZOOM = 8;
export const MAX_ZOOM = 18;

export const worldSize = (zoom: number): number => TILE * 2 ** zoom;

export function toWorld(point: LatLng, zoom: number): Pixel {
  const size = worldSize(zoom);
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, point.lat));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((point.lng + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

export function fromWorld(pixel: Pixel, zoom: number): LatLng {
  const size = worldSize(zoom);
  const n = Math.PI - (2 * Math.PI * pixel.y) / size;
  return {
    lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))),
    lng: (pixel.x / size) * 360 - 180,
  };
}

/** Where `point` lands on screen when `view`'s centre is drawn at `anchor`. */
export function toScreen(point: LatLng, view: MapViewState, anchor: Pixel): Pixel {
  const centre = toWorld(view, view.zoom);
  const target = toWorld(point, view.zoom);
  return { x: anchor.x + (target.x - centre.x), y: anchor.y + (target.y - centre.y) };
}

/** The coordinate under a screen pixel (inverse of `toScreen`). */
export function toLatLng(pixel: Pixel, view: MapViewState, anchor: Pixel): LatLng {
  const centre = toWorld(view, view.zoom);
  return fromWorld({ x: centre.x + (pixel.x - anchor.x), y: centre.y + (pixel.y - anchor.y) }, view.zoom);
}

/** The view after dragging the map content by (dx, dy) pixels. */
export function panView(view: MapViewState, dx: number, dy: number): MapViewState {
  const centre = toWorld(view, view.zoom);
  return { ...fromWorld({ x: centre.x - dx, y: centre.y - dy }, view.zoom), zoom: view.zoom };
}

export function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
}

interface FitOptions {
  padding?: number;
  minZoom?: number;
  maxZoom?: number;
  /** Used when there is nothing to fit. */
  fallback: LatLng;
}

/**
 * The tightest integer zoom (and centre) at which `points` fit inside `size` with `padding` to spare.
 * `anchor` is where the view's centre is drawn: when it is not the middle of the box (because part of the
 * base map is hidden), the centre is shifted so the points still sit in the middle of what is visible.
 */
export function fitView(points: readonly LatLng[], size: Size, anchor: Pixel, options: FitOptions): MapViewState {
  const { padding = 56, minZoom = 9, maxZoom = 16, fallback } = options;
  const usable = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const shift = { x: anchor.x - size.w / 2, y: anchor.y - size.h / 2 };

  const place = (zoom: number, mid: Pixel): MapViewState => ({
    ...fromWorld({ x: mid.x + shift.x, y: mid.y + shift.y }, zoom),
    zoom,
  });

  if (usable.length === 0) return place(12, toWorld(fallback, 12));
  if (usable.length === 1) return place(Math.min(15, maxZoom), toWorld(usable[0]!, Math.min(15, maxZoom)));

  const availableW = Math.max(40, size.w - 2 * padding);
  const availableH = Math.max(40, size.h - 2 * padding);
  for (let zoom = maxZoom; zoom >= minZoom; zoom -= 1) {
    const projected = usable.map((p) => toWorld(p, zoom));
    const minX = Math.min(...projected.map((p) => p.x));
    const maxX = Math.max(...projected.map((p) => p.x));
    const minY = Math.min(...projected.map((p) => p.y));
    const maxY = Math.max(...projected.map((p) => p.y));
    if (maxX - minX <= availableW && maxY - minY <= availableH) {
      return place(zoom, { x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
    }
  }
  const projected = usable.map((p) => toWorld(p, minZoom));
  const mid = {
    x: (Math.min(...projected.map((p) => p.x)) + Math.max(...projected.map((p) => p.x))) / 2,
    y: (Math.min(...projected.map((p) => p.y)) + Math.max(...projected.map((p) => p.y))) / 2,
  };
  return place(minZoom, mid);
}
