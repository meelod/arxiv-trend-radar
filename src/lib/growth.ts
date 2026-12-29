import { TrendCluster, TrendsReport, writtenByLLM } from './data';
import { addDays } from './dates';

/** Papers in this topic from the report's last four weeks. */
export function recentCount(c: TrendCluster, report: TrendsReport): number {
  const from = addDays(report.report_date, -28);
  return (c.all_paper_ids || []).filter((id) => (report.paper_index[id]?.date || '') > from).length;
}

/** The one number that matters for a topic, in words. */
export function growthText(c: TrendCluster, report: TrendsReport): string {
  const n = `${recentCount(c, report).toLocaleString()} papers in four weeks`;
  const pct = Math.round((c.growth_ratio - 1) * 100);
  // Older reports compared raw counts, newer ones compare shares of arXiv.
  const base = writtenByLLM(report.model) ? 'than the two months before' : 'than its usual share of arXiv';
  if (Math.abs(pct) < 5) return `${n}, about the same ${base.replace('than', 'as')}`;
  return `${n}, ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'fewer'} ${base}`;
}
