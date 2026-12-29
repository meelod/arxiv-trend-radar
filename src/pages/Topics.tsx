import { useEffect, useMemo, useState } from 'react';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';
import { Places, TopicFile, TopicMeta, TopicPaper, listTopics, loadPlaces, loadTopic } from '../lib/data';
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

const PEOPLE_SHOWN = 12;
const link = 'text-accent-500 dark:text-accent-300 hover:underline underline-offset-2';

/** Same person however the name is spelled: no accents, case, punctuation or middle initials. */
const nameKey = (n: string) =>
  n.normalize('NFD').replace(/[^\p{L} ]/gu, '').toLowerCase().trim().split(/\s+/)
    .filter((w, i, all) => w.length > 1 || i === 0 || i === all.length - 1).join(' ');
const lastAuthor = (p: TopicPaper) => (p.n_authors < 2 ? undefined : p.last ?? p.authors[p.authors.length - 1]);
const placesOf = (p: TopicPaper, places: Places) => Object.keys(p.at || {}).flatMap((id) => places[id] ?? []);

function countPlaces(papers: TopicPaper[]): [string, number][] {
  const n = new Map<string, number>();
  papers.forEach((p) => Object.keys(p.at || {}).forEach((id) => n.set(id, (n.get(id) || 0) + 1)));
  return [...n.entries()].sort((a, b) => b[1] - a[1]);
}

/** What was typed, as an institution: its name, its abbreviation, or part of its name. The one with most papers wins. */
function findPlace(text: string, ranked: [string, number][], places: Places): string | null {
  const q = text.trim().toLowerCase();
  if (q.length < 2) return null;
  const tests: ((p: Places[string]) => boolean)[] = [
    (p) => p.name.toLowerCase() === q,
    (p) => p.short.some((s) => s.toLowerCase() === q),
    (p) => q.length > 2 && p.name.toLowerCase().includes(q),
  ];
  for (const test of tests) {
    const hit = ranked.find(([id]) => places[id] && test(places[id]));
    if (hit) return hit[0];
  }
  return null;
}

