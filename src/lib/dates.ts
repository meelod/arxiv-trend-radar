// All dates in the data are UTC calendar days written YYYY-MM-DD.
const utc = (d: string) => new Date(d + 'T00:00:00Z');
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => utc(d).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });

/** Friday, December 25, 2026 */
export const longDate = (d: string) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
/** Dec 25, 2026 */
export const mediumDate = (d: string) => fmt(d, { month: 'short', day: 'numeric', year: 'numeric' });
/** Fri, Dec 25 */
export const shortDay = (d: string) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
/** December 2026 */
export const monthOf = (d: string) => fmt(d, { month: 'long', year: 'numeric' });

export function addDays(d: string, n: number): string {
  const x = utc(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** "December 21 – 27, 2026", "November 30 – December 27, 2026" */
export function rangeText(from: string, to: string): string {
  if (from === to) return longDate(to);
  const a = fmt(from, { month: 'long', day: 'numeric' });
  const b = fmt(to, { month: 'long', day: 'numeric' });
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${a}, ${from.slice(0, 4)} – ${b}, ${to.slice(0, 4)}`;
  return `${a} – ${from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : b}, ${to.slice(0, 4)}`;
}

/** The seven days ending on `end`. */
export const weekEnding = (end: string) => rangeText(addDays(end, -6), end);

/** "today", "yesterday", "3 days ago", "5 weeks ago" */
export function ago(d: string): string {
  const days = Math.floor((Date.now() - utc(d).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30.4)} months ago`;
}
