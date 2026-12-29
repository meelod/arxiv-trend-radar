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

/** The seven days ending on `end`: "December 21 – 27, 2026" */
export function weekEnding(end: string): string {
  const start = addDays(end, -6);
  const a = fmt(start, { month: 'long', day: 'numeric' });
  if (start.slice(0, 4) !== end.slice(0, 4)) return `${a}, ${start.slice(0, 4)} – ${fmt(end, { month: 'long', day: 'numeric' })}, ${end.slice(0, 4)}`;
  const b = start.slice(0, 7) === end.slice(0, 7) ? String(Number(end.slice(8))) : fmt(end, { month: 'long', day: 'numeric' });
  return `${a} – ${b}, ${end.slice(0, 4)}`;
}

/** "today", "yesterday", "3 days ago", "5 weeks ago" */
export function ago(d: string): string {
  const days = Math.floor((Date.now() - utc(d).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30.4)} months ago`;
}
