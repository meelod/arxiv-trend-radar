import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AnyReport, MeasuredReport, TrendsReport, humanizeClusterRefs, isMeasured, listTrends, loadLatestTrends, loadTrends, slugifyLabel,
} from '../lib/data';
import { Bars, weeksFromDates } from '../components/Bars';
import { DatedHeader } from '../components/Calendar';
import { SectionHead } from '../components/PaperRow';
import { Skeleton } from '../components/Skeleton';
import { addDays, ago, rangeText, weekEnding } from '../lib/dates';
import { growthText } from '../lib/growth';
import { PERIODS, Period, beforeText, chartWeeks, falling, growthLine, measure, papersIn, periodFrom, rising, spanFor, total, weekly } from '../lib/periods';

const PAPERS_SHOWN = 3;
const link = 'text-accent-500 dark:text-accent-300 hover:underline underline-offset-2';
const more = 'inline-block mt-3 text-[14px] text-stone-600 dark:text-stone-400 underline underline-offset-4 decoration-stone-300 dark:decoration-stone-600 hover:text-stone-900 dark:hover:text-stone-100';

export default function Trends() {
  const [params, setParams] = useSearchParams();
  const [dates, setDates] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [report, setReport] = useState<AnyReport | null>(null);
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

  const pickWeek = (d: string) => {
    const next = new URLSearchParams(params);
    next.delete('date');
    if (d !== dates[0]) next.set('date', d);
    setParams(next);
  };
  return isMeasured(report) ? (
    <Measured report={report} dates={dates} pickWeek={pickWeek} />
  ) : (
    <Written report={report} dates={dates} pickWeek={pickWeek} />
  );
}

