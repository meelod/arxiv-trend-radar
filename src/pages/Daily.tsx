import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Briefing, TopicPaper, listBriefings, loadBriefing, loadLatestBriefing, loadTopic, writtenByLLM } from '../lib/data';
import { AllPapers } from '../components/AllPapers';
import { DatedHeader } from '../components/Calendar';
import { PaperList, PaperRow, SectionHead } from '../components/PaperRow';
import { Skeleton } from '../components/Skeleton';
import { ago, longDate } from '../lib/dates';
import { getHideRead, isRead, setHideRead } from '../lib/state';
import { useStateVersion } from '../lib/useLocalState';

const POLICY_SHOWN = 5;
const link = 'text-accent-500 dark:text-accent-300 hover:underline underline-offset-2';

export default function Daily() {
  const [params, setParams] = useSearchParams();
  const [dates, setDates] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [policy, setPolicy] = useState<TopicPaper[]>([]);
  const [error, setError] = useState<string | null>(null);
  useStateVersion(); // re-render when a paper is marked read
  const hideRead = getHideRead();
  const wanted = params.get('date');

  useEffect(() => {
    listBriefings()
      .then((files) => setDates(files.map((f) => f.replace('.json', ''))))
      .catch(() => setError('The list of briefings could not be loaded. Try refreshing.'))
      .finally(() => setLoaded(true));
    loadTopic('ai-policy').then((t) => setPolicy(t.papers)).catch(() => { /* the section is simply left out */ });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (wanted ? loadBriefing(`${wanted}.json`) : loadLatestBriefing())
      .then((b) => {
        if (cancelled) return;
        if (b) setBriefing(b);
        setError(null);
      })
      .catch(() => { if (!cancelled) setError('That briefing could not be loaded.'); });
    return () => { cancelled = true; };
  }, [wanted]);

  if (error) {
    return (
      <div className="card space-y-2 text-stone-700 dark:text-stone-300">
        <p>{error}</p>
        {wanted && <Link to="/" className={link}>Go to the latest briefing</Link>}
      </div>
    );
  }
  if (loaded && dates.length === 0) return <div className="card">No briefings yet. The first one appears after the daily job runs.</div>;
  if (!briefing) return <Skeleton variant="daily" />;

  const old = writtenByLLM(briefing.model);
  const index = briefing.paper_index;
  const show = (id: string) => !(hideRead && isRead(id));
  const picked = new Set(briefing.top_picks.map((p) => p.arxiv_id));
  const policyToday = policy.filter((p) => p.date === briefing.date && !picked.has(p.id)).sort((a, b) => b.score - a.score);

  return (
    <div className="space-y-12">
      <DatedHeader
        title={longDate(briefing.date)}
        note={briefing.date === dates[0] ? `Latest briefing, ${ago(briefing.date)}` : undefined}
        dates={dates}
        selected={briefing.date}
        onSelect={(d) => setParams(d === dates[0] ? {} : { date: d })}
      >
        {old ? briefing.executive_overview : `${briefing.headline}.`}
      </DatedHeader>

      {briefing.top_picks.length > 0 && (
        <section>
          <SectionHead title="Top picks">
            <label className="inline-flex shrink-0 items-center gap-2 text-[14px] text-stone-600 dark:text-stone-400 cursor-pointer select-none">
              <input type="checkbox" checked={hideRead} onChange={(e) => setHideRead(e.target.checked)} className="accent-accent-500" />
              Hide read
            </label>
          </SectionHead>
          <PaperList>
            {briefing.top_picks.filter((p) => show(p.arxiv_id)).map((p) => (
              <PaperRow
                key={p.arxiv_id}
                id={p.arxiv_id}
                title={p.title}
                authors={index[p.arxiv_id]?.authors}
                categories={index[p.arxiv_id]?.categories}
                summary={p.plain_english || p.why_it_matters}
                notes={[p.interest ? `Picked for ${p.interest}` : old && p.plain_english ? p.why_it_matters : null]}
                date={briefing.date}
              />
            ))}
          </PaperList>
        </section>
      )}

      {policyToday.length > 0 && (
        <section>
          <SectionHead title="AI policy">
            <Link to="/topics/ai-policy" className={`${link} text-[14px] shrink-0`}>{policyToday.length > POLICY_SHOWN ? 'See them all' : 'Earlier papers'}</Link>
          </SectionHead>
          <PaperList>
            {policyToday.filter((p) => show(p.id)).slice(0, POLICY_SHOWN).map((p) => (
              <PaperRow
                key={p.id}
                id={p.id}
                title={p.title}
                authors={p.authors}
                nAuthors={p.n_authors}
                categories={p.categories}
                summary={p.summary}
                date={p.date}
              />
            ))}
          </PaperList>
        </section>
      )}

      {briefing.themes.length > 0 && (
        <section>
          <SectionHead title="What the day was about" />
          <div className="divide-y divide-stone-200 dark:divide-stone-800">
            {briefing.themes.map((t) => (
              <div key={t.name} className="py-5">
                <h3 className="font-serif font-semibold text-[19px] leading-[1.3] text-stone-900 dark:text-stone-50">{t.name}</h3>
                {old ? (
                  <p className="mt-2 text-[15px] leading-[1.6] text-stone-700 dark:text-stone-300 max-w-[70ch]">{t.summary}</p>
                ) : (
                  <p className="mt-1 text-[13px] text-stone-600 dark:text-stone-400">{t.summary.split('. ')[0]}</p>
                )}
                <ul className="mt-2 space-y-1.5">
                  {t.paper_ids.slice(0, 3).map((id) => (
                    <li key={id} className="text-[15px] leading-[1.45]">
                      <a href={`https://arxiv.org/abs/${id}`} target="_blank" rel="noopener noreferrer" className={link}>
                        {index[id]?.title || id}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {briefing.worth_noting.length > 0 && (
        <section>
          <SectionHead title="Also worth a look" />
          <PaperList>
            {briefing.worth_noting.filter((w) => show(w.arxiv_id)).map((w) => (
              <PaperRow
                key={w.arxiv_id}
                id={w.arxiv_id}
                title={index[w.arxiv_id]?.title || w.arxiv_id}
                authors={index[w.arxiv_id]?.authors}
                categories={index[w.arxiv_id]?.categories}
                date={briefing.date}
              />
            ))}
          </PaperList>
        </section>
      )}

      <AllPapers date={briefing.date} />
    </div>
  );
}
