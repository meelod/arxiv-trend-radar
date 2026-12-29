import { useEffect, useMemo, useState } from 'react';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';
import { TopicFile, TopicMeta, TopicPaper, listTopics, loadTopic } from '../lib/data';
import { PaperList, PaperRow, SectionHead } from '../components/PaperRow';
import { Skeleton } from '../components/Skeleton';
import { ago, longDate, mediumDate, monthOf, shortDay } from '../lib/dates';
import { getHideRead, isRead, setHideRead } from '../lib/state';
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

const chip = (on: boolean) =>
  `text-[13px] px-3 py-1.5 rounded-full border transition-colors ${
    on
      ? 'bg-accent-50 dark:bg-accent-500/10 text-accent-700 dark:text-accent-300 border-accent-200 dark:border-accent-500/30'
      : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-stone-700 hover:bg-stone-200 dark:hover:bg-stone-700'
  }`;

function daysBefore(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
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
    const month = range.length === 7;
    const from = month || range === 'all' || !topic.to ? '' : daysBefore(topic.to, Number(range));
    const q = query.trim().toLowerCase();
    return topic.papers.filter(
      (p) => p.date > from && (!month || p.date.startsWith(range)) && (!q || `${p.title} ${p.summary} ${p.authors.join(' ')} ${(p.affiliations || []).join(' ')}`.toLowerCase().includes(q)),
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
  const months = useMemo(() => [...new Set((topic?.papers || []).map((p) => p.date.slice(0, 7)))].sort().reverse(), [topic]);
  const visible = hideRead ? papers.filter((p) => !isRead(p.id)) : papers;

  const page = visible.slice(0, shown);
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
          <header className="space-y-3">
            <h1 className="h-display text-[32px] sm:text-[44px]">{topic.name}</h1>
            <p className="text-stone-600 dark:text-stone-400 text-[16px] leading-[1.6] max-w-[62ch]">
              {topic.blurb}
            </p>
            {topic.to && <p className="text-[15px] text-stone-600 dark:text-stone-400">Updated through {mediumDate(topic.to)} ({ago(topic.to)})</p>}
          </header>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={query}
                onChange={(e) => set('q', e.target.value)}
                placeholder="Search title, summary, author or institution"
                aria-label="Search papers"
                className="select-clean h-10 w-full sm:w-auto sm:flex-1 sm:min-w-[220px]"
              />
              <select value={range} onChange={(e) => set('range', e.target.value)} className="select-clean h-10" aria-label="Date range">
                {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                <optgroup label="One month">
                  {months.map((m) => <option key={m} value={m}>{monthOf(`${m}-01`)}</option>)}
                </optgroup>
              </select>
              <select value={sort} onChange={(e) => set('sort', e.target.value)} className="select-clean h-10" aria-label="Sort by">
                {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
            {topic.subtopics.length > 0 && (
              <>
              <select value={area ?? ''} onChange={(e) => set('area', e.target.value || null)} className="select-clean h-10 w-full sm:hidden" aria-label="Area">
                <option value="">All areas ({inRange.length})</option>
                {topic.subtopics.map((s) => <option key={s.name} value={s.name}>{s.name} ({areaCounts.get(s.name) || 0})</option>)}
              </select>
              <div className="hidden sm:flex flex-wrap gap-2">
                <button type="button" aria-pressed={!area} onClick={() => set('area', null)} className={chip(!area)}>
                  All areas <span className="tabular-nums opacity-70">{inRange.length}</span>
                </button>
                {topic.subtopics.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    aria-pressed={area === s.name}
                    onClick={() => set('area', area === s.name ? null : s.name)}
                    className={chip(area === s.name)}
                  >
                    {s.name} <span className="tabular-nums opacity-70">{areaCounts.get(s.name) || 0}</span>
                  </button>
                ))}
              </div>
              </>
            )}
          </div>

          <section>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[14px] text-stone-600 dark:text-stone-400">
              <p>{visible.length.toLocaleString()} paper{visible.length === 1 ? '' : 's'}</p>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" checked={hideRead} onChange={(e) => setHideRead(e.target.checked)} className="accent-accent-500" />
                Hide papers I have marked read
              </label>
            </div>
            {visible.length === 0 ? (
              <p className="py-10 text-stone-700 dark:text-stone-300">Nothing matches. Try all dates, or clear the search.</p>
            ) : sort === 'new' ? (
              days.map(([day, rows]) => (
                <div key={day} className="mt-8">
                  <h2 className="sticky top-[50px] sm:top-[60px] z-10 bg-paper dark:bg-ink py-2.5 border-b border-stone-300 dark:border-stone-700 font-serif font-semibold text-[20px] text-stone-900 dark:text-stone-50">
                    {day.slice(0, 4) === (topic.to || '').slice(0, 4) ? shortDay(day) : longDate(day)}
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