function Measured({ report, dates, pickWeek }: { report: MeasuredReport; dates: string[]; pickWeek: (d: string) => void }) {
  const [params, setParams] = useSearchParams();
  const period = periodFrom(params);
  const span = spanFor(report, period);
  const rows = useMemo(() => measure(report, span), [report, period]);
  const up = rising(rows);
  const down = falling(rows);

  const choose = (p: Period) => {
    const next = new URLSearchParams(params);
    if (p === 'month') next.delete('period');
    else next.set('period', p);
    setParams(next);
  };

  const query = new URLSearchParams(params);
  query.delete('date');
  const pathTo = (label: string) => `/trends/${report.report_date}/${slugifyLabel(label)}${query.size ? `?${query}` : ''}`;
  const weeks = chartWeeks(period);

  return (
    <div className="space-y-12">
      <div className="space-y-6">
        <div role="radiogroup" aria-label="Period" className="inline-flex max-w-full rounded-full border border-stone-300 dark:border-stone-700 p-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={period === p.key}
              onClick={() => choose(p.key)}
              className={`px-3 sm:px-4 h-9 rounded-full text-[14px] whitespace-nowrap transition-colors ${
                period === p.key
                  ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900 font-medium'
                  : 'text-stone-700 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <DatedHeader
          week
          title={rangeText(span.from, span.to)}
          note={report.report_date === dates[0] ? `Latest report, ${ago(report.report_date)}` : undefined}
          dates={dates}
          selected={report.report_date}
          range={span}
          onSelect={pickWeek}
        >
          {total(report, span).toLocaleString()} new papers, compared with {beforeText(period)}.
        </DatedHeader>
      </div>

      <section>
        <SectionHead title="Topics on the rise" note="Fastest growing first. Bars show papers per week, with this period in full color." />
        {up.length === 0 && <p className="py-6 text-stone-700 dark:text-stone-300">No topic grew clearly in this period. Try a longer one.</p>}
        <ol className="divide-y divide-stone-200 dark:divide-stone-800">
          {up.map((m) => (
            <li key={m.topic.id} className="py-6">
              <div className="flex items-start justify-between gap-5">
                <div className="min-w-0">
                  <h3 className="font-serif font-semibold text-[21px] leading-[1.25] tracking-tight">
                    <Link to={pathTo(m.topic.label)} className="text-stone-900 dark:text-stone-50 hover:text-accent-500 dark:hover:text-accent-300 transition-colors">
                      {m.topic.label}
                    </Link>
                  </h3>
                  <p className="mt-1 text-[14px] text-stone-600 dark:text-stone-400">{growthLine(m)}</p>
                </div>
                <Bars
                  className="shrink-0 mt-1"
                  label={`Papers per week over ${weeks} weeks`}
                  values={weekly(report, m.topic, weeks).map((w) => ({ n: w.n, on: w.end >= span.from && addDays(w.end, -6) <= span.to }))}
                />
              </div>
              <ul className="mt-3 space-y-1.5">
                {papersIn(report, m.topic, span, PAPERS_SHOWN).map((id) => (
                  <li key={id} className="text-[15px] leading-[1.45]">
                    <a href={`https://arxiv.org/abs/${id}`} target="_blank" rel="noopener noreferrer" className={link}>{report.paper_index[id].title}</a>
                  </li>
                ))}
              </ul>
              <Link to={pathTo(m.topic.label)} className={more}>More on this topic</Link>
            </li>
          ))}
        </ol>
      </section>

      {down.length > 0 && (
        <section>
          <SectionHead title="Losing ground" />
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {down.map((m) => (
              <li key={m.topic.id} className="py-4">
                <Link to={pathTo(m.topic.label)} className="font-serif font-semibold text-[18px] leading-[1.3] text-stone-900 dark:text-stone-50 hover:text-accent-500 dark:hover:text-accent-300">{m.topic.label}</Link>
                <p className="mt-0.5 text-[14px] text-stone-600 dark:text-stone-400">{growthLine(m)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {period === 'month' && report.phrases.length > 0 && (
        <section>
          <SectionHead title="New phrases" note="Terms suddenly appearing in many more papers." />
          <dl className="divide-y divide-stone-200 dark:divide-stone-800">
            {report.phrases.map((p) => (
              <div key={p.term} className="py-4">
                <dt className="font-serif font-semibold text-[18px] leading-[1.3] text-stone-900 dark:text-stone-50">{p.term}</dt>
                <dd className="mt-1 text-[15px] leading-[1.6] text-stone-700 dark:text-stone-300 max-w-[70ch]">
                  {p.recent} papers this month, up from {p.prior_4wk < 1 ? 'almost none' : `about ${Math.round(p.prior_4wk)}`} in a typical month before.
                  Mostly in {p.topics.join('; ')}.
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

/** Reports up to July 19, 2026, written by an LLM. They cover one fixed period. */
function Written({ report, dates, pickWeek }: { report: TrendsReport; dates: string[]; pickWeek: (d: string) => void }) {
  const topics = [...report.clusters].sort((a, b) => b.growth_ratio - a.growth_ratio);
  const patterns = report.macro_patterns ?? [];
  const pathTo = (label: string) => `/trends/${report.report_date}/${slugifyLabel(label)}`;
  return (
    <div className="space-y-12">
      <DatedHeader week title={weekEnding(report.report_date)} note="Written by an AI model. Newer reports are measured instead." dates={dates} selected={report.report_date} onSelect={pickWeek}>
        {humanizeClusterRefs(report.overview, report.clusters)}
      </DatedHeader>
      <section>
        <SectionHead title="Topics" note="Bars show papers per week." />
        <ol className="divide-y divide-stone-200 dark:divide-stone-800">
          {topics.map((c) => (
            <li key={c.cluster_id} className="py-6">
              <div className="flex items-start justify-between gap-5">
                <div className="min-w-0">
                  <h3 className="font-serif font-semibold text-[21px] leading-[1.25] tracking-tight">
                    <Link to={pathTo(c.label)} className="text-stone-900 dark:text-stone-50 hover:text-accent-500 dark:hover:text-accent-300 transition-colors">{c.label}</Link>
                  </h3>
                  <p className="mt-1 text-[14px] text-stone-600 dark:text-stone-400">{growthText(c, report)}</p>
                </div>
                <Bars className="shrink-0 mt-1" label="Papers per week over 12 weeks" values={weeksFromDates((c.all_paper_ids || []).flatMap((id) => report.paper_index[id]?.date ?? []), report.report_date)} />
              </div>
              <p className="mt-2 text-[15px] leading-[1.6] text-stone-700 dark:text-stone-300 max-w-[70ch]">{c.one_line}</p>
              <Link to={pathTo(c.label)} className={more}>Read the analysis</Link>
            </li>
          ))}
        </ol>
      </section>
      {patterns.length > 0 && (
        <section>
          <SectionHead title="Patterns across topics" />
          <dl className="divide-y divide-stone-200 dark:divide-stone-800">
            {patterns.map((m) => (
              <div key={m.name} className="py-5">
                <dt className="font-serif font-semibold text-[19px] leading-[1.3] text-stone-900 dark:text-stone-50">{m.name}</dt>
                <dd className="mt-1.5 text-[15px] leading-[1.6] text-stone-700 dark:text-stone-300 max-w-[70ch] space-y-2">
                  <p>{humanizeClusterRefs(m.summary, report.clusters)}</p>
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
