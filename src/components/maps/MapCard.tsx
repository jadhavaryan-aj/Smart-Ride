import { Info } from 'lucide-react';
import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { env } from '@/config/env';
import { Card } from '@/components/ui/primitives';
import { MapPlaceholder } from '@/components/ui/states';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/menus';
import { cn } from '@/utils/cn';
import { canEmbed } from './embedUrl';
import { MapErrorBoundary } from './MapErrorBoundary';
import { MockMap, type MapViewProps } from './MockMap';

const GoogleMap = lazy(() => import('./GoogleMap'));
const GoogleEmbedMap = lazy(() => import('./GoogleEmbedMap'));
const GoogleOverlayMap = lazy(() => import('./GoogleOverlayMap'));
const MapboxMap = lazy(() => import('./MapboxMap'));

export type MapRenderer = 'google' | 'google-embed' | 'google-overlay' | 'mapbox' | 'mock';

/**
 * Which renderer draws a given map. Every map is Google's: the full Maps JavaScript API when a key is
 * configured; otherwise Google's keyless route embed for single-route views; otherwise Google's map as a
 * base layer with our own markers / tap handling on top. A renderer that fails at runtime (bad key, blocked
 * script) steps down the same ladder. The offline map is only used when explicitly requested.
 */
export function chooseRenderer(props: Pick<MapViewProps, 'routes' | 'markers' | 'driver' | 'density' | 'onPick' | 'focusRouteId'>, failed: boolean): MapRenderer {
  if (env.mapProvider === 'google') {
    if (env.googleMapsKey && !failed) return 'google';
    return canEmbed(props) ? 'google-embed' : 'google-overlay';
  }
  if (env.mapProvider === 'mapbox' && env.mapApiKey && !failed) return 'mapbox';
  return 'mock';
}

interface MapViewExtras {
  /** Told which renderer is actually showing, so a caption can describe it truthfully. */
  onRendererChange?: (renderer: MapRenderer) => void;
}

const loading = <MapPlaceholder className="aspect-auto h-full rounded-none border-0" />;

/** Picks the renderer for the configured provider and falls back to the offline map on any failure. */
export function MapView({ onRendererChange, ...props }: MapViewProps & MapViewExtras) {
  const [failed, setFailed] = useState(false);
  const renderer = chooseRenderer(props, failed);

  useEffect(() => {
    onRendererChange?.(renderer);
  }, [renderer, onRendererChange]);

  const fail = () => setFailed(true);
  let map: ReactNode = <MockMap {...props} />;
  if (renderer === 'google' && env.googleMapsKey) {
    map = <GoogleMap {...props} apiKey={env.googleMapsKey} mapId={env.googleMapId} onFailure={fail} />;
  } else if (renderer === 'google-embed') {
    map = <GoogleEmbedMap {...props} />;
  } else if (renderer === 'google-overlay') {
    map = <GoogleOverlayMap {...props} />;
  } else if (renderer === 'mapbox' && env.mapApiKey) {
    map = <MapboxMap {...props} token={env.mapApiKey} onFailure={fail} />;
  }
  // Keyed on the renderer so a failure that steps down to the next one starts with a clean boundary.
  return (
    <MapErrorBoundary key={renderer} onError={fail}>
      <Suspense fallback={loading}>{map}</Suspense>
    </MapErrorBoundary>
  );
}

interface MapCardProps extends MapViewProps {
  title?: string;
  subtitle?: ReactNode;
  legend?: ReactNode;
  footer?: ReactNode;
  /** Tailwind aspect/height classes for the map area. */
  aspectClassName?: string;
  bare?: boolean;
}

/** Caption for the non-Google renderers. Google's own logo and terms already say whose map it is. */
export function ProviderNote({ renderer }: { renderer: MapRenderer }) {
  if (renderer === 'google' || renderer === 'google-embed' || renderer === 'google-overlay') return null;
  const live = renderer === 'mapbox';
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center gap-1 rounded-full bg-card/95 px-2.5 py-1 text-[11px] font-semibold text-ink-600 shadow-sm ring-1 ring-border">
            <Info className="size-3" aria-hidden="true" />
            {live ? 'Live map' : 'Simulated map'}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          {live
            ? 'Streets and routing by Mapbox.'
            : 'Offline demo map with approximate coordinates. Set VITE_GOOGLE_MAPS_API_KEY to show Google Maps here.'}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function MapCard({ title, subtitle, legend, footer, aspectClassName = 'aspect-[16/10]', bare, className, ...mapProps }: MapCardProps) {
  const [renderer, setRenderer] = useState<MapRenderer>(() => chooseRenderer(mapProps, false));
  const body = (
    <div className={cn('relative overflow-hidden', aspectClassName, bare && 'rounded-xl border')}>
      <MapView {...mapProps} onRendererChange={setRenderer} />
      <div className="pointer-events-none absolute bottom-3 right-3">
        <ProviderNote renderer={renderer} />
      </div>
    </div>
  );
  if (bare) return <div className={className}>{body}</div>;
  return (
    <Card className={cn('overflow-hidden', className)}>
      {(title || legend) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            {title && <h3 className="font-display text-sm font-bold tracking-tight">{title}</h3>}
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          {legend}
        </div>
      )}
      {body}
      {footer && <div className="border-t px-4 py-3">{footer}</div>}
    </Card>
  );
}
