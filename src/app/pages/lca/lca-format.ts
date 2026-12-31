export const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const usdCompact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
export const num = new Intl.NumberFormat('en-US');

/** Shared state colors for badges and chart marks. */
export const TONE = {
  green: { mark: '#16a34a', badge: 'bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200' },
  amber: { mark: '#d97706', badge: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  red: { mark: '#dc2626', badge: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200' },
  blue: { mark: '#2563eb', badge: 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200' },
  gray: { mark: '#6b7280', badge: 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200' },
} as const;
export type Tone = keyof typeof TONE;

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y) return iso;
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: d ? 'numeric' : undefined, timeZone: 'UTC' });
}

export function isoToday(): string {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10);
}

/** Normalizes a customer name so the incentive, install base and subscription exports line up. */
export function custKey(name: string | null | undefined): string {
  return (name ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

/** URL-safe identifier for a program track name, e.g. "Cisco IQ" -> "cisco-iq". */
export function trackSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function uniqueSorted(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
}

export function downloadCsv(fileName: string, rows: (string | number | null | undefined)[][]): void {
  const cell = (value: string | number | null | undefined) => {
    let text = String(value ?? '');
    // Stop spreadsheet apps from treating text as a formula.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const blob = new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
