import { useEffect, useMemo, useState } from 'react';
import { addDays, longDate, monthOf, weekEnding } from '../lib/dates';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

/** The month as rows of seven days, Monday first, padded with neighbouring days. */
function weeksOf(month: string): string[][] {
  const first = `${month}-01`;
  const lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const rows: string[][] = [];
  for (let start = addDays(first, -lead); start.slice(0, 7) <= month; start = addDays(start, 7)) {
    rows.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return rows;
}

/**
 * Month calendar where only days that have something to open can be picked.
 * With `week`, dates are the Sundays that close each report and a whole row is one choice.
 */
export function Calendar({
  dates,
  selected,
  onSelect,
  week = false,
  range,
}: {
  dates: string[]; // YYYY-MM-DD, any order
  selected: string | null;
  onSelect: (date: string) => void;
  week?: boolean;
  range?: { from: string; to: string }; // tinted weeks leading up to the selected one
}) {
  const open = useMemo(() => new Set(dates), [dates]);
  const sorted = useMemo(() => [...dates].sort(), [dates]);
  const newest = sorted[sorted.length - 1] ?? selected ?? '';
  const [month, setMonth] = useState((selected ?? newest).slice(0, 7));
  useEffect(() => setMonth((selected ?? newest).slice(0, 7)), [selected, newest]);
  if (!month) return null;

  const arrow =
    'w-9 h-9 grid place-items-center rounded-full text-[22px] leading-none pb-1 text-stone-700 dark:text-stone-200 hover:bg-stone-200/70 dark:hover:bg-stone-800 disabled:opacity-25 disabled:pointer-events-none';
  const day = 'h-9 grid place-items-center text-[14px] tabular-nums rounded-full';
  const picked = 'bg-accent-500 text-white font-semibold';
  const can = 'text-stone-900 dark:text-stone-50 font-medium hover:bg-stone-200/70 dark:hover:bg-stone-800';
  const cannot = 'text-stone-400 dark:text-stone-600';
  const tint = 'bg-accent-100 dark:bg-accent-500/25 text-stone-900 dark:text-stone-50 font-medium';
  const inRange = (d: string) => !!range && d >= range.from && d <= range.to;

  return (
    <div className="w-full max-w-[280px]">
      <div className="flex items-center justify-between">
        <button type="button" className={arrow} aria-label="Earlier month" disabled={!sorted.length || month <= sorted[0].slice(0, 7)} onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <p className="text-[15px] font-semibold text-stone-900 dark:text-stone-50" aria-live="polite">{monthOf(`${month}-01`)}</p>
        <button type="button" className={arrow} aria-label="Later month" disabled={month >= newest.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
      </div>
      <div className="grid grid-cols-7 mt-1 text-center text-[12px] text-stone-600 dark:text-stone-400" aria-hidden>
        {WEEKDAYS.map((d, i) => <span key={i} className="py-1">{d}</span>)}
      </div>
      {weeksOf(month).map((row) => {
        const end = row[6];
        if (week) {
          const on = end === selected;
          return (
            <button
              key={end}
              type="button"
              disabled={!open.has(end)}
              aria-label={`Week of ${weekEnding(end)}`}
              aria-current={on ? 'date' : undefined}
              onClick={() => onSelect(end)}
              className={`grid grid-cols-7 w-full rounded-full ${on ? picked : inRange(end) ? tint : open.has(end) ? can : cannot}`}
            >
              {row.map((d) => <span key={d} className={`${day} ${d.slice(0, 7) === month ? '' : 'opacity-45'}`}>{Number(d.slice(8))}</span>)}
            </button>
          );
        }
        return (
          <div key={end} className="grid grid-cols-7">
            {row.map((d) =>
              d.slice(0, 7) !== month ? (
                <span key={d} />
              ) : (
                <button
                  key={d}
                  type="button"
                  disabled={!open.has(d)}
                  aria-label={longDate(d)}
                  aria-current={d === selected ? 'date' : undefined}
                  onClick={() => onSelect(d)}
                  className={`${day} ${d === selected ? picked : open.has(d) ? can : cannot}`}
                >
                  {Number(d.slice(8))}
                </button>
              ),
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Page title with the calendar beside it, folded under one line on phones. */
export function DatedHeader({
  title,
  note,
  children,
  ...calendar
}: {
  title: string;
  note?: string;
  children?: React.ReactNode;
} & React.ComponentProps<typeof Calendar>) {
  const [open, setOpen] = useState(false);
  const pick = (d: string) => {
    setOpen(false);
    calendar.onSelect(d);
  };
  return (
    <header className="sm:grid sm:grid-cols-[minmax(0,1fr)_260px] sm:gap-10">
      <div>
        <h1 className="h-display text-[34px] sm:text-[44px]">{title}</h1>
        {note && <p className="mt-2 text-[15px] text-stone-600 dark:text-stone-400">{note}</p>}
        {children && <div className="mt-5 text-[17px] leading-[1.65] text-stone-800 dark:text-stone-200">{children}</div>}
      </div>
      <div className="mt-5 sm:mt-0">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="sm:hidden select-clean h-11 w-full text-left flex items-center justify-between">
          {calendar.week ? 'Choose a week' : 'Choose a day'} <span aria-hidden>{open ? '−' : '+'}</span>
        </button>
        <div className={`${open ? 'mt-3 flex justify-center' : 'hidden'} sm:block`}>
          <Calendar {...calendar} onSelect={pick} />
        </div>
      </div>
    </header>
  );
}
