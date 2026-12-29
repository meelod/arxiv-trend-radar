/** Small bar chart. Bars marked `on` belong to the period being looked at. */
export function Bars({
  values,
  label,
  width = 112,
  height = 32,
  className = '',
}: {
  values: { n: number; on?: boolean }[];
  label: string;
  width?: number;
  height?: number;
  className?: string;
}) {
  const max = Math.max(1, ...values.map((v) => v.n));
  const slot = width / Math.max(1, values.length);
  const gap = Math.min(2, slot * 0.2);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label} className={`text-accent-500 dark:text-accent-300 ${className}`}>
      {values.map((v, i) => {
        const h = Math.max(1, (v.n / max) * height);
        return <rect key={i} x={i * slot} y={height - h} width={slot - gap} height={h} rx={1} fill="currentColor" opacity={v.on === false ? 0.3 : 0.9} />;
      })}
    </svg>
  );
}

/** Papers per week for the 12 weeks ending on `end`, from a list of paper dates. */
export function weeksFromDates(dates: string[], end: string, weeks = 12): { n: number }[] {
  const out = Array.from({ length: weeks }, () => ({ n: 0 }));
  for (const d of dates) {
    const back = Math.floor((Date.parse(end) - Date.parse(d)) / (7 * 86400000));
    if (back >= 0 && back < weeks) out[weeks - 1 - back].n += 1;
  }
  return out;
}
