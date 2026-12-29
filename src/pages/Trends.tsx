import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TrendsReport, humanizeClusterRefs, listTrends, loadLatestTrends, loadTrends, slugifyLabel, writtenByLLM } from '../lib/data';
import { DateNav } from '../components/DateNav';
import { SectionHead } from '../components/PaperRow';
import { Skeleton } from '../components/Skeleton';
import { Sparkline } from '../components/Sparkline';
import { growthText } from '../lib/growth';
import { mediumDate } from '../lib/dates';

const PAPERS_SHOWN = 3;
const link = 'text-accent-500 dark:text-accent-300 hover:underline underline-offset-2';

export default function Trends() {
  const [params, setParams] = useSearchParams();
  const [dates, setDates] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [report, setReport] = useState<TrendsReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wanted = params.get('date');

  useEffect(() => {
    listTrends()
      .then((files) => setDates(files.map((f) => f.replace('.json', ''))))
      .catch(() => setError('The list of reports could not be loaded. Try refreshing.'))
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (wanted ? loadTrends(`${wanted}.json`) : loadLatestTrends())
      .then((r) => {
        if (cancelled) return;
        if (r) setReport(r);
        setError(null);
      })
      .catch(() => { if (!cancelled) setError('That report could not be loaded.'); });
    return () => { cancelled = true; };
  }, [wanted]);

  if (error) {
    return (
      <div className="card space-y-2 text-stone-700 dark:text-stone-300">
        <p>{error}</p>
        {wanted && <Link to="/trends" className={link}>Go to the latest report</Link>}
      </div>
    );
  }
  if (loaded && dates.length === 0) return <div className="card">No reports yet. The first one appears after the weekly job runs.</div>;
  if (!report) return <Skeleton variant="trends" />;

  const old = writtenByLLM(report.model);
  const topics = [...report.clusters].sort((a, b) => b.growth_ratio - a.growth_ratio);
  const patterns = report.macro_patterns ?? [];
  const pathTo = (label: string) => `/trends/${report.report_date}/${slugifyLabel(label)}`;

  return (
    <div className="space-y-12">
      <div className="space-y-6">
        <DateNav
          week
          dates={dates.length ? dates : [report.report_date]}
          selected={report.report_date}
          onSelect={(d) => setParams(d === dates[0] ? {} : { date: d })}
        />
        <p className="text-[17px] leading-[1.65] text-stone-800 dark:text-stone-200 max-w-[68ch]">
          {old
            ? humanizeClusterRefs(report.overview, report.clusters)
            : `The topics gaining the most ground on arXiv, measured over ${report.paper_count.toLocaleString()} papers from the ${report.window_days} days to ${mediumDate(report.report_date)}.`}
        </p>
      </div>

      <section>
        <SectionHead title={old ? 'Topics' : 'Topics on the rise'} note="Fastest growing first. The bars are papers per week over the last 12 weeks." />
        <ol className="divide-y divide-stone-200 dark:divide-stone-800">
          {topics.map((c) => {
            const days = (c.all_paper_ids || []).map((id) => report.paper_index[id]?.date).filter((d): d is string => !!d);
            return (
              <li key={c.cluster_id} className="py-6">
                <div className="flex items-start justify-between gap-5">
                  <div className="min-w-0">
                    <h3 className="font-serif font-semibold text-[21px] leading-[1.25] tracking-tight">
                      <Link to={pathTo(c.label)} className="text-stone-900 dark:text-stone-50 hover:text-accent-500 dark:hover:text-accent-300 transition-colors">
                        {c.label}
                      </Link>
                    </h3>
                    <p className="mt-1 text-[14px] text-stone-600 dark:text-stone-400">{growthText(c, report)}</p>
                  </div>
                  {days.length > 0 && (
                    <Sparkline paperDates={days} endDate={report.report_date} width={112} height={32} className="shrink-0 mt-1 text-accent-500 dark:text-accent-300" />
                  )}
                </div>
                {old && <p className="mt-2 text-[15px] leading-[1.6] text-stone-700 dark:text-stone-300 max-w-[70ch]">{c.one_line}</p>}
                <ul className="mt-3 space-y-1.5">
                  {c.sample_paper_ids.slice(0, PAPERS_SHOWN).map((id) => (
                    <li key={id} className="text-[15px] leading-[1.45]">
                      <a href={`https://arxiv.org/abs/${id}`} target="_blank" rel="noopener noreferrer" className={link}>
                        {report.paper_index[id]?.title || id}
                      </a>
                    </li>
                  ))}
                </ul>
                <Link to={pathTo(c.label)} className="inline-block mt-3 text-[14px] text-stone-600 dark:text-stone-400 underline underline-offset-4 decoration-stone-300 dark:decoration-stone-600 hover:text-stone-900 dark:hover:text-stone-100">
                  {old ? 'Read the analysis' : 'More on this topic'}
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      {patterns.length > 0 && (
        <section>
          <SectionHead
            title={old ? 'Patterns across topics' : 'New phrases'}
            note={old ? undefined : 'Terms that suddenly appear in many more abstracts, across at least two topics.'}
          />
          <dl className="divide-y divide-stone-200 dark:divide-stone-800">
            {patterns.map((m) => (
              <div key={m.name} className="py-5">
                <dt className="font-serif font-semibold text-[19px] leading-[1.3] text-stone-900 dark:text-stone-50">{m.name}</dt>
                <dd className="mt-1.5 text-[15px] leading-[1.6] text-stone-700 dark:text-stone-300 max-w-[70ch] space-y-2">
                  <p>{old ? humanizeClusterRefs(m.summary, report.clusters) : phraseText(m.summary)}</p>
                  {m.so_what && <p>{humanizeClusterRefs(m.so_what, report.clusters)}</p>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

/** "“x” appears in 54 papers from the last four weeks, against about 5.5 per four weeks before (...)." → plain words */
function phraseText(summary: string): string {
  const m = summary.match(/appears in (\d+) papers from the last four weeks, against about ([\d.]+) per four weeks before/);
  if (!m) return summary;
  const where = summary.match(/It shows up mainly in (.+)\.$/);
  const before = Math.round(Number(m[2]));
  return `${m[1]} papers in the last four weeks, up from ${before < 1 ? 'almost none' : `about ${before}`} in a typical four weeks before.${where ? ` Mostly in ${where[1]}.` : ''}`;
}
