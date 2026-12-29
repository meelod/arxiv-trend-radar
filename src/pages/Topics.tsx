import { useEffect, useMemo, useState } from 'react';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';
import { TopicFile, TopicMeta, TopicPaper, listTopics, loadTopic } from '../lib/data';
import { labelWithCode } from '../lib/categories';
import { StarButton } from '../components/StarButton';
import { ReadButton } from '../components/ReadButton';
import { Skeleton } from '../components/Skeleton';
import { Tooltip } from '../components/Tooltip';
import { getHideRead, isRead } from '../lib/state';
import { useStateVersion } from '../lib/useLocalState';

const PAGE = 40;
const RANGES = [
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
  { key: 'all', label: 'All dates' },
];
const SORTS = [
  { key: 'new', label: 'Newest' },
  { key: 'match', label: 'Closest match' },
  { key: 'cited', label: 'Most cited' },
];

const HOW =
  "A paper is included when its abstract is close in meaning to the topic's description and uses the topic's vocabulary, or when one of those signals is very strong. Sub-areas come from keywords. No LLM is involved, so expect a few misfits and a few misses.";
const PEOPLE_TIP =
  'First and last authors with at least two papers in the current filter. Institutions come from Semantic Scholar, which knows them for only some papers. Common names can merge different people.';

const chip = (on: boolean) =>
  `text-[12px] px-2.5 py-1 rounded-full border transition-colors ${
    on
      ? 'bg-accent-50 dark:bg-accent-500/10 text-accent-700 dark:text-accent-300 border-accent-200 dark:border-accent-500/30'
      : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-stone-700 hover:bg-stone-200 dark:hover:bg-stone-700'
  }`;

