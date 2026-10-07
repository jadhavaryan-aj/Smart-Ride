export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('en-IN');
}

export function formatRating(value: number): string {
  return value > 0 ? value.toFixed(1) : 'New';
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function initials(name: string): string {
  const parts = name
    .replace(/^(dr|prof)\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]![0] ?? '';
  const last = parts.length > 1 ? (parts.at(-1)![0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function firstName(name: string): string {
  const cleaned = name.replace(/^(dr|prof)\.?\s+/i, '').trim();
  return cleaned.split(/\s+/)[0] ?? name;
}

/** "Meera Iyer" → "Meera I." — used where full names are unnecessary. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name;
  return `${parts[0]} ${parts.at(-1)![0]}.`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function titleCase(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}
