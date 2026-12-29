import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TrendsReport, loadTrends, slugifyLabel } from '../lib/data';
import { PaperList, PaperRow, SectionHead } from '../components/PaperRow';
import { Skeleton } from '../components/Skeleton';
import { Sparkline } from '../components/Sparkline';
import { growthText } from '../lib/growth';
import { addDays, mediumDate, weekEnding } from '../lib/dates';

const link = 'text-accent-500 dark:text-accent-300 hover:underline underline-offset-2';

export default function TrendCluster() {
  const { date = '', slug = '' } = useParams();
  const [report, setReport] = useState<TrendsReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setFailed(false);
    loadTrends(`${date}.json`)
      .then((r) => { if (!cancelled) setReport(r); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [date]);

  const c = report?.clusters.find((x) => slugifyLabel(x.label) === slug);
  useEffect(() => {
    if (!c) return;
    document.title = `${c.label} · arxiv radar`;
    return () => { document.title = 'arxiv radar'; };
  }, [c]);

  if (!report && !failed) return <Skeleton variant="cluster" />;
  if (!report || !c) {
    return (
      <div className="card space-y-2 text-stone-700 dark:text-stone-300">
        <p>{failed ? 'That report could not be loaded.' : 'That topic is not in this report.'}</p>
        <Link to="/trends" className={link}>Go to the latest report</Link>
      </div>
    );
  }

  const index = report.paper_index;
  const days = (c.all_paper_ids || []).map((id) => index[id]?.date).filter((d): d is string => !!d);
  const rising = c.rising_terms || [];
  const analysis: [string, string][] = c.existing_landscape
    ? [
        ['Who already works on this', c.existing_landscape],
        ['What is missing', c.research_industry_gap],
        ['Why now', c.why_now],
        ['Risks', c.risks],
      ]
    : [];
  const seminal = c.seminal_paper_id;
  const cites = c.seminal_citations ?? 0;

  return (
    <div className="space-y-12">
      <header className="space-y-5">
        <p className="text-[14px] text-stone-600 dark:text-stone-400">
          <Link to={`/trends?date=${date}`} className={link}>← All topics, {weekEnding(date)}</Link>
        </p>
        <h1 className="h-display text-[32px] sm:text-[44px]">{c.label}</h1>
        <p className="text-[17px] leading-[1.65] text-stone-800 dark:text-stone-200 max-w-[68ch]">
          {growthText(c, report)}.{' '}
          {c.existing_landscape ? c.one_line : `Common terms: ${c.keywords.join(', ')}.`}
        </p>
        {days.length > 0 && (
          <figure className="space-y-2">
            <Sparkline paperDates={days} endDate={date} width={360} height={72} className="max-w-full text-accent-500 dark:text-accent-300" />
            <figcaption className="text-[13px] text-stone-600 dark:text-stone-400">
              Papers per week, {mediumDate(addDays(date, -83))} to {mediumDate(date)}
            </figcaption>
          </figure>
        )}
      </header>

      {analysis.length > 0 && (
        <section>
          <SectionHead title="Analysis" note="Written by an AI model in this older report, partly from memory. Check any claim before you use it." />
          <div className="py-5 space-y-5">
            {analysis.map(([name, text]) => (
              <div key={name}>
                <h3 className="font-semibold text-[15px] text-stone-900 dark:text-stone-100">{name}</h3>
                <p className="mt-1 text-[15px] leading-[1.65] text-stone-700 dark:text-stone-300 max-w-[70ch]">{text}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionHead title={c.existing_landscape ? 'Representative papers' : 'Recent papers to start with'} note="The papers closest to the center of this topic." />
        <PaperList>
          {c.sample_paper_ids.map((id) => (
            <PaperRow
              key={id}
              id={id}
              title={index[id]?.title || id}
              authors={index[id]?.authors}
              categories={index[id]?.categories}
              summary={c.lead_quote?.paper_id === id ? c.lead_quote.text : undefined}
              notes={[index[id]?.date && mediumDate(index[id].date!)]}
              date={index[id]?.date}
            />
          ))}
        </PaperList>
      </section>

      {seminal && cites > 0 && (
        <section>
          <SectionHead title="Most cited paper" />
          <PaperList>
            <PaperRow
              id={seminal}
              title={index[seminal]?.title || seminal}
              authors={index[seminal]?.authors}
              categories={index[seminal]?.categories}
              notes={[`${cites.toLocaleString()} citation${cites === 1 ? '' : 's'}`, index[seminal]?.date && mediumDate(index[seminal].date!)]}
              date={index[seminal]?.date}
            />
          </PaperList>
        </section>
      )}

      {rising.length > 0 && (
        <section>
          <SectionHead title="Phrases on the rise here" note="Papers in this topic that use the phrase." />
          <table className="w-full max-w-[520px] mt-3 text-[15px] text-stone-800 dark:text-stone-200">
            <thead>
              <tr className="text-left text-[13px] text-stone-600 dark:text-stone-400">
                <th className="font-normal py-2">Phrase</th>
                <th className="font-normal py-2 text-right">Last 4 weeks</th>
                <th className="font-normal py-2 pl-4 text-right">Typical 4 weeks before</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
              {rising.map((t) => (
                <tr key={t.term}>
                  <td className="py-2">{t.term}</td>
                  <td className="py-2 text-right tabular-nums">{t.recent}</td>
                  <td className="py-2 pl-4 text-right tabular-nums">{Math.round(t.prior_4wk)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {c.maturity && (
        <section>
          <SectionHead title="How close to use" />
          <p className="mt-4 text-[15px] leading-[1.65] text-stone-700 dark:text-stone-300 max-w-[70ch]">{c.maturity}</p>
        </section>
      )}
    </div>
  );
}
