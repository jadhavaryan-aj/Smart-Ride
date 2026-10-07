import { describe, expect, it } from 'vitest';
import { fitView, fromWorld, panView, toLatLng, toScreen, toWorld, worldSize } from './webMercator';

const CAMPUS = { lat: 17.5397, lng: 78.3866 };
const NALLAGANDLA = { lat: 17.474, lng: 78.305 };

describe('web mercator', () => {
  it('matches the standard tile maths', () => {
    expect(worldSize(0)).toBe(256);
    expect(toWorld({ lat: 0, lng: 0 }, 0)).toEqual({ x: 128, y: 128 });
    expect(toWorld({ lat: 0, lng: -180 }, 3).x).toBe(0);
    expect(toWorld({ lat: 0, lng: 180 }, 3).x).toBeCloseTo(worldSize(3), 6);
    // Hyderabad sits right of centre and just above the equator, so y < half the world.
    const hyderabad = toWorld(CAMPUS, 10);
    expect(hyderabad.x / worldSize(10)).toBeCloseTo((78.3866 + 180) / 360, 9);
    expect(hyderabad.y).toBeLessThan(worldSize(10) / 2);
  });

  it('round-trips coordinates through world pixels at any zoom', () => {
    for (const zoom of [3, 9, 12, 16, 18]) {
      const back = fromWorld(toWorld(CAMPUS, zoom), zoom);
      expect(back.lat).toBeCloseTo(CAMPUS.lat, 7);
      expect(back.lng).toBeCloseTo(CAMPUS.lng, 7);
    }
  });

  it('draws the view centre at the anchor and everything else around it', () => {
    const view = { ...CAMPUS, zoom: 13 };
    const anchor = { x: 300, y: 200 };
    expect(toScreen(CAMPUS, view, anchor)).toEqual(anchor);
    const west = toScreen(NALLAGANDLA, view, anchor);
    expect(west.x).toBeLessThan(anchor.x); // Nallagandla is west of campus
    expect(west.y).toBeGreaterThan(anchor.y); // …and south of it (screen y grows downwards)
  });

  it('turns a tap back into the coordinate under it', () => {
    const view = { ...CAMPUS, zoom: 14 };
    const anchor = { x: 263, y: 150 };
    const pixel = toScreen(NALLAGANDLA, { ...view, zoom: 14 }, anchor);
    const tapped = toLatLng(pixel, view, anchor);
    expect(tapped.lat).toBeCloseTo(NALLAGANDLA.lat, 6);
    expect(tapped.lng).toBeCloseTo(NALLAGANDLA.lng, 6);
  });

  it('halves distances per zoom level out', () => {
    const anchor = { x: 0, y: 0 };
    const near = toScreen(NALLAGANDLA, { ...CAMPUS, zoom: 14 }, anchor);
    const far = toScreen(NALLAGANDLA, { ...CAMPUS, zoom: 13 }, anchor);
    expect(far.x * 2).toBeCloseTo(near.x, 6);
    expect(far.y * 2).toBeCloseTo(near.y, 6);
  });

  it('pans by dragging the content: dragging left moves the view east', () => {
    const view = { ...CAMPUS, zoom: 13 };
    const dragged = panView(view, -100, 0);
    expect(dragged.lng).toBeGreaterThan(view.lng);
    expect(dragged.lat).toBeCloseTo(view.lat, 9);
    expect(dragged.zoom).toBe(13);
    // …and what was under the centre is now 100 px to the left of it.
    expect(toScreen(CAMPUS, dragged, { x: 200, y: 100 }).x).toBeCloseTo(100, 4);
  });

  describe('fitView', () => {
    const size = { w: 526, h: 328 };
    const anchor = { x: 263, y: 164 };
    const fallback = CAMPUS;

    it('fits all points inside the padded box at the tightest zoom', () => {
      const points = [NALLAGANDLA, CAMPUS, { lat: 17.4849, lng: 78.4138 }];
      const view = fitView(points, size, anchor, { padding: 40, fallback });
      for (const point of points) {
        const at = toScreen(point, view, anchor);
        expect(at.x).toBeGreaterThanOrEqual(40 - 1);
        expect(at.x).toBeLessThanOrEqual(size.w - 40 + 1);
        expect(at.y).toBeGreaterThanOrEqual(40 - 1);
        expect(at.y).toBeLessThanOrEqual(size.h - 40 + 1);
      }
      // One zoom level closer would not fit.
      const tighter = { ...view, zoom: view.zoom + 1 };
      const xs = points.map((p) => toScreen(p, tighter, anchor).x);
      const ys = points.map((p) => toScreen(p, tighter, anchor).y);
      expect(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))).toBeGreaterThan(Math.min(size.w, size.h) - 80);
    });

    it('centres the points in what is visible when the anchor is off-centre', () => {
      const shifted = { x: 263, y: 164 - 28 };
      const view = fitView([NALLAGANDLA, CAMPUS], size, shifted, { padding: 40, fallback });
      const a = toScreen(NALLAGANDLA, view, shifted);
      const b = toScreen(CAMPUS, view, shifted);
      expect((a.x + b.x) / 2).toBeCloseTo(size.w / 2, 0);
      expect((a.y + b.y) / 2).toBeCloseTo(size.h / 2, 0);
    });

    it('handles zero and one point', () => {
      expect(fitView([], size, anchor, { fallback })).toMatchObject({ zoom: 12, lat: expect.closeTo(CAMPUS.lat, 4), lng: expect.closeTo(CAMPUS.lng, 4) });
      expect(fitView([NALLAGANDLA], size, anchor, { fallback }).zoom).toBe(15);
    });

    it('never zooms in past maxZoom or out past minZoom', () => {
      const close = fitView([CAMPUS, { lat: CAMPUS.lat + 0.0001, lng: CAMPUS.lng }], size, anchor, { fallback, maxZoom: 16 });
      expect(close.zoom).toBe(16);
      const huge = fitView([{ lat: 10, lng: 70 }, { lat: 30, lng: 90 }], size, anchor, { fallback, minZoom: 9 });
      expect(huge.zoom).toBe(9);
    });
  });
});
