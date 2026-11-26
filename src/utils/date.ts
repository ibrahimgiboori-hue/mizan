/**
 * Local-calendar date helpers.
 *
 * `new Date().toISOString().slice(0, 10)` returns the UTC date, which in Riyadh
 * (UTC+3) is "yesterday" between midnight and 3 AM. Every default date in the
 * app goes through these helpers instead.
 */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function toLocalDateString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayLocal(): string {
  return toLocalDateString(new Date());
}

export function nowLocalLabel(): string {
  const d = new Date();
  return `${toLocalDateString(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatLocalDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${toLocalDateString(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTimeOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type QuickRange = 'today' | 'week' | 'month' | 'lastMonth' | 'year';

/** Returns [from, to] inclusive local dates for a quick range. Week starts Sunday. */
export function quickRange(range: QuickRange): [string, string] {
  const now = new Date();
  const today = toLocalDateString(now);
  if (range === 'today') return [today, today];
  if (range === 'week') {
    const start = new Date(now);
    start.setDate(now.getDate() - now.getDay());
    return [toLocalDateString(start), today];
  }
  if (range === 'month') {
    return [toLocalDateString(new Date(now.getFullYear(), now.getMonth(), 1)), today];
  }
  if (range === 'lastMonth') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return [toLocalDateString(start), toLocalDateString(end)];
  }
  return [toLocalDateString(new Date(now.getFullYear(), 0, 1)), today];
}

/** Small per-device memory of the last choices in entry forms (not project data). */
export function rememberChoice(key: string, value: string): void {
  try {
    localStorage.setItem(`mizan_last_${key}`, value);
  } catch {
    /* ignore — convenience only */
  }
}

export function recallChoice(key: string): string {
  try {
    return localStorage.getItem(`mizan_last_${key}`) ?? '';
  } catch {
    return '';
  }
}
