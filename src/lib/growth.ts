import { TrendCluster, TrendsReport } from './data';
import { addDays } from './dates';

/** Growth line for a topic in an LLM-era report, which compared raw paper counts. */
export function growthText(c: TrendCluster, report: TrendsReport): string {
  const from = addDays(report.report_date, -28);
  const recent = (c.all_paper_ids || []).filter((id) => (report.paper_index[id]?.date || '') > from).length;
  const n = `${recent.toLocaleString()} papers in four weeks`;
  const pct = Math.round((c.growth_ratio - 1) * 100);
  if (Math.abs(pct) < 5) return `${n}, about the same as the two months before`;
  return `${n}, ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'fewer'} than the two months before`;
}
