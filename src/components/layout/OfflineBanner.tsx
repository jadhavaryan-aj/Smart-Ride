import { Wifi, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

/**
 * Tells the member when the connection drops (and when it returns). The live region is always present so
 * screen readers announce the change; the visible pill appears only while there is something to say.
 */
export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnlineStatus();
  const [recovered, setRecovered] = useState(false);
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setRecovered(false);
      return;
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    setRecovered(true);
    const timer = window.setTimeout(() => setRecovered(false), 4000);
    return () => window.clearTimeout(timer);
  }, [online]);

  const message = !online ? t('offline.banner') : recovered ? t('offline.back') : '';

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[90] flex justify-center px-4 lg:bottom-6">
      {message && (
        <p className={`pointer-events-auto inline-flex max-w-md items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-semibold text-white shadow-float ${online ? 'bg-brand-700' : 'bg-ink-900'}`}>
          {online ? <Wifi className="size-4 shrink-0" aria-hidden="true" /> : <WifiOff className="size-4 shrink-0" aria-hidden="true" />}
          {message}
        </p>
      )}
    </div>
  );
}
