import { Camera, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { compressDocumentPhoto } from '@/utils/compress';
import { cn } from '@/utils/cn';

interface DocumentPickerProps {
  /** The compressed photo, or null while none is chosen. The parent owns it so it can reset or reuse it. */
  file: File | null;
  /** Called once a chosen photo has been compressed. */
  onReady: (file: File) => void;
  onClear: () => void;
  disabled?: boolean;
  /** Describes the photo for screen readers (e.g. "Preview of your ID"). */
  className?: string;
}

const kilobytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Take or choose a photo, shrink it on the device, show a preview. Works with the keyboard (the real file
 * input stays focusable) and on phones, where it offers the camera directly.
 */
export function DocumentPicker({ file, onReady, onClear, disabled, className }: DocumentPickerProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = ''; // so choosing the same photo again still fires
    if (!picked) return;
    setError(null);
    setBusy(true);
    try {
      onReady(await compressDocumentPhoto(picked));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('verification.photoFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn('space-y-3', className)}>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="peer sr-only"
        disabled={disabled || busy}
        onChange={(event) => void choose(event)}
        aria-describedby={`${inputId}-help`}
      />

      {file && previewUrl ? (
        <div className="overflow-hidden rounded-xl border bg-muted/40">
          <img src={previewUrl} alt={t('verification.previewAlt')} className="mx-auto max-h-64 w-full object-contain" />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-card px-3 py-2.5">
            <p className="text-[13px] text-muted-foreground">
              {t('verification.photoReady', { size: kilobytes(file.size) })}
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => inputRef.current?.click()}>
                <RefreshCw /> {t('verification.replacePhoto')}
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={disabled || busy} onClick={onClear}>
                <Trash2 /> {t('verification.removePhoto')}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className={cn(
            'flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-ink-200 bg-muted/30 px-4 py-8 text-center transition-colors hover:border-brand-300 hover:bg-brand-50/50',
            'peer-focus-visible:border-brand-500 peer-focus-visible:ring-2 peer-focus-visible:ring-ring',
            (disabled || busy) && 'pointer-events-none opacity-60',
          )}
        >
          {busy ? <Loader2 className="size-7 animate-spin text-brand-600" aria-hidden="true" /> : <Camera className="size-7 text-brand-600" aria-hidden="true" />}
          <span className="text-sm font-semibold text-ink-900">{busy ? t('verification.optimising') : t('verification.choosePhoto')}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Upload className="size-3.5" aria-hidden="true" /> {t('verification.photoTypes')}
          </span>
        </label>
      )}

      <p id={`${inputId}-help`} className="text-[13px] text-muted-foreground">
        {t('verification.photoHelp')}
      </p>
      {busy && file && (
        <p role="status" className="text-[13px] font-medium text-brand-700">
          {t('verification.optimising')}
        </p>
      )}
      {error && <Callout tone="error">{error}</Callout>}
    </div>
  );
}
