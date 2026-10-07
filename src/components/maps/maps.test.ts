import { afterEach, describe, expect, it, vi } from 'vitest';
import { canEmbed, embedUrl } from './embedUrl';
import type { MapRoute } from './MockMap';

const NALLAGANDLA = { lat: 17.474, lng: 78.305 };
const LINGAMPALLY = { lat: 17.4936, lng: 78.3159 };
const MIYAPUR = { lat: 17.4968, lng: 78.3579 };
const CAMPUS = { lat: 17.5397, lng: 78.3866 };
const NOWHERE = { lat: 17.5101, lng: 78.3402 };

const route = (id: string, points = [NALLAGANDLA, LINGAMPALLY, MIYAPUR, CAMPUS], extra: Partial<MapRoute> = {}): MapRoute => ({ id, points, ...extra });
const decode = (url: string | null) => decodeURIComponent(url ?? '');

describe('Google embed URL', () => {
  it('draws one route through its stops, naming the places Google should show', () => {
    const url = embedUrl({ routes: [route('r')] });
    expect(url).toMatch(/^https:\/\/www\.google\.com\/maps\?saddr=/);
    expect(url).toContain('output=embed');
    expect(decode(url)).toContain('saddr=Nallagandla, Hyderabad');
    expect(decode(url)).toContain('daddr=Lingampally Railway Station, Hyderabad+to:Miyapur Metro Station, Hyderabad+to:VNR Vignana Jyothi Institute of Engineering & Technology, Hyderabad');
  });

  it('falls back to coordinates for points that are not a known place', () => {
    const url = decode(embedUrl({ routes: [route('r', [NALLAGANDLA, NOWHERE, CAMPUS])] }));
    expect(url).toContain('daddr=17.510100,78.340200+to:');
  });

  it('escapes names so they cannot inject extra parameters', () => {
    const url = embedUrl({ routes: [route('r')] })!;
    // Only the structural characters we add ourselves (& between parameters, + between stops) remain unescaped.
    const query = url.split('?')[1]!;
    expect(query.split('&').map((part) => part.split('=')[0])).toEqual(['saddr', 'daddr', 'dirflg', 'output', 'hl']);
  });

  it('shows exactly one route: the focused one, or the only one there is', () => {
    const a = route('a');
    const b = route('b', [MIYAPUR, CAMPUS]);
    expect(canEmbed({ routes: [a, b] })).toBe(false);
    expect(embedUrl({ routes: [a, b] })).toBeNull();
    expect(decode(embedUrl({ routes: [a, b], focusRouteId: 'b' }))).toContain('saddr=Miyapur Metro Station, Hyderabad');
    expect(embedUrl({ routes: [a, b], focusRouteId: 'missing' })).toBeNull();
    expect(canEmbed({ routes: [a] })).toBe(true);
  });

  it('refuses views the embed cannot represent', () => {
    expect(canEmbed({ routes: [] })).toBe(false);
    expect(canEmbed({ routes: [route('r', [CAMPUS])] })).toBe(false);
    expect(canEmbed({ routes: [route('r')], onPick: () => undefined })).toBe(false);
    expect(canEmbed({ routes: [route('r')], density: [{ lat: 17.5, lng: 78.3, count: 4 }] })).toBe(false);
  });

  it('starts from the live driver and keeps the pickup only while it is still ahead', () => {
    const path = [NALLAGANDLA, LINGAMPALLY, MIYAPUR, CAMPUS];
    const pickup = { id: 'p', position: MIYAPUR, kind: 'pickup' as const };

    const before = decode(embedUrl({ routes: [route('r', path)], markers: [pickup], driver: { position: NALLAGANDLA, heading: 0 } }));
    expect(before).toContain('daddr=Miyapur Metro Station, Hyderabad+to:VNR Vignana');

    const after = decode(embedUrl({ routes: [route('r', path)], markers: [pickup], driver: { position: { lat: 17.5169, lng: 78.372 }, heading: 0 } }));
    expect(after).toMatch(/saddr=17\.5169\d*,78\.372\d*&/);
    expect(after).not.toContain('Miyapur');
    expect(after).toContain('daddr=VNR Vignana');
  });

  it('shows a pin instead of an empty route when start and end coincide', () => {
    const url = embedUrl({ routes: [route('r', [CAMPUS, { lat: CAMPUS.lat + 0.0001, lng: CAMPUS.lng }])] });
    expect(url).toContain('maps?q=');
    expect(url).not.toContain('saddr');
  });
});

describe('renderer choice', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function chooser(env: Record<string, string>) {
    vi.resetModules();
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    return (await import('./MapCard')).chooseRenderer;
  }

  const single = { routes: [route('r')] };
  const many = { routes: [route('a'), route('b')] };

  it('uses the offline map in tests and when forced', async () => {
    expect((await chooser({ VITE_MAP_PROVIDER: 'mock' }))(single, false)).toBe('mock');
  });

  it('uses the full Google API when a key is configured', async () => {
    const choose = await chooser({ VITE_MAP_PROVIDER: 'google', VITE_GOOGLE_MAPS_API_KEY: 'test-key' });
    expect(choose(single, false)).toBe('google');
    expect(choose(many, false)).toBe('google');
    expect(choose({ routes: [], density: [{ lat: 1, lng: 1, count: 3 }] }, false)).toBe('google');
  });

  it('defaults to Google everywhere: the keyless embed where it can, Google tiles under our overlay where it cannot', async () => {
    const choose = await chooser({ VITE_MAP_PROVIDER: '', VITE_GOOGLE_MAPS_API_KEY: '' });
    expect(choose(single, false)).toBe('google-embed');
    expect(choose({ routes: many.routes, focusRouteId: 'a' }, false)).toBe('google-embed');
    expect(choose(many, false)).toBe('google-overlay');
    expect(choose({ ...single, onPick: () => undefined }, false)).toBe('google-overlay');
    expect(choose({ routes: [], density: [{ lat: 1, lng: 1, count: 3 }] }, false)).toBe('google-overlay');
  });

  it('steps down when the key is rejected', async () => {
    const choose = await chooser({ VITE_MAP_PROVIDER: 'google', VITE_GOOGLE_MAPS_API_KEY: 'bad-key' });
    expect(choose(single, true)).toBe('google-embed');
    expect(choose(many, true)).toBe('google-overlay');
  });
});
