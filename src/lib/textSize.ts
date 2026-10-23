/**
 * Member-chosen text size. All sizes in the interface are in rem, so changing the root font size scales
 * everything — text, spacing and controls — the same way the browser's own zoom would, while keeping the
 * layout intact. The choice is kept on this device.
 */

export const TEXT_SIZES = { default: 100, large: 112.5, xlarge: 125 } as const;
export type TextSize = keyof typeof TEXT_SIZES;

export const TEXT_SIZE_STORAGE_KEY = 'smartride:text-size';

export const isTextSize = (value: unknown): value is TextSize => typeof value === 'string' && Object.prototype.hasOwnProperty.call(TEXT_SIZES, value);

export function loadTextSize(): TextSize {
  try {
    const stored = window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
    return isTextSize(stored) ? stored : 'default';
  } catch {
    return 'default';
  }
}

export function applyTextSize(size: TextSize): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.fontSize = `${TEXT_SIZES[size]}%`;
}

export function saveTextSize(size: TextSize): void {
  applyTextSize(size);
  try {
    if (size === 'default') window.localStorage.removeItem(TEXT_SIZE_STORAGE_KEY);
    else window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, size);
  } catch {
    // Not remembered next time, but it still applies for this visit.
  }
}

/** Call once at start-up, before the first render, so the page never flashes at the wrong size. */
export function initTextSize(): void {
  applyTextSize(loadTextSize());
}
