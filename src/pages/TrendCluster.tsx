import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AnyReport, MeasuredReport, MeasuredTopic, TrendCluster as WrittenTopic, TrendsReport, isMeasured, loadTrends, slugifyLabel } from '../lib/data';
import { Bars, weeksFromDates } from '../components/Bars';
import { PaperList, PaperRow, SectionHead } from '../components/PaperRow';
import { Skeleton } from '../components/Skeleton';
import { growthText } from '../lib/growth';
import { addDays, mediumDate, rangeText, weekEnding } from '../lib/dates';
import { beforeText, growthLine, measure, papersIn, periodFrom, spanFor, weekly } from '../lib/periods';

const link = 'text-accent-500 dark:text-accent-300 hover:underline underline-offset-2';
const PAPERS_SHOWN = 12;

export default function TrendCluster() {
  const { date = '', slug = '' } = useParams();
  const [report, setReport] = useState<AnyReport | null>(null);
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

  const rows: { label: string }[] = report ? (isMeasured(report) ? report.topics : report.clusters) : [];
  const topic = rows.find((x) => slugifyLabel(x.label) === slug);
  useEffect(() => {
    if (!topic) return;
    document.title = `${topic.label} · arxiv radar`;
    return () => { document.title = 'arxiv radar'; };
  }, [topic]);

  if (!report && !failed) return <Skeleton variant="cluster" />;
  if (!report || !topic) {
    return (
      <div className="card space-y-2 text-stone-700 dark:text-stone-300">
        <p>{failed ? 'That report could not be loaded.' : 'That topic is not in this report.'}</p>
        <Link to="/trends" className={link}>Go to the latest report</Link>
      </div>
    );
  }
  return isMeasured(report) ? (
    <Measured report={report} topic={topic as MeasuredTopic} />
  ) : (
    <Written report={report} c={topic as WrittenTopic} />
  );
}

function Measured({ report, topic }: { report: MeasuredReport; topic: MeasuredTopic }) {
  const [params] = useSearchParams();
  const period = periodFrom(params);
  const span = spanFor(report, period);
  const m = measure(report, span).find((x) => x.topic.id === topic.id)!;
  const weeks = weekly(report, topic, 26);
  const papers = papersIn(report, topic, span, PAPERS_SHOWN);
  const back = new URLSearchParams(params);
  back.set('date', report.report_date);

  return (
    <div className="space-y-12">
      <header className="space-y-5">
        <p className="text-[14px]"><Link to={`/trends?${back}`} className={link}>← All topics, {rangeText(span.from, span.to)}</Link></p>
        <h1 className="h-display text-[32px] sm:text-[44px]">{topic.label}</h1>
        <p className="text-[17px] leading-[1.65] text-stone-800 dark:text-stone-200 max-w-[68ch]">
          {growthLine(m)}, compared with {beforeText(period)}. Common terms: {topic.keywords.join(', ')}.
        </p>
        <figure className="space-y-2">
          <Bars width={480} height={80} className="max-w-full h-auto" label="Papers per week" values={weeks.map((w) => ({ n: w.n, on: w.end >= span.from && addDays(w.end, -6) <= span.to }))} />
          <figcaption className="text-[13px] text-stone-600 dark:text-stone-400">
            Papers per week, {mediumDate(addDays(weeks[0].end, -6))} to {mediumDate(report.report_date)}. This period is in full color.
          </figcaption>
        </figure>
      </header>

      <section>
        <SectionHead title="Papers to start with" note="The ones closest to the center of this topic in this period." />
        <PaperList>
          {papers.map((id) => {
            const p = report.paper_index[id];
            return <PaperRow key={id} id={id} title={p.title} authors={p.authors} nAuthors={p.n_authors} categories={p.categories} notes={[mediumDate(p.date)]} date={p.date} />;
          })}
        </PaperList>
      </section>

      {topic.rising_terms.length > 0 && (
        <section>
          <SectionHead title="Phrases on the rise here" note={`Papers in this topic that use the phrase, in the four weeks to ${mediumDate(report.report_date)}.`} />
          <table className="w-full max-w-[520px] mt-3 text-[15px] text-stone-800 dark:text-stone-200">
            <thead>
              <tr className="text-left text-[13px] text-stone-600 dark:text-stone-400">
                <th className="font-normal py-2">Phrase</th>
                <th className="font-normal py-2 text-right">Last 4 weeks</th>
                <th className="font-normal py-2 pl-4 text-right">Typical 4 weeks before</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
              {topic.rising_terms.map((t) => (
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

      <section>
        <SectionHead title="How close to use" />
        <p className="mt-4 text-[15px] leading-[1.65] text-stone-700 dark:text-stone-300 max-w-[70ch]">{topic.maturity}</p>
      </section>
    </div>
  );
}

/** A topic from an LLM-written report, July 19, 2026 or earlier. */
function Written({ report, c }: { report: TrendsReport; c: WrittenTopic }) {
  const date = report.report_date;
  const index = report.paper_index;
  const cites = c.seminal_citations ?? 0;
  const seminal = c.seminal_paper_id;
  const analysis: [string, string][] = [
    ['Who already works on this', c.existing_landscape],
    ['What is missing', c.research_industry_gap],
    ['Why now', c.why_now],
    ['Risks', c.risks],
  ];
  return (
    <div className="space-y-12">
      <header className="space-y-5">
        <p className="text-[14px]"><Link to={`/trends?date=${date}`} className={link}>← All topics, {weekEnding(date)}</Link></p>
        <h1 className="h-display text-[32px] sm:text-[44px]">{c.label}</h1>
        <p className="text-[17px] leading-[1.65] text-stone-800 dark:text-stone-200 max-w-[68ch]">{growthText(c, report)}. {c.one_line}</p>
        <figure className="space-y-2">
          <Bars width={480} height={80} className="max-w-full h-auto" label="Papers per week" values={weeksFromDates((c.all_paper_ids || []).flatMap((id) => index[id]?.date ?? []), date)} />
          <figcaption className="text-[13px] text-stone-600 dark:text-stone-400">Papers per week, {mediumDate(addDays(date, -83))} to {mediumDate(date)}</figcaption>
        </figure>
      </header>

      <section>
        <SectionHead title="Analysis" note="Written by an AI model, partly from memory. Check any claim before you use it." />
        <div className="py-5 space-y-5">
          {analysis.filter(([, text]) => text).map(([name, text]) => (
            <div key={name}>
              <h3 className="font-semibold text-[15px] text-stone-900 dark:text-stone-100">{name}</h3>
              <p className="mt-1 text-[15px] leading-[1.65] text-stone-700 dark:text-stone-300 max-w-[70ch]">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionHead title="Representative papers" />
        <PaperList>
          {c.sample_paper_ids.map((id) => (
            <PaperRow key={id} id={id} title={index[id]?.title || id} authors={index[id]?.authors} categories={index[id]?.categories} notes={[index[id]?.date && mediumDate(index[id].date!)]} date={index[id]?.date} />
          ))}
        </PaperList>
      </section>

      {seminal && cites > 0 && (
        <section>
          <SectionHead title="Most cited paper" />
          <PaperList>
            <PaperRow id={seminal} title={index[seminal]?.title || seminal} authors={index[seminal]?.authors} categories={index[seminal]?.categories} notes={[`${cites.toLocaleString()} citation${cites === 1 ? '' : 's'}`]} date={index[seminal]?.date} />
          </PaperList>
        </section>
      )}
    </div>
  );
}