function daysBefore(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function Help({ tip }: { tip: string }) {
  return (
    <Tooltip text={tip}>
      <span
        className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full border border-stone-300 dark:border-stone-600 text-[9px] font-semibold text-stone-500 dark:text-stone-400 cursor-help leading-none ml-2"
        aria-label="How this section is generated"
      >
        ?
      </span>
    </Tooltip>
  );
}

function People({ papers }: { papers: TopicPaper[] }) {
  const { authors, places } = useMemo(() => {
    const a = new Map<string, number>();
    const p = new Map<string, number>();
    for (const x of papers) {
      const lead = new Set([x.authors[0], x.n_authors <= x.authors.length ? x.authors[x.authors.length - 1] : undefined]);
      lead.forEach((n) => n && a.set(n, (a.get(n) || 0) + 1));
      (x.affiliations || []).forEach((n) => p.set(n, (p.get(n) || 0) + 1));
    }
    const top = (m: Map<string, number>) =>
      [...m.entries()].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 10);
    return { authors: top(a), places: top(p) };
  }, [papers]);
  if (authors.length === 0 && places.length === 0) return null;

  const List = ({ title, rows }: { title: string; rows: [string, number][] }) => (
    <div>
      <h3 className="eyebrow mb-3">{title}</h3>
      <ul className="text-[13px]">
        {rows.map(([name, n]) => (
          <li key={name} className="flex items-baseline justify-between gap-3 border-b border-dotted border-stone-200 dark:border-stone-800 py-1">
            <span className="text-stone-800 dark:text-stone-200 truncate">{name}</span>
            <span className="font-mono text-[12px] tabular-nums text-stone-500 dark:text-stone-400">{n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section className="card">
      <h2 className="h-section mb-4 flex items-center">Who is publishing<Help tip={PEOPLE_TIP} /></h2>
      <div className={`grid grid-cols-1 gap-8 ${places.length && authors.length ? 'sm:grid-cols-2' : ''}`}>
        {authors.length > 0 && <List title="First and last authors" rows={authors} />}
        {places.length > 0 && <List title="Institutions" rows={places} />}
      </div>
    </section>
  );
}

function Paper({ p }: { p: TopicPaper }) {
  const abs = `https://arxiv.org/abs/${p.id}`;
  const authors =
    p.n_authors <= 4 ? p.authors.join(', ') : `${p.authors.slice(0, 3).join(', ')} and ${p.n_authors - 3} others`;
  return (
    <li className={`py-5 flex items-start gap-3 ${isRead(p.id) ? 'opacity-55' : ''}`}>
      <div className="flex-1 min-w-0">
        <a href={abs} target="_blank" rel="noopener noreferrer" className="group">
          <h3 className="font-serif font-semibold text-[18px] leading-[1.3] tracking-tight text-stone-900 dark:text-stone-50 group-hover:text-accent-500 transition-colors">
            {p.title}
          </h3>
        </a>
        <p className="text-[12px] text-stone-500 dark:text-stone-400 mt-1">
          {authors}
          {p.affiliations && p.affiliations.length > 0 && <> · {p.affiliations.slice(0, 2).join(', ')}</>}
        </p>
        {p.summary && <p className="text-[14px] leading-[1.6] text-stone-700 dark:text-stone-300 mt-2 max-w-[72ch]">{p.summary}</p>}
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400">
          <span className="font-mono tabular-nums">{p.date}</span>
          <span className="font-mono">{p.id}</span>
          {p.categories[0] && <span className="pill-mono" title={labelWithCode(p.categories[0])}>{p.categories[0]}</span>}
          {(p.subtopics || []).map((s) => <span key={s}>{s}</span>)}
          {!!p.citations && <span className="font-mono tabular-nums">{p.citations} citation{p.citations === 1 ? '' : 's'}</span>}
        </p>
      </div>
      <div className="flex flex-col gap-1 shrink-0">
        <StarButton entry={{ id: p.id, title: p.title, authors: p.authors, abs, categories: p.categories, paper_date: p.date, reason: p.summary }} />
        <ReadButton id={p.id} />
      </div>
    </li>
  );
}

export default function Topics() {
  const { slug = 'ai-policy' } = useParams();
  const [params, setParams] = useSearchParams();
  const [topics, setTopics] = useState<TopicMeta[]>([]);
  const [topic, setTopic] = useState<TopicFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  useStateVersion();
  const hideRead = getHideRead();

  const area = params.get('area');
  const range = params.get('range') ?? '90';
  const sort = params.get('sort') ?? 'new';
  const query = params.get('q') ?? '';
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setShown(PAGE);
  };

  useEffect(() => {
    listTopics().then(setTopics).catch(() => { /* the topic itself still loads */ });
  }, []);
  useEffect(() => {
    let cancelled = false;
    setTopic(null);
    setError(null);
    setShown(PAGE);
    loadTopic(slug)
      .then((t) => { if (!cancelled) setTopic(t); })
      .catch(() => { if (!cancelled) setError('That topic could not be loaded.'); });
    return () => { cancelled = true; };
  }, [slug]);

  const inRange = useMemo(() => {
    if (!topic) return [];
    const from = range === 'all' || !topic.to ? '' : daysBefore(topic.to, Number(range));
    const q = query.trim().toLowerCase();
    return topic.papers.filter(
      (p) => p.date > from && (!q || `${p.title} ${p.summary} ${p.authors.join(' ')} ${(p.affiliations || []).join(' ')}`.toLowerCase().includes(q)),
    );
  }, [topic, range, query]);

  const areaCounts = useMemo(() => {
    const m = new Map<string, number>();
    inRange.forEach((p) => (p.subtopics || []).forEach((s) => m.set(s, (m.get(s) || 0) + 1)));
    return m;
  }, [inRange]);

  const papers = useMemo(() => {
    const rows = inRange.filter((p) => !area || (p.subtopics || []).includes(area));
    if (sort === 'match') return [...rows].sort((a, b) => b.score - a.score);
    if (sort === 'cited') return [...rows].sort((a, b) => (b.citations || 0) - (a.citations || 0) || b.date.localeCompare(a.date));
    return rows;
  }, [inRange, area, sort]);
  const visible = hideRead ? papers.filter((p) => !isRead(p.id)) : papers;

  return (
    <div className="space-y-8">
      <nav className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]" aria-label="Topics">
        {topics.map((t) => (
          <NavLink
            key={t.slug}
            to={`/topics/${t.slug}`}
            className={({ isActive }) =>
              isActive || t.slug === slug
                ? 'text-stone-900 dark:text-stone-50 font-medium underline decoration-accent-500 decoration-2 underline-offset-4'
                : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
            }
          >
            {t.name}
          </NavLink>
        ))}
      </nav>

      {error && <div className="card text-stone-600 dark:text-stone-300">{error}</div>}
      {!error && !topic && <Skeleton variant="inline" />}
      {topic && (
        <>
          <header className="space-y-3">
            <h1 className="h-display text-[34px] sm:text-[40px]">{topic.name}</h1>
            <p className="text-stone-600 dark:text-stone-400 text-[16px] leading-[1.6] max-w-[62ch]">
              {topic.blurb}
              <Help tip={HOW} />
            </p>
          </header>

          <div className="space-y-4 border-y border-stone-200/80 dark:border-stone-800/80 py-5">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={query}
                onChange={(e) => set('q', e.target.value)}
                placeholder="Search title, summary, author or institution"
                aria-label="Search papers"
                className="select-clean flex-1 min-w-[220px]"
              />
              <select value={range} onChange={(e) => set('range', e.target.value)} className="select-clean" aria-label="Date range">
                {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
              <select value={sort} onChange={(e) => set('sort', e.target.value)} className="select-clean" aria-label="Sort by">
                {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
            {topic.subtopics.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={!area} onClick={() => set('area', null)} className={chip(!area)}>
                  All areas <span className="font-mono tabular-nums opacity-70">{inRange.length}</span>
                </button>
                {topic.subtopics.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    aria-pressed={area === s.name}
                    onClick={() => set('area', area === s.name ? null : s.name)}
                    className={chip(area === s.name)}
                  >
                    {s.name} <span className="font-mono tabular-nums opacity-70">{areaCounts.get(s.name) || 0}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <section>
            <p className="text-[13px] text-stone-500 dark:text-stone-400">
              <span className="font-mono tabular-nums">{visible.length.toLocaleString()}</span> paper{visible.length === 1 ? '' : 's'}
              {topic.to && <> · updated through <span className="font-mono tabular-nums">{topic.to}</span></>}
            </p>
            {visible.length === 0 ? (
              <p className="py-10 text-stone-600 dark:text-stone-400">Nothing matches. Try all dates, or clear the search.</p>
            ) : (
              <ul className="divide-y divide-stone-200/70 dark:divide-stone-800/70">
                {visible.slice(0, shown).map((p) => <Paper key={p.id} p={p} />)}
              </ul>
            )}
            {visible.length > shown && (
              <button type="button" onClick={() => setShown(shown + PAGE)} className="select-clean mt-4">
                Show {Math.min(PAGE, visible.length - shown)} more
              </button>
            )}
          </section>

          <People papers={papers} />
        </>
      )}
    </div>
  );
}
