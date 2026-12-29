import { ago, longDate, monthOf, shortDay, weekEnding } from '../lib/dates';

/**
 * Page title for anything dated: the date in words, how long ago it was, and
 * controls to step to the issue before or after or jump to any other.
 */
export function DateNav({
  dates,
  selected,
  onSelect,
  week = false,
}: {
  dates: string[]; // YYYY-MM-DD, newest first
  selected: string;
  onSelect: (date: string) => void;
  week?: boolean;
}) {
  const i = dates.indexOf(selected);
  const newer = i > 0 ? dates[i - 1] : null;
  const older = i >= 0 && i < dates.length - 1 ? dates[i + 1] : null;
  const months: { name: string; dates: string[] }[] = [];
  for (const d of dates) {
    const name = monthOf(d);
    if (months[months.length - 1]?.name !== name) months.push({ name, dates: [] });
    months[months.length - 1].dates.push(d);
  }
  const step =
    'inline-flex items-center gap-1.5 px-3 h-10 rounded-md border border-stone-300 dark:border-stone-700 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-35 disabled:pointer-events-none transition-colors';

  return (
    <header className="space-y-5">
      <div>
        <h1 className="h-display text-[32px] sm:text-[44px]">{week ? weekEnding(selected) : longDate(selected)}</h1>
        <p className="mt-2 text-[15px] text-stone-600 dark:text-stone-400">
          {i === 0 ? `Latest ${week ? 'report' : 'briefing'}, ${ago(selected)}` : `${ago(selected)[0].toUpperCase()}${ago(selected).slice(1)}`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={step} disabled={!older} onClick={() => older && onSelect(older)}>
          <span aria-hidden>←</span> {older ? shortDay(older) : 'Older'}
        </button>
        <button type="button" className={step} disabled={!newer} onClick={() => newer && onSelect(newer)}>
          {newer ? shortDay(newer) : 'Newer'} <span aria-hidden>→</span>
        </button>
        <select value={selected} onChange={(e) => onSelect(e.target.value)} className="select-clean h-10" aria-label="Jump to a date">
          {i < 0 && <option value={selected}>{shortDay(selected)}</option>}
          {months.map((m) => (
            <optgroup key={m.name} label={m.name}>
              {m.dates.map((d) => (
                <option key={d} value={d}>{week ? `Week ending ${shortDay(d)}` : shortDay(d)}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    </header>
  );
}
