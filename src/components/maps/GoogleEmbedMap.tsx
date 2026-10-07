import { useEffect, useRef, useState } from 'react';
import { cn } from '@/utils/cn';
import { embedUrl } from './embedUrl';
import type { MapViewProps } from './MockMap';

/**
 * Real Google Maps with no API key: Google's own route embed in an iframe. See `embedUrl.ts` for what it
 * can and cannot show. The URL logic lives apart from this component so deciding *whether* to embed does
 * not pull the component into the main bundle.
 */

/** The embed reloads on every change, so keep a moving driver from making it flicker. */
const REFRESH_MS = 20_000;
/** Let hovering or editing settle before spending a reload on it. */
const SETTLE_MS = 500;

export default function GoogleEmbedMap({ className, ariaLabel, ...props }: MapViewProps) {
  const target = embedUrl(props);
  const [shown, setShown] = useState(target);
  const lastLoad = useRef(Date.now());

  useEffect(() => {
    if (target === shown) return;
    // A moving driver is throttled hard; edits and hovering just wait a beat so quick changes collapse into one reload.
    const wait = props.driver ? Math.max(0, lastLoad.current + REFRESH_MS - Date.now()) : SETTLE_MS;
    const timer = setTimeout(() => {
      lastLoad.current = Date.now();
      setShown(target);
    }, wait);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, shown, Boolean(props.driver)]);

  if (!shown) return null;
  return (
    // Keyed on the URL: a fresh element per route, because changing `src` in place adds a Back-button
    // entry to the app's own history every time.
    <iframe
      key={shown}
      title={ariaLabel}
      src={shown}
      loading="lazy"
      allowFullScreen
      referrerPolicy="no-referrer-when-downgrade"
      className={cn('h-full w-full border-0 bg-muted', className)}
    />
  );
}
