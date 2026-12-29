import { labelFor } from '../lib/categories';
import { isRead } from '../lib/state';
import { useStateVersion } from '../lib/useLocalState';
import { StarButton } from './StarButton';
import { ReadButton } from './ReadButton';

export function authorLine(authors: string[] = [], total = authors.length): string {
  if (total === 0) return '';
  return total <= 3 ? authors.slice(0, 3).join(', ') : `${authors.slice(0, 2).join(', ')} and ${total - 2} others`;
}

/** One paper: title, who wrote it, what it does. Used everywhere a paper is listed. */
export function PaperRow({
  id,
  title,
  authors,
  nAuthors,
  categories = [],
  summary,
  notes = [],
  date,
}: {
  id: string;
  title: string;
  authors?: string[];
  nAuthors?: number;
  categories?: string[];
  summary?: string;
  notes?: (string | null | undefined | false)[];
  date?: string;
}) {
  useStateVersion();
  const abs = `https://arxiv.org/abs/${id}`;
  const by = authorLine(authors, nAuthors);
  const extra = notes.filter(Boolean) as string[];
  return (
    <li className={`py-5 ${isRead(id) ? 'opacity-55' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <h3 className="min-w-0 font-serif font-semibold text-[19px] leading-[1.3] tracking-tight">
          <a
            href={abs}
            target="_blank"
            rel="noopener noreferrer"
            className="text-stone-900 dark:text-stone-50 hover:text-accent-500 dark:hover:text-accent-300 transition-colors"
          >
            {title}
          </a>
        </h3>
        <div className="flex shrink-0 -mr-1">
          <ReadButton id={id} />
          <StarButton entry={{ id, title, authors, abs, categories, paper_date: date, reason: summary }} />
        </div>
      </div>
      <p className="mt-1 text-[13px] text-stone-600 dark:text-stone-400">
        {[by, categories[0] && labelFor(categories[0])].filter(Boolean).join(' · ')}
      </p>
      {summary && <p className="mt-2 text-[15px] leading-[1.6] text-stone-700 dark:text-stone-300 max-w-[70ch]">{summary}</p>}
      {extra.length > 0 && <p className="mt-2 text-[13px] text-stone-600 dark:text-stone-400">{extra.join(' · ')}</p>}
    </li>
  );
}

export function PaperList({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-stone-200 dark:divide-stone-800">{children}</ul>;
}

export function SectionHead({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <div className="border-b border-stone-300 dark:border-stone-700 pb-3">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-serif font-semibold text-[24px] leading-tight tracking-tight text-stone-900 dark:text-stone-50">{title}</h2>
        {children}
      </div>
      {note && <p className="mt-1.5 text-[14px] leading-[1.5] text-stone-600 dark:text-stone-400 max-w-[70ch]">{note}</p>}
    </div>
  );
}
