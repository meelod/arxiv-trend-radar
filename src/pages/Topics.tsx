import { useEffect, useMemo, useState } from 'react';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';
import { TopicFile, TopicMeta, TopicPaper, listTopics, loadTopic } from '../lib/data';
import { DatedHeader } from '../components/Calendar';
import { PaperList, PaperRow, SectionHead } from '../components/PaperRow';
import { Skeleton } from '../components/Skeleton';
import { longDate, mediumDate, shortDay } from '../lib/dates';
import { getHideRead, isRead, setHideRead } from '../lib/state';
import { useStateVersion } from '../lib/useLocalState';

const PAGE = 40;
const SORTS = [
  { key: 'new', label: 'Newest' },
  { key: 'match', label: 'Closest match' },
  { key: 'cited', label: 'Most cited' },
];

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
      <h3 className="font-semibold text-[15px] text-stone-900 dark:text-stone-100 mb-2">{title}</h3>
      <ul className="text-[15px]">
        {rows.map(([name, n]) => (
          <li key={name} className="flex items-baseline justify-between gap-3 border-b border-stone-200 dark:border-stone-800 py-1.5">
            <span className="text-stone-800 dark:text-stone-200 truncate">{name}</span>
            <span className="shrink-0 text-[13px] tabular-nums text-stone-600 dark:text-stone-400">{n} papers</span>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section>
      <SectionHead
        title="Who is publishing"
        note="First and last authors of two or more papers in the list above. Institutions are known for only some papers, and a common name can be more than one person."
      />
      <div className={`mt-5 grid grid-cols-1 gap-8 ${places.length && authors.length ? 'sm:grid-cols-2' : ''}`}>
        {authors.length > 0 && <List title="First and last authors" rows={authors} />}
        {places.length > 0 && <List title="Institutions" rows={places} />}
      </div>
    </section>
  );
}

function Row({ p, showDate }: { p: TopicPaper; showDate: boolean }) {
  const where = (p.affiliations || []).slice(0, 2).join(', ');
  return (
    <PaperRow
      id={p.id}
      title={p.title}
      authors={p.authors}
      nAuthors={p.n_authors}
      categories={p.categories}
      summary={p.summary}
      notes={[showDate && mediumDate(p.date), (p.subtopics || []).join(', '), where, !!p.citations && `${p.citations} citation${p.citations === 1 ? '' : 's'}`]}
      date={p.date}
    />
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
  const day = params.get('day');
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

  useEffect(() => {
    if (topic) document.title = `${topic.name} papers on arXiv · arxiv radar`;
  }, [topic]);

  // Everything that matches the search, for every day: this is what the calendar shows.
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (topic?.papers || []).filter(
      (p) => !q || `${p.title} ${p.summary} ${p.authors.join(' ')} ${(p.affiliations || []).join(' ')}`.toLowerCase().includes(q),
    );
  }, [topic, query]);

  const areaCounts = useMemo(() => {
    const m = new Map<string, number>();
    found.forEach((p) => (p.subtopics || []).forEach((s) => m.set(s, (m.get(s) || 0) + 1)));
    return m;
  }, [found]);
  const inArea = useMemo(() => found.filter((p) => !area || (p.subtopics || []).includes(area)), [found, area]);
  const dates = useMemo(() => [...new Set(inArea.map((p) => p.date))], [inArea]);

  const papers = useMemo(() => {
    const rows = day ? inArea.filter((p) => p.date === day) : inArea;
    if (sort === 'match') return [...rows].sort((a, b) => b.score - a.score);
    if (sort === 'cited') return [...rows].sort((a, b) => (b.citations || 0) - (a.citations || 0) || b.date.localeCompare(a.date));
    return rows;
  }, [inArea, day, sort]);
  const visible = hideRead ? papers.filter((p) => !isRead(p.id)) : papers;

  const page = visible.slice(0, shown);
  const year = (topic?.to || '').slice(0, 4);
  const days: [string, TopicPaper[]][] = [];
  if (sort === 'new') {
    for (const p of page) {
      if (days[days.length - 1]?.[0] !== p.date) days.push([p.date, []]);
      days[days.length - 1][1].push(p);
    }
  }

  return (
    <div className="space-y-8">
      <nav className="flex flex-wrap gap-x-5 gap-y-2 text-[14px]" aria-label="Topics">
        {topics.map((t) => (
          <NavLink
            key={t.slug}
            to={`/topics/${t.slug}`}
            className={({ isActive }) =>
              isActive || t.slug === slug
                ? 'text-stone-900 dark:text-stone-50 font-medium underline decoration-accent-500 decoration-2 underline-offset-4'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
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
          <DatedHeader title={topic.name} note={topic.to ? `Updated ${longDate(topic.to)}` : undefined} dates={dates} selected={day} onSelect={(d) => set('day', d)}>
            {topic.blurb}
          </DatedHeader>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => set('q', e.target.value)}
              placeholder="Search papers, people or places"
              aria-label="Search papers"
              className="select-clean h-11 w-full sm:w-auto sm:flex-1 sm:min-w-[260px]"
            />
            {topic.subtopics.length > 0 && (
              <select value={area ?? ''} onChange={(e) => set('area', e.target.value || null)} className="select-clean h-11 flex-1 min-w-0 sm:flex-none sm:w-[210px]" aria-label="Area">
                <option value="">All areas</option>
                {topic.subtopics.map((s) => <option key={s.name} value={s.name}>{s.name} ({areaCounts.get(s.name) || 0})</option>)}
              </select>
            )}
            <select value={sort} onChange={(e) => set('sort', e.target.value)} className="select-clean h-11" aria-label="Sort by">
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>

          <section>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[14px] text-stone-600 dark:text-stone-400">
              <p>
                {visible.length.toLocaleString()} paper{visible.length === 1 ? '' : 's'}
                {day && <> on {shortDay(day)}. <button type="button" onClick={() => set('day', null)} className="text-accent-500 dark:text-accent-300 hover:underline underline-offset-2">Show every day</button></>}
              </p>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" checked={hideRead} onChange={(e) => setHideRead(e.target.checked)} className="accent-accent-500" />
                Hide read
              </label>
            </div>
            {visible.length === 0 ? (
              <p className="py-10 text-stone-700 dark:text-stone-300">Nothing matches. Clear the search or pick another day.</p>
            ) : sort === 'new' ? (
              days.map(([d, rows]) => (
                <div key={d} className="mt-8">
                  <h2 className="sticky top-[50px] sm:top-[60px] z-10 bg-paper dark:bg-ink py-2.5 border-b border-stone-300 dark:border-stone-700 font-serif font-semibold text-[20px] text-stone-900 dark:text-stone-50">
                    {d.slice(0, 4) === year ? shortDay(d) : longDate(d)}
                  </h2>
                  <PaperList>{rows.map((p) => <Row key={p.id} p={p} showDate={false} />)}</PaperList>
                </div>
              ))
            ) : (
              <PaperList>{page.map((p) => <Row key={p.id} p={p} showDate />)}</PaperList>
            )}
            {visible.length > shown && (
              <button type="button" onClick={() => setShown(shown + PAGE)} className="select-clean h-10 mt-4">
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
