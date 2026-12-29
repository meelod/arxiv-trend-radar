import { PaperList, PaperRow } from '../components/PaperRow';
import { mediumDate } from '../lib/dates';
import { getBookmarks } from '../lib/state';
import { useStateVersion } from '../lib/useLocalState';

export default function Bookmarks() {
  useStateVersion();
  const items = getBookmarks();
  return (
    <div className="space-y-8">
      <header>
        <h1 className="h-display text-[32px] sm:text-[44px]">Bookmarks</h1>
        <p className="mt-2 text-[15px] leading-[1.6] text-stone-600 dark:text-stone-400 max-w-[62ch]">
          {items.length === 0
            ? 'Nothing saved yet. Select the star on any paper to keep it here.'
            : `${items.length} paper${items.length === 1 ? '' : 's'}, saved in this browser only. Select the star again to remove one.`}
        </p>
      </header>
      {items.length > 0 && (
        <PaperList>
          {items.map((b) => (
            <PaperRow
              key={b.id}
              id={b.id}
              title={b.title}
              authors={b.authors}
              categories={b.categories}
              summary={b.reason}
              notes={[b.paper_date && `Announced ${mediumDate(b.paper_date)}`, `Saved ${mediumDate(b.bookmarked_at.slice(0, 10))}`]}
              date={b.paper_date}
            />
          ))}
        </PaperList>
      )}
    </div>
  );
}
