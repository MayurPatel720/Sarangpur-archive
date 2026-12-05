'use client';

import { useLayoutEffect, useRef, useState } from 'react';

/**
 * The Columns menu of both Excels (the Master Excel and a lot's Items tab), as a cascading menu. The menu lists the sections
 * (Details, Decision, …), each with a tick box that shows / hides all its columns and a count (shown / total). Pointing at a
 * section (or clicking it) opens its columns in a panel to the right, like the other sub-menus; ticking one column changes only
 * that column. Typing in the search box lists the matching columns of every section in one place instead.
 */
export interface TreeColumn {
  id: string;
  label: string;
  group: string;
  checked: boolean;
  /** Small tag after the name, e.g. "5 lots". */
  tag?: string;
  /** Cannot be hidden (shown ticked and greyed). */
  locked?: boolean;
}

interface Group {
  id: string;
  label: string;
}

function ColumnRow({ c, onToggle }: { c: TreeColumn; onToggle: (id: string, on: boolean) => void }) {
  return (
    <label className={`flex items-center gap-2 px-3 py-1 text-[12.5px] text-ink hover:bg-surface-sunken ${c.locked ? 'cursor-default opacity-70' : 'cursor-pointer'}`}>
      <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-accent" checked={c.checked} disabled={c.locked} onChange={(e) => onToggle(c.id, e.target.checked)} />
      <span className="min-w-0 flex-1 truncate">{c.label}</span>
      {c.tag ? <span className="shrink-0 rounded-full bg-accent-soft px-1.5 text-[10.5px] font-semibold text-accent">{c.tag}</span> : null}
    </label>
  );
}

/** One section row of the menu, and the panel of its columns that opens beside it (flips to the left when there is no room). */
function Branch({
  group,
  all,
  open,
  onOpen,
  onClose,
  onToggle,
  onToggleGroup,
}: {
  group: Group;
  all: TreeColumn[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onToggle: (id: string, on: boolean) => void;
  onToggleGroup: (group: string, on: boolean) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; maxH: number }>({ left: 0, top: 0, maxH: 400 });
  const on = all.filter((c) => c.checked).length;

  useLayoutEffect(() => {
    if (!open || !wrap.current || !panel.current) return;
    const r = wrap.current.getBoundingClientRect();
    const w = panel.current.offsetWidth;
    const maxH = Math.min(window.innerHeight - 16, 560);
    const h = Math.min(panel.current.scrollHeight, maxH);
    const left = r.right + w + 8 <= window.innerWidth ? r.right - 2 : Math.max(8, r.left - w + 2);
    const top = Math.max(8, Math.min(r.top - 4, window.innerHeight - h - 8));
    setAt({ left, top, maxH });
  }, [open]);

  return (
    <div ref={wrap} onMouseEnter={onOpen} onMouseLeave={onClose}>
      <div className={`flex items-center gap-2 px-3 py-1.5 ${open ? 'bg-accent-soft' : 'hover:bg-surface-sunken'}`}>
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0 cursor-pointer accent-accent"
          checked={on === all.length}
          ref={(el) => {
            if (el) el.indeterminate = on > 0 && on < all.length;
          }}
          // Any ticked column (all or only some) -> clicking hides the whole section; none ticked -> shows it all.
          onChange={() => onToggleGroup(group.id, on === 0)}
          aria-label={`Show every ${group.label} column`}
        />
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => (open ? onClose() : onOpen())}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              onOpen();
            }
          }}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-[12.5px] font-semibold text-ink"
        >
          <span className="truncate">{group.label}</span>
          <span className="ml-auto text-[11.5px] font-medium tabular-nums text-ink-3">
            {on}/{all.length}
          </span>
          <span aria-hidden className="text-ink-4">
            ▸
          </span>
        </button>
      </div>
      {open ? (
        <div
          ref={panel}
          role="menu"
          aria-label={`${group.label} columns`}
          style={{ left: at.left, top: at.top, maxHeight: at.maxH }}
          className="fixed z-[210] w-[270px] overflow-y-auto overscroll-contain rounded-[8px] border border-line bg-surface py-1 shadow-panel"
        >
          <div className="flex items-baseline justify-between gap-3 px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">
            <span>{group.label}</span>
            <span className="font-medium normal-case tabular-nums">
              {on} of {all.length} shown
            </span>
          </div>
          {all.map((c) => (
            <ColumnRow key={c.id} c={c} onToggle={onToggle} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ColumnsTree({
  columns,
  groups,
  onToggle,
  onToggleGroup,
  onShowAll,
  onHideAll,
  onReset,
  onAdd,
}: {
  columns: TreeColumn[];
  /** Sections in sheet order. */
  groups: Group[];
  onToggle: (id: string, on: boolean) => void;
  onToggleGroup: (group: string, on: boolean) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  /** Optional footer actions: left out when the sheet has none. */
  onReset?: () => void;
  onAdd?: () => void;
}) {
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const t = q.trim().toLowerCase();
  const total = columns.filter((c) => c.checked).length;

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2 border-b border-line px-3 pb-2 pt-1">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpenId(null);
          }}
          type="search"
          name="columnSearch"
          autoComplete="off"
          placeholder="Find a column…"
          aria-label="Find a column"
          onKeyDown={(e) => e.stopPropagation()}
          className="h-8 w-full rounded-[6px] border border-line-strong bg-surface px-2 text-[12.5px] text-ink placeholder:text-ink-4"
        />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
          <span className="tabular-nums text-ink-3">
            {total} of {columns.length} shown
          </span>
          <button type="button" className="ml-auto cursor-pointer border-0 bg-transparent p-0 text-accent" onClick={onShowAll}>
            Show all
          </button>
          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-accent" onClick={onHideAll}>
            Hide all
          </button>
        </div>
      </div>

      {t ? (
        // Searching: the matching columns of every section, in one list.
        <div className="max-h-[min(60vh,420px)] overflow-y-auto py-1">
          {groups.map((g) => {
            const hits = columns.filter((c) => c.group === g.id && c.label.toLowerCase().includes(t));
            if (hits.length === 0) return null;
            return (
              <div key={g.id}>
                <div className="px-3 pt-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">{g.label}</div>
                {hits.map((c) => (
                  <ColumnRow key={c.id} c={c} onToggle={onToggle} />
                ))}
              </div>
            );
          })}
          {!columns.some((c) => c.label.toLowerCase().includes(t)) ? <p className="m-0 px-3 py-2 text-[12.5px] text-ink-3">No column matches.</p> : null}
        </div>
      ) : (
        <div className="py-1" role="none">
          {groups.map((g) => {
            const all = columns.filter((c) => c.group === g.id);
            if (all.length === 0) return null;
            return (
              <Branch
                key={g.id}
                group={g}
                all={all}
                open={openId === g.id}
                onOpen={() => setOpenId(g.id)}
                onClose={() => setOpenId((cur) => (cur === g.id ? null : cur))}
                onToggle={onToggle}
                onToggleGroup={onToggleGroup}
              />
            );
          })}
        </div>
      )}

      {onAdd || onReset ? (
        <div className="flex items-center gap-3 border-t border-line px-3 pt-2 text-[12px]">
          {onAdd ? (
            <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-accent" onClick={onAdd}>
              + Add a column
            </button>
          ) : null}
          {onReset ? (
            <button type="button" className="ml-auto cursor-pointer border-0 bg-transparent p-0 text-ink-3 hover:text-ink" onClick={onReset}>
              Reset columns
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
