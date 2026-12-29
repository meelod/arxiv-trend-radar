import { MeasuredReport, MeasuredTopic } from './data';
import { addDays } from './dates';

export type Period = 'week' | 'month' | 'quarter';

export const PERIODS: { key: Period; label: string }[] = [
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'quarter', label: '3 months' },
];

// How long each period is, and how much time before it to compare with.
const LENGTH = { week: 7, month: 28, quarter: 91 };
const BEFORE = { week: 28, month: 56, quarter: 91 };
const MIN_PAPERS = 10;

export interface Span {
  from: string;
  to: string;
  before: string; // first day of the time it is compared with
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function spanFor(r: MeasuredReport, period: Period): Span {
  const from = addDays(r.report_date, 1 - LENGTH[period]);
  const before = addDays(from, -BEFORE[period]);
  return { from, to: r.report_date, before: before > r.first_day ? before : r.first_day };
}

/** The period named in the address, or a month. */
export const periodFrom = (params: URLSearchParams): Period =>
  PERIODS.find((p) => p.key === params.get('period'))?.key ?? 'month';

const sum = (xs: number[], a: number, b: number) => {
  let n = 0;
  for (let i = Math.max(0, a); i < Math.min(xs.length, b); i++) n += xs[i];
  return n;
};

export interface Measured {
  topic: MeasuredTopic;
  papers: number; // in the period
  ratio: number; // against what its earlier share of arXiv predicts
  surge: number; // the same difference in standard deviations, so small topics do not win on noise
}

/** Compares each topic's share of arXiv in the period with its share just before. */
export function measure(r: MeasuredReport, s: Span): Measured[] {
  const p0 = daysBetween(r.first_day, s.before);
  const a = daysBetween(r.first_day, s.from);
  const b = daysBetween(r.first_day, s.to) + 1;
  const all = sum(r.totals, a, b);
  const allBefore = sum(r.totals, p0, a);
  return r.topics.map((topic) => {
    const papers = sum(topic.counts, a, b);
    const expected = allBefore ? (sum(topic.counts, p0, a) * all) / allBefore : 0;
    return { topic, papers, ratio: (papers + 1) / (expected + 1), surge: (papers - expected) / Math.sqrt(expected + 1) };
  });
}

export const total = (r: MeasuredReport, s: Span) => sum(r.totals, daysBetween(r.first_day, s.from), daysBetween(r.first_day, s.to) + 1);

export function rising(rows: Measured[], n = 12): Measured[] {
  return rows
    .filter((m) => m.papers >= MIN_PAPERS && m.ratio >= 1.05)
    .sort((a, b) => b.surge - a.surge)
    .slice(0, n)
    .sort((a, b) => b.ratio - a.ratio);
}

export function falling(rows: Measured[], n = 5): Measured[] {
  return rows.filter((m) => m.ratio <= 0.95).sort((a, b) => a.surge - b.surge).slice(0, n);
}

export function growthLine(m: Measured): string {
  const pct = Math.round((m.ratio - 1) * 100);
  const n = `${m.papers.toLocaleString()} paper${m.papers === 1 ? '' : 's'}`;
  if (Math.abs(pct) < 5) return `${n}, about its usual share of arXiv`;
  return `${n}, ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'fewer'} than its usual share of arXiv`;
}

/** The topic's most central papers from the period, closest first. */
export function papersIn(r: MeasuredReport, topic: MeasuredTopic, s: Span, n: number): string[] {
  return topic.papers.filter((id) => r.paper_index[id].date >= s.from && r.paper_index[id].date <= s.to).slice(0, n);
}

/** Papers per week, oldest first, for the `weeks` weeks ending on the report date. */
export function weekly(r: MeasuredReport, topic: MeasuredTopic, weeks: number): { end: string; n: number }[] {
  const len = topic.counts.length;
  return Array.from({ length: weeks }, (_, i) => {
    const back = (weeks - 1 - i) * 7;
    return { end: addDays(r.report_date, -back), n: sum(topic.counts, len - back - 7, len - back) };
  }).filter((w) => addDays(w.end, -6) >= r.first_day);
}

/** Weeks of bars to draw: enough to see the period next to what it is compared with. */
export const chartWeeks = (p: Period) => (p === 'quarter' ? 26 : 12);

export function beforeText(p: Period): string {
  if (p === 'week') return 'the four weeks before';
  if (p === 'month') return 'the eight weeks before';
  return 'the three months before';
}