/** Everyone from one institution in these papers, people who lead work first. */
function PeopleAt({ id, name, papers }: { id: string; name: string; papers: TopicPaper[] }) {
  const [all, setAll] = useState(false);
  const people = useMemo(() => {
    const m = new Map<string, { name: string; papers: TopicPaper[]; led: number }>();
    for (const p of papers) {
      const last = nameKey(lastAuthor(p) || '');
      for (const n of p.at?.[id] || []) {
        const k = nameKey(n);
        const x = m.get(k) ?? { name: n, papers: [], led: 0 };
        x.papers.push(p);
        if (k === last) x.led += 1;
        m.set(k, x);
      }
    }
    return [...m.values()].sort((a, b) => b.led - a.led || b.papers.length - a.papers.length || a.name.localeCompare(b.name));
  }, [id, papers]);
  if (people.length === 0) return null;
  return (
    <section>
      <SectionHead
        title={`People at ${name}`}
        note="Last authors come first, because in most of these fields that is the professor leading the work. Names open a Google Scholar search. Affiliations are matched automatically, so confirm them there."
      />
      <ul className="divide-y divide-stone-200 dark:divide-stone-800">
        {people.slice(0, all ? undefined : PEOPLE_SHOWN).map((x) => (
          <li key={x.name} className="py-3.5">
            <p className="flex flex-wrap items-baseline justify-between gap-x-4">
              <a
                href={`https://scholar.google.com/citations?view_op=search_authors&mauthors=${encodeURIComponent(`${x.name} ${name}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[16px] text-stone-900 dark:text-stone-50 hover:text-accent-500 dark:hover:text-accent-300"
              >
                {x.name}
              </a>
              <span className="text-[13px] text-stone-600 dark:text-stone-400">
                {x.papers.length} paper{x.papers.length === 1 ? '' : 's'}{x.led > 0 && `, last author on ${x.led}`}
              </span>
            </p>
            {x.papers.slice(0, 2).map((p) => (
              <p key={p.id} className="mt-1 text-[14px] leading-[1.45]">
                <a href={`https://arxiv.org/abs/${p.id}`} target="_blank" rel="noopener noreferrer" className={link}>{p.title}</a>
              </p>
            ))}
          </li>
        ))}
      </ul>
      {people.length > PEOPLE_SHOWN && !all && (
        <button type="button" onClick={() => setAll(true)} className="select-clean h-10 mt-2">Show all {people.length} people</button>
      )}
    </section>
  );
}

function Publishing({ papers, places, pick }: { papers: TopicPaper[]; places: Places; pick: (name: string) => void }) {
  const authors = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of papers) new Set([p.authors[0], lastAuthor(p)]).forEach((n) => n && m.set(n, (m.get(n) || 0) + 1));
    return [...m.entries()].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 10);
  }, [papers]);
  const top = useMemo(() => countPlaces(papers).filter(([id, n]) => n >= 2 && places[id]).slice(0, 10), [papers, places]);
  if (authors.length === 0 && top.length === 0) return null;
  const row = 'flex w-full items-baseline justify-between gap-3 border-b border-stone-200 dark:border-stone-800 py-1.5 text-left';
  const count = 'shrink-0 text-[13px] tabular-nums text-stone-600 dark:text-stone-400';
  const head = 'font-semibold text-[15px] text-stone-900 dark:text-stone-100 mb-2';
  return (
    <section>
      <SectionHead title="Who is publishing" note="Pick a university to see its people. A common name can be more than one person." />
      <div className={`mt-5 grid grid-cols-1 gap-8 text-[15px] ${top.length && authors.length ? 'sm:grid-cols-2' : ''}`}>
        {top.length > 0 && (
          <div>
            <h3 className={head}>Universities and companies</h3>
            {top.map(([id, n]) => (
              <button key={id} type="button" onClick={() => pick(places[id].name)} className={row}>
                <span className={`${link} truncate`}>{places[id].name}</span>
                <span className={count}>{n} papers</span>
              </button>
            ))}
          </div>
        )}
        {authors.length > 0 && (
          <div>
            <h3 className={head}>First and last authors</h3>
            {authors.map(([name, n]) => (
              <p key={name} className={row}>
                <span className="text-stone-800 dark:text-stone-200 truncate">{name}</span>
                <span className={count}>{n} papers</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Row({ p, showDate, places, at }: { p: TopicPaper; showDate: boolean; places: Places; at: string | null }) {
  const where = at && p.at?.[at] ? `${places[at].name}: ${p.at[at].join(', ')}` : placesOf(p, places).slice(0, 2).map((x) => x.name).join(', ');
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
  const [places, setPlaces] = useState<Places>({});
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  useStateVersion();
  const hideRead = getHideRead();

  const area = params.get('area');
  const day = params.get('day');
  const sort = params.get('sort') ?? 'new';
  const query = params.get('q') ?? '';
  const placeText = params.get('at') ?? '';
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setShown(PAGE);
  };

  useEffect(() => {
    listTopics().then(setTopics).catch(() => { /* the topic itself still loads */ });
    loadPlaces().then(setPlaces).catch(() => { /* only the university filter needs these */ });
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

  const ranked = useMemo(() => countPlaces(topic?.papers || []), [topic]);
  const at = useMemo(() => findPlace(placeText, ranked, places), [placeText, ranked, places]);
  const noPlace = placeText.trim().length > 1 && !at && Object.keys(places).length > 0;

  // Everything that matches the search and the university, for every day: this is what the calendar shows.
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (topic?.papers || []).filter(
      (p) =>
        (!at || !!p.at?.[at]) &&
        (!q || `${p.title} ${p.summary} ${p.authors.join(' ')} ${p.last ?? ''} ${placesOf(p, places).map((x) => `${x.name} ${x.short.join(' ')}`).join(' ')}`.toLowerCase().includes(q)),
    );
  }, [topic, query, at, places]);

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
            to={`/topics/${t.slug}${placeText ? `?at=${encodeURIComponent(placeText)}` : ''}`}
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

          <div className="grid grid-cols-2 gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => set('q', e.target.value)}
              placeholder="Search papers or people"
              aria-label="Search papers"
              className="select-clean h-11 w-full col-span-2 sm:col-span-1"
            />
            <input
              type="search"
              list="places"
              value={placeText}
              onChange={(e) => set('at', e.target.value)}
              placeholder="University, e.g. MIT"
              aria-label="University or company"
              className="select-clean h-11 w-full col-span-2 sm:col-span-1"
            />
            <datalist id="places">
              {ranked.slice(0, 400).map(([id, n]) => places[id] && <option key={id} value={places[id].name}>{[...places[id].short, `${n} papers`].join(' · ')}</option>)}
            </datalist>
            {topic.subtopics.length > 0 && (
              <select value={area ?? ''} onChange={(e) => set('area', e.target.value || null)} className="select-clean h-11 w-full min-w-0" aria-label="Area">
                <option value="">All areas</option>
                {topic.subtopics.map((s) => <option key={s.name} value={s.name}>{s.name} ({areaCounts.get(s.name) || 0})</option>)}
              </select>
            )}
            <select value={sort} onChange={(e) => set('sort', e.target.value)} className="select-clean h-11 w-full min-w-0" aria-label="Sort by">
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>

          {noPlace && <p className="text-[15px] text-stone-700 dark:text-stone-300">No papers here from “{placeText.trim()}”. Try the full name, or another topic.</p>}
          {at && <PeopleAt key={at} id={at} name={places[at].name} papers={papers} />}

          <section>
            {at && <SectionHead title={`Papers from ${places[at].name}`} />}
            <div className={`${at ? 'mt-4 ' : ''}flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[14px] text-stone-600 dark:text-stone-400`}>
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
                  <PaperList>{rows.map((p) => <Row key={p.id} p={p} showDate={false} places={places} at={at} />)}</PaperList>
                </div>
              ))
            ) : (
              <PaperList>{page.map((p) => <Row key={p.id} p={p} showDate places={places} at={at} />)}</PaperList>
            )}
            {visible.length > shown && (
              <button type="button" onClick={() => setShown(shown + PAGE)} className="select-clean h-10 mt-4">
                Show {Math.min(PAGE, visible.length - shown)} more
              </button>
            )}
          </section>

          {!at && <Publishing papers={papers} places={places} pick={(name) => { set('at', name); window.scrollTo({ top: 0 }); }} />}
        </>
      )}
    </div>
  );
}
