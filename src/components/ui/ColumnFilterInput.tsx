'use client';

export interface FilterOption {
  value: string;
  label: string;
}

/** Yes / No / Blank — the choices of a yes-no column. */
export const YESNO_FILTER_OPTIONS: FilterOption[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'blank', label: 'Blank' },
];

const inputCls = 'h-7 w-full min-w-0 rounded-[4px] border border-line bg-surface px-1.5 text-[12px] text-ink placeholder:text-ink-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';

/**
 * The box under a column heading, shared by the Master Excel and a lot's Items tab: a "Filter…" text box for free text, or an
 * All / option dropdown for a column with a fixed set of values (Yes / No, a list, a status).
 */
export function ColumnFilterInput({
  type,
  value,
  onChange,
  options = [],
  label,
  name,
}: {
  type: 'text' | 'select';
  value: string;
  onChange: (v: string) => void;
  options?: FilterOption[];
  label: string;
  name: string;
}) {
  if (type === 'text') {
    return (
      <input
        className={inputCls}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Filter…"
        name={name}
        autoComplete="off"
        aria-label={`Filter ${label}`}
      />
    );
  }
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} name={name} aria-label={`Filter ${label}`}>
      <option value="">All</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
