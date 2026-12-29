import { useEffect, useMemo, useState } from 'react';
import { RawPaper, loadRawPapers } from '../lib/data';
import { labelFor } from '../lib/categories';
import { shortDay } from '../lib/dates';
import { PaperList, PaperRow, SectionHead } from './PaperRow';

const PAGE = 40;

/** Every paper announced on `date`, loaded on request because the file is large. */
export function AllPapers({ date }: { date: string }) {
  const [open, setOpen] = useState(false);
  const [papers, setPapers] = useState<RawPaper[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [field, setField] = useState('');
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    setOpen(false);
    setPapers(null);
    setFailed(false);
    setQuery('');
    setField('');
    setShown(PAGE);
  }, [date]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    loadRawPapers(date)
      .then((p) => { if (!cancelled) setPapers(p); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [open, date]);

  const fields = useMemo(() => {
    const n = new Map<string, number>();
    papers?.forEach((p) => p.categories?.[0] && n.set(p.categories[0], (n.get(p.categories[0]) || 0) + 1));
    return [...n.entries()].sort((a, b) => b[1] - a[1]);
  }, [papers]);

  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (papers || []).filter(
      (p) => (!field || p.categories?.[0] === field) && (!q || `${p.title} ${(p.authors || []).join(' ')}`.toLowerCase().includes(q)),
    );
  }, [papers, query, field]);

  return (
    <section>
      <SectionHead title="Every paper" note={`Everything arXiv announced for ${shortDay(date)} in the fields this site follows.`} />
      {!open && (
        <button type="button" onClick={() => setOpen(true)} className="select-clean h-10 mt-5">Browse them all</button>
      )}
      {open && failed && <p className="py-6 text-stone-700 dark:text-stone-300">The papers for this day could not be loaded.</p>}
      {open && !failed && !papers && <p className="py-6 text-stone-600 dark:text-stone-400">Loading papers…</p>}
      {open && papers && (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }}
              placeholder="Search title or author"
              aria-label="Search every paper"
              className="select-clean h-10 flex-1 min-w-[200px]"
            />
            <select value={field} onChange={(e) => { setField(e.target.value); setShown(PAGE); }} className="select-clean h-10 max-w-full" aria-label="Field">
              <option value="">All fields ({papers.length.toLocaleString()})</option>
              {fields.map(([c, n]) => <option key={c} value={c}>{labelFor(c)} ({n})</option>)}
            </select>
          </div>
          {found.length === 0 ? (
            <p className="py-6 text-stone-700 dark:text-stone-300">Nothing matches.</p>
          ) : (
            <PaperList>
              {found.slice(0, shown).map((p) => (
                <PaperRow key={p.id} id={p.id} title={p.title} authors={p.authors} categories={p.categories} date={date} />
              ))}
            </PaperList>
          )}
          {found.length > shown && (
            <button type="button" onClick={() => setShown(shown + PAGE)} className="select-clean h-10 mt-2">
              Show {Math.min(PAGE, found.length - shown)} more of {(found.length - shown).toLocaleString()}
            </button>
          )}
        </>
      )}
    </section>
  );
}
