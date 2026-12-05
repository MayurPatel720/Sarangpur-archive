'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CellValueChangedEvent,
  ColDef,
  FilterChangedEvent,
  ColGroupDef,
  GridApi,
  GridReadyEvent,
  ICellRendererParams,
  RowDragEndEvent,
  SelectionChangedEvent,
  ValueSetterParams,
} from 'ag-grid-community';
import { AgGridReact, agGridTheme } from '@/components/ui/AgGridShell';
import { DOC_STAGES, docStageOf, type DocStage } from '@/lib/domain';
import { deptLabel, DEPARTMENTS, ALWAYS_VISIBLE, DOC_STAGE_COLUMN_PREFIX, type ColumnSpec, type CustomColumn, type DeptId } from '@/lib/item-columns';
import { isoDayToDmy, parseDateRange } from '@/lib/date-range';
import { mediaTypeText } from '@/lib/item-cells';
import { MAX_RECHECK_WEEKS, weeksText } from '@/lib/recheck';
import { refLabel, refOptions, type RefLists } from '@/lib/ref-lists';
import { ITEM_STATUS_LABELS, isInactive, itemStatus, missingRequired } from '@/lib/item-status';
import { Badge } from '@/components/ui/primitives';
import { photoMediumUrl } from '@/lib/project-photos';
import { cleanPath, loadBaseFolder, readDrop } from '@/lib/file-path';
import { isDiscardCode } from '@/lib/item-code';
import { LocateFolderDialog } from './LocateFolderDialog';
import { LotFloatingFilter, type LotFilterContext } from './LotFloatingFilter';
import type { GridItem, ItemsBulkSet } from '@/types/items';
import { DeptHeader, GridHeader, type ColumnMenuInfo, type DeptHeaderParams, type GridHeaderParams, type SectionMenuInfo } from './GridHeader';

/**
 * One AG Grid = one sheet of the lot's Excel (one media type). Columns come from
 * src/lib/item-columns.ts, grouped under their department. ItemsGrid owns filters, the
 * hidden-column list, saving and the dialogs, and passes them in.
 */

type Spec = ColumnSpec & { custom?: CustomColumn };

/** Row height of a sheet with a photo column (a normal row is 42px: this is about four of them). */
export const PHOTO_ROW_PX = 168;

/**
 * The File path cell: shows the path and takes a drop. Dropping text (a path or a file:// link) fills
 * it in; dropping a file or folder gives only its name (browsers hide the location), which is added to
 * the base folder saved from "Set path for all". Typing or pasting works too, and quotes from
 * Windows "Copy as path" are removed when the cell is saved.
 */
function PathCell({ p }: { p: ICellRendererParams<GridItem> }) {
  const value = p.data?.fileName ?? '';
  /** A dropped item that only gave its name and no base folder is known yet: ask where it lives. */
  const [locate, setLocate] = useState<string | null>(null);
  return (
    <span
      className="block h-full w-full truncate rounded-[4px] data-[over=true]:bg-accent-soft data-[over=true]:ring-2 data-[over=true]:ring-accent"
      onDragOver={(e) => {
        e.preventDefault();
        e.currentTarget.dataset.over = 'true';
      }}
      onDragLeave={(e) => {
        e.currentTarget.dataset.over = 'false';
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.currentTarget.dataset.over = 'false';
        const d = readDrop(e.dataTransfer, loadBaseFolder());
        if (d.path) p.node.setDataValue('fileName', d.path);
        else if (d.name) setLocate(d.name);
      }}
    >
      {value || <span className="text-ink-4">Type, paste or drop a path</span>}
      {locate ? <LocateFolderDialog name={locate} onDone={(path) => p.node.setDataValue('fileName', path)} onClose={() => setLocate(null)} /> : null}
    </span>
  );
}

/**
 * The photo column's cell: a small mosaic of the item's first photos (1 → one big picture, 2 → two,
 * 3 → one tall and two small, 4 or more → a 2×2 grid with "+N" on the last tile) and a footer with the
 * count and a Manage button. Clicking a picture opens the photos full screen; Manage, the "+N" tile (or an empty
 * cell) opens the dialog with all the photos — the grid's click handler tells them apart by `data-manage`.
 */
function PhotoCell({ item }: { item: GridItem }) {
  const total = item.imageCount;
  const urls = item.photoUrls.length > 0 ? item.photoUrls : item.coverUrl ? [item.coverUrl] : [];
  if (total === 0 || urls.length === 0) {
    return (
      <span className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[8px] border border-dashed border-line-strong bg-surface-subtle text-accent transition-colors hover:bg-accent-soft">
        <span className="text-[20px] font-light leading-none" aria-hidden>
          +
        </span>
        <span className="text-[12px] font-semibold">Add photos</span>
        <span className="text-[11px] text-ink-3">up to 5</span>
      </span>
    );
  }
  const shown = urls.slice(0, 4);
  const more = total - shown.length;
  const layout = shown.length === 1 ? 'grid-cols-1 grid-rows-1' : shown.length === 2 ? 'grid-cols-2 grid-rows-1' : 'grid-cols-2 grid-rows-2';
  return (
    <span className="flex h-full w-full flex-col gap-1 leading-none">
      <span className={`grid min-h-0 flex-1 gap-[3px] overflow-hidden rounded-[6px] ${layout}`}>
        {shown.map((u, i) => (
          <span
            key={u}
            className={`relative block min-h-0 min-w-0 overflow-hidden bg-surface-sunken ${shown.length === 3 && i === 0 ? 'row-span-2' : ''}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoMediumUrl(u)} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-150 hover:scale-105" />
            {i === shown.length - 1 && more > 0 ? (
              <span data-manage title="See all photos" className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/55 text-[15px] font-semibold tabular-nums text-white transition-colors hover:bg-black/70">+{more}</span>
            ) : null}
          </span>
        ))}
      </span>
      <span className="flex h-7 shrink-0 items-center justify-between gap-2 px-0.5">
        <span className="text-[11.5px] font-semibold tabular-nums text-ink-2">
          {total} {total === 1 ? 'photo' : 'photos'}
        </span>
        <button
          type="button"
          data-manage
          className="h-6 cursor-pointer rounded-[4px] border border-line-strong bg-surface px-2 text-[11px] font-semibold text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
        >
          Manage
        </button>
      </span>
    </span>
  );
}
type Tri = boolean | null;
const TRI_VALUES = ['Yes', 'No', ''] as const;
/** The extra choice of the Discard column. */
export const DISCARD_CLEAR_CODE = 'Yes and clear code';
const triText = (v: Tri) => (v === true ? 'Yes' : v === false ? 'No' : '');
const triParse = (s: unknown): Tri => (s === 'Yes' ? true : s === 'No' ? false : null);

/** A changed cell to highlight (History): the colour belongs to the person who changed it. */
export interface MarkCell {
  from: string;
  to: string;
  by: string;
  at: string;
  color: string;
}
/** What the History view highlights in the sheet: changed cells (row id → column id → change) and added / removed rows. */
export interface HistoryMarks {
  cells: Map<string, Map<string, MarkCell>>;
  rows: Map<string, 'added' | 'removed'>;
}

/**
 * A changed cell, drawn like a code diff: the last value in red with a minus, the new value in green with a plus.
 * (Who changed it and when is in the tooltip; a thin bar in the person's colour sits at the left edge.)
 */
function DiffCell(p: { mark?: MarkCell }) {
  const m = p.mark;
  if (!m) return null;
  const val = (v: string) => (v === '—' || v === '' ? <i className="opacity-70">empty</i> : v);
  return (
    <div className="hist-diff">
      <span className="hist-diff-old" title={m.from}>
        <b aria-hidden>−</b>
        {val(m.from)}
      </span>
      <span className="hist-diff-new" title={m.to}>
        <b aria-hidden>+</b>
        {val(m.to)}
      </span>
    </div>
  );
}

/** Adds the History diff (last value red, new value green) to every cell that was changed. */
function withMarks(marks: HistoryMarks | undefined) {
  const wrap = (def: ColDef<GridItem> | ColGroupDef<GridItem>): ColDef<GridItem> | ColGroupDef<GridItem> => {
    if ('children' in def) return { ...def, children: def.children.map(wrap) };
    if (!marks || marks.cells.size === 0 || !def.colId) return def;
    const id = def.colId;
    const prevClass = def.cellClass;
    const prevStyle = def.cellStyle;
    const prevTip = def.tooltipValueGetter;
    const markOf = (rowId: string | undefined) => (rowId ? marks.cells.get(rowId)?.get(id) : undefined);
    return {
      ...def,
      cellClass: (p) => {
        const base = typeof prevClass === 'function' ? prevClass(p as never) : prevClass;
        const list = Array.isArray(base) ? base : base ? [base] : [];
        return markOf(p.data?.id) ? [...list, 'hist-cell'] : list;
      },
      cellStyle: (p) => {
        const base = typeof prevStyle === 'function' ? prevStyle(p as never) : prevStyle;
        const m = markOf(p.data?.id);
        return m ? { ...(base ?? {}), '--hc': m.color } : (base ?? null);
      },
      // The diff itself is in the cell; the tooltip says who changed it and when.
      cellRendererSelector: (p) => {
        const m = markOf(p.data?.id);
        return m ? { component: DiffCell, params: { mark: m } } : undefined;
      },
      tooltipValueGetter: (p) => {
        const m = markOf(p.data?.id);
        if (m) return `${m.by} · ${m.at}`;
        return typeof prevTip === 'function' ? (prevTip(p as never) as string | undefined) : undefined;
      },
    };
  };
  return wrap;
}

/** Makes every editable cell of a column (or column group) read-only on an Inactive item. */
function lockInactive(def: ColDef<GridItem> | ColGroupDef<GridItem>): ColDef<GridItem> | ColGroupDef<GridItem> {
  if ('children' in def) return { ...def, children: def.children.map(lockInactive) };
  const e = def.editable;
  if (!e) return def;
  return {
    ...def,
    editable: (p) => (typeof e === 'function' ? Boolean(e(p)) : true) && !(p.data && isInactive(p.data)),
  };
}

export function ItemFamilyGrid({
  lineIndex,
  rows,
  columns,
  canDetails,
  canDecide,
  canReorder: reorderAllowed,
  filterRow = true,
  refLists,
  onOpenPhotos,
  onViewPhotos,
  onOpenStatus,
  onDocStage,
  height,
  onOpenCode,
  onOpenMenu,
  onOpenSectionMenu,
  pinnedIds,
  onOrder,
  onPin,
  rowPx,
  onClearCode,
  onDuplicate,
  onHide,
  onDeleteColumn,
  onShowOnly,
  onHideDept,
  onlyDept,
  onInvalid,
  onSave,
  onReorder,
  onSelectionChange,
  onApi,
  marks,
}: {
  lineIndex: number;
  rows: GridItem[];
  /** Visible columns only, in department order. */
  columns: Spec[];
  canDetails: boolean;
  canDecide: boolean;
  canReorder: boolean;
  /** Show the filter row under the headings (the Display menu's "Show the filter row"). Off: no filter boxes, and any filter is cleared. */
  filterRow?: boolean;
  /** Every admin-managed list the dropdown columns read (Guru, Category, …). */
  refLists: RefLists;
  /** Open the item's photos to add / delete (Prasadi). */
  onOpenPhotos: (item: GridItem) => void;
  /** View the item's photos full screen. */
  onViewPhotos: (item: GridItem) => void;
  /** Open the item's status (Prasadi): what is missing, remove from archive, make active. */
  onOpenStatus: (item: GridItem) => void;
  /** Letters: move one letter to the stage of the clicked cell. */
  onDocStage?: (item: GridItem, stage: DocStage) => void;
  /** CSS height of the grid box. */
  height: string;
  onOpenCode: (item: GridItem) => void;
  /** Columns pinned to the left, a column order (this person's layout, kept by the Items tab) and the row height. */
  /** A heading was clicked or right-clicked: the sheet opens its one menu. */
  onOpenMenu: GridHeaderParams['onOpenMenu'];
  onOpenSectionMenu: DeptHeaderParams['onOpenSectionMenu'];
  pinnedIds: string[];
  onOrder: (order: string[]) => void;
  onPin: (columnId: string) => void;
  rowPx: number;
  /** Discard → "Yes and clear code" was picked for this row (the parent asks, then saves). */
  onClearCode: (item: GridItem) => void;
  onDuplicate: (item: GridItem, otherCode: string) => void;
  onHide: (columnId: string) => void;
  /** Show only one department (null = all). A view for this user, not saved. */
  onShowOnly: (dept: DeptId | null) => void;
  onHideDept: (dept: DeptId) => void;
  onlyDept: DeptId | null;
  onDeleteColumn: (column: CustomColumn) => void;
  onInvalid: (message: string) => void;
  onSave: (itemIds: string[], set: ItemsBulkSet) => void;
  onReorder: (lineIndex: number, orderedIds: string[]) => void;
  onSelectionChange: (sheet: number, ids: string[]) => void;
  onApi: (sheet: number, api: GridApi<GridItem> | null) => void;
  /** History view: the changed cells and rows to highlight. */
  marks?: HistoryMarks;
}) {
  // A sheet that shows photos gets rows about four times as tall, so the picture is big enough to see.
  const hasPhotoColumn = columns.some((c) => c.kind === 'photo');
  // The row height goes into the theme (not the rowHeight prop) so the grid also sizes the text line to it —
  // that is what keeps every cell's text centred up and down in the taller rows.
  const gridTheme = useMemo(() => agGridTheme.withParams({ rowHeight: hasPhotoColumn ? PHOTO_ROW_PX : rowPx }), [hasPhotoColumn, rowPx]);
  const specById = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);

  // Column filters (the filter row under the headings). While any is on, rows cannot be dragged: a reorder needs the whole list in view.
  const apiRef = useRef<GridApi<GridItem> | null>(null);
  const [filtersActive, setFiltersActive] = useState(false);
  const [shownCount, setShownCount] = useState(rows.length);
  const canReorder = reorderAllowed && !filtersActive;
  const syncFilterState = (api: GridApi<GridItem>) => {
    setFiltersActive(api.isAnyFilterPresent());
    setShownCount(api.getDisplayedRowCount());
  };
  const defaultColDef = useMemo<ColDef<GridItem>>(
    () => ({
      sortable: false,
      suppressMovable: false,
      resizable: true,
      // A filter row under every heading: type part of what is shown in that column (case does not matter).
      filter: filterRow ? 'agTextColumnFilter' : false,
      floatingFilter: filterRow,
      // The same filter box as the Master Excel: "Filter…" for text, a dropdown for Yes / No, lists, status and photo.
      floatingFilterComponent: LotFloatingFilter,
      suppressFloatingFilterButton: true,
      filterParams: { debounceMs: 150, filterOptions: ['contains', 'equals', 'blank'], maxNumConditions: 1 },
      // Filter on the text the cell SHOWS (a Room label, Yes / No, a date), not on the value stored behind it.
      filterValueGetter: (p) => {
        if (!p.node) return '';
        const kind = specById.get(p.column.getColId())?.kind;
        if (kind === 'photo') return (p.data?.imageCount ?? 0) > 0 ? 'with photo' : 'no photo';
        if (kind === 'status') {
          const st = p.data ? itemStatus(p.data) : null;
          return st ? ITEM_STATUS_LABELS[st] : '';
        }
        const text = p.api.getCellValue({ rowNode: p.node, colKey: p.column, useFormatter: true });
        if (kind === 'docStage') return Number(text) === 2 ? 'done' : Number(text) === 1 ? 'current' : '';
        return text === null || text === undefined ? '' : String(text);
      },
    }),
    [specById, filterRow],
  );
  const filterContext = useMemo<LotFilterContext>(() => ({ specs: specById, refLists }), [specById, refLists]);
  // Switching the filter row off also drops any filter that was typed.
  useEffect(() => {
    if (filterRow) return;
    setFiltersActive(false);
    setShownCount(rows.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterRow]);

  const columnDefs = useMemo<(ColDef<GridItem> | ColGroupDef<GridItem>)[]>(() => {
    const header = (spec: Spec): Partial<ColDef<GridItem>> => ({
      headerName: spec.label,
      headerComponent: GridHeader,
      headerComponentParams: {
        onOpenMenu,
        hint: spec.hint,
        info: {
          id: spec.id,
          label: spec.label,
          hideable: !ALWAYS_VISIBLE.has(spec.id),
          onHide: () => onHide(spec.id),
          ...(spec.custom ? { onDelete: () => onDeleteColumn(spec.custom!) } : {}),
          ...(spec.kind === 'code'
            ? {}
            : (() => {
                const band = columns.filter((c) => c.dept === spec.dept && c.kind !== 'code');
                const at = band.findIndex((c) => c.id === spec.id);
                return {
                  canMoveLeft: at > 0,
                  canMoveRight: at >= 0 && at < band.length - 1,
                  pinned: pinnedIds.includes(spec.id),
                  onPin: () => onPin(spec.id),
                  onMove: (step: -1 | 1) => {
                    const ids = columns.map((c) => c.id);
                    const a = ids.indexOf(spec.id);
                    const b = ids.indexOf(band[at + step]!.id);
                    if (a < 0 || b < 0) return;
                    [ids[a], ids[b]] = [ids[b]!, ids[a]!];
                    onOrder(ids);
                  },
                };
              })()),
        } satisfies ColumnMenuInfo,
      } satisfies Partial<GridHeaderParams>,
    });

    const triGetterSetter = (get: (d: GridItem) => Tri, set: (d: GridItem, v: Tri) => void): Partial<ColDef<GridItem>> => ({
      valueGetter: (p) => (p.data ? triText(get(p.data)) : ''),
      valueSetter: (p: ValueSetterParams<GridItem>) => {
        if (!p.data) return false;
        set(p.data, triParse(p.newValue));
        return true;
      },
      cellEditor: 'agSelectCellEditor',
      cellEditorParams: { values: [...TRI_VALUES] },
    });

    const build = (spec: Spec): ColDef<GridItem> => {
      const base: ColDef<GridItem> = { colId: spec.id, width: spec.width, ...(pinnedIds.includes(spec.id) ? { pinned: 'left' as const } : {}), ...header(spec) };
      const textEdit = (): ColDef<GridItem> => ({
        ...base,
        field: (spec.field ?? spec.id) as keyof GridItem & string,
        editable: canDetails,
        cellEditor: 'agTextCellEditor',
      });

      if (spec.id === 'fileName' && !spec.custom) {
        return {
          ...textEdit(),
          tooltipValueGetter: () => 'Type, paste, or drop a file or folder here',
          valueSetter: (p: ValueSetterParams<GridItem>) => {
            if (!p.data) return false;
            const next = cleanPath(String(p.newValue ?? ''));
            if ((p.data.fileName ?? '') === next) return false;
            p.data.fileName = next === '' ? null : next;
            return true;
          },
          cellRenderer: (p: ICellRendererParams<GridItem>) => <PathCell p={p} />,
        };
      }

      if (spec.custom) {
        const key = spec.custom.key;
        const type = spec.custom.type;
        const read = (d: GridItem) => d.custom[key] ?? null;
        if (type === 'yesno') {
          return {
            ...base,
            editable: canDetails,
            ...triGetterSetter(
              (d) => (typeof read(d) === 'boolean' ? (read(d) as boolean) : null),
              (d, v) => {
                d.custom = { ...d.custom, [key]: v };
              },
            ),
          };
        }
        return {
          ...base,
          editable: canDetails,
          cellEditor: 'agTextCellEditor',
          valueGetter: (p) => {
            const v = p.data ? read(p.data) : null;
            if (v === null || v === undefined) return '';
            return type === 'date' ? isoDayToDmy(String(v)) : String(v);
          },
          valueSetter: (p: ValueSetterParams<GridItem>) => {
            if (!p.data) return false;
            const text = String(p.newValue ?? '').trim();
            if (type === 'date' && text && !parseDateRange(text).ok) {
              onInvalid('Use dd/mm/yyyy.');
              return false;
            }
            if (type === 'number' && text && !Number.isFinite(Number(text))) {
              onInvalid('Must be a number.');
              return false;
            }
            p.data.custom = { ...p.data.custom, [key]: text === '' ? null : type === 'number' ? Number(text) : text };
            return true;
          },
        };
      }

      // Format-specific columns (registry `attr`): kept in the row's `attrs` map.
      if (spec.attr) {
        const key = spec.id;
        const setAttr = (d: GridItem, value: unknown) => {
          const next: Record<string, unknown> = { ...d.attrs, [key]: value };
          // A dependent dropdown: changing Category clears the Subcategory that belonged to the old one.
          if (d.attrs[key] !== value) for (const r of spec.resets ?? []) next[r] = null;
          d.attrs = next as GridItem['attrs'];
        };
        if (spec.kind === 'flag') {
          return {
            ...base,
            editable: canDetails && !spec.viaDialog,
            valueGetter: (p) => (p.data ? (p.data.attrs[key] === true ? 'Yes' : 'No') : ''),
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              if (!p.data) return false;
              setAttr(p.data, p.newValue === 'Yes');
              return true;
            },
            cellEditor: 'agSelectCellEditor',
            cellEditorParams: { values: ['Yes', 'No'] },
          };
        }
        if (spec.kind === 'ref') {
          const parent = spec.refParent?.column;
          return {
            ...base,
            editable: canDetails && !spec.viaDialog,
            cellEditor: 'agSelectCellEditor',
            // The options follow the row: Subcategory offers only the chosen Category's.
            cellEditorParams: (p: { data?: GridItem }) => ({
              values: ['', ...refOptions(spec, refLists, parent ? p.data?.attrs[parent] : undefined).map((o) => o.value)],
            }),
            valueGetter: (p) => (p.data ? String(p.data.attrs[key] ?? '') : ''),
            valueFormatter: (p) => refLabel(refLists, spec.refList ?? '', p.value as string | null),
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              if (!p.data) return false;
              const text = String(p.newValue ?? '').trim();
              setAttr(p.data, text === '' ? null : text);
              return true;
            },
          };
        }
        if (spec.kind === 'number') {
          return {
            ...base,
            editable: canDetails && !spec.viaDialog,
            cellEditor: 'agNumberCellEditor',
            cellEditorParams: { min: 0, precision: 0 },
            valueGetter: (p) => (p.data && typeof p.data.attrs[key] === 'number' ? (p.data.attrs[key] as number) : null),
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              if (!p.data) return false;
              const raw = String(p.newValue ?? '').trim();
              const n = raw === '' ? null : Number(raw);
              if (n !== null && (!Number.isInteger(n) || n < 0)) {
                onInvalid(`${spec.label} must be a whole number.`);
                return false;
              }
              setAttr(p.data, n);
              return true;
            },
          };
        }
        const isDate = spec.kind === 'date' || spec.kind === 'dateRange';
        return {
          ...base,
          editable: canDetails && !spec.viaDialog,
          cellEditor: spec.kind === 'longtext' ? 'agLargeTextCellEditor' : 'agTextCellEditor',
          valueGetter: (p) => (p.data ? String(p.data.attrs[key] ?? '') : ''),
          valueSetter: (p: ValueSetterParams<GridItem>) => {
            if (!p.data) return false;
            const text = String(p.newValue ?? '').trim();
            if (isDate && text && !parseDateRange(text).ok) {
              onInvalid('Use dd/mm/yyyy, a range, or just a year.');
              return false;
            }
            setAttr(p.data, text === '' ? null : text);
            return true;
          },
        };
      }

      switch (spec.kind) {
        case 'docStage': {
          // One column per stage: a tick once the letter is past it, a dot while it is there; click = move the letter here.
          const mine = DOC_STAGES.find((s) => spec.id === `${DOC_STAGE_COLUMN_PREFIX}${s}`)!;
          const pos = (d?: GridItem) => (d ? DOC_STAGES.indexOf(docStageOf(d.attrs)) : -1);
          return {
            ...base,
            editable: false,
            sortable: true,
            cellClass: `text-center ${canDetails ? 'cursor-pointer' : ''}`,
            headerClass: 'text-center',
            valueGetter: (p) => (p.data ? (pos(p.data) > DOC_STAGES.indexOf(mine) ? 2 : pos(p.data) === DOC_STAGES.indexOf(mine) ? 1 : 0) : 0),
            tooltipValueGetter: (p) => (canDetails && p.data ? `Click to move this letter to ${spec.label}` : undefined),
            onCellClicked: (p) => {
              if (canDetails && p.data && pos(p.data) !== DOC_STAGES.indexOf(mine)) onDocStage?.(p.data, mine);
            },
            cellRenderer: (p: ICellRendererParams<GridItem>) => {
              const at = pos(p.data);
              const me = DOC_STAGES.indexOf(mine);
              if (at > me) return <span className="font-bold text-good" aria-label="Done">✓</span>;
              if (at === me) return <span className="inline-flex h-5 items-center rounded-full bg-accent-soft px-2 text-[11px] font-bold text-accent" aria-label="Now">● Now</span>;
              return <span className="text-ink-4" aria-hidden>·</span>;
            },
          };
        }
        case 'status':
          return {
            ...base,
            editable: false,
            cellClass: 'cursor-pointer',
            onCellClicked: (p) => p.data && onOpenStatus(p.data),
            valueGetter: (p) => (p.data ? (itemStatus(p.data) ?? '') : ''),
            tooltipValueGetter: (p) => {
              if (!p.data) return undefined;
              const miss = missingRequired(p.data);
              return itemStatus(p.data) === 'details_missing' ? `Still needed: ${miss.map((c) => c.label).join(', ')}. Click for details.` : 'Click to see the status or remove the item';
            },
            cellRenderer: (p: ICellRendererParams<GridItem>) => {
              const st = p.data ? itemStatus(p.data) : null;
              return st ? <Badge severity={st === 'active' ? 'good' : st === 'details_missing' ? 'warning' : 'neutral'}>{ITEM_STATUS_LABELS[st]}</Badge> : null;
            },
          };
        case 'photo':
          return {
            ...base,
            editable: false,
            sortable: false,
            cellClass: 'cursor-pointer !p-1',
            tooltipValueGetter: (p) => (p.data?.coverUrl ? 'Click to see the photos full screen' : 'Click to add photos'),
            // Click the picture → full screen. Click "Manage" (or an empty cell) → add / delete photos.
            onCellClicked: (p) => {
              if (!p.data) return;
              const manage = (p.event?.target as HTMLElement | null)?.closest('[data-manage]');
              if (manage || !p.data.coverUrl) onOpenPhotos(p.data);
              else onViewPhotos(p.data);
            },
            valueGetter: (p) => p.data?.imageCount ?? 0,
            cellRenderer: (p: ICellRendererParams<GridItem>) => (p.data ? <PhotoCell item={p.data} /> : null),
          };
        case 'weeks':
          // Only a number is typed; "weeks" is always written beside it.
          return {
            ...base,
            editable: canDetails,
            valueGetter: (p) => p.data?.recheckWeeks ?? null,
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              if (!p.data) return false;
              const raw = String(p.newValue ?? '').trim();
              const n = raw === '' ? null : Number(raw);
              if (n !== null && (!Number.isInteger(n) || n < 1 || n > MAX_RECHECK_WEEKS)) {
                onInvalid(`Use a whole number of weeks (1–${MAX_RECHECK_WEEKS}).`);
                return false;
              }
              p.data.recheckWeeks = n;
              return true;
            },
            cellEditor: 'agNumberCellEditor',
            cellEditorParams: { min: 1, max: MAX_RECHECK_WEEKS, precision: 0 },
            cellRenderer: (p: ICellRendererParams<GridItem>) =>
              p.value ? <span>{weeksText(p.value as number)}</span> : <span className="text-ink-4">__ weeks</span>,
          };
        case 'info':
          return {
            ...base,
            editable: false,
            cellClass: 'text-ink-3',
            valueGetter: (p) => (p.data ? String((p.data as unknown as Record<string, unknown>)[spec.id] ?? '') : ''),
          };
        case 'readonly':
          return { ...base, valueGetter: (p) => (p.data ? mediaTypeText(p.data) : '') };
        case 'code':
          return {
            ...base,
            field: 'code',
            pinned: 'left',
            cellClass: 'font-mono',
            tooltipValueGetter: () => 'Click to change the code',
            // A cleared row (NEG-MUM-R-DISCARD_1) has no code left to edit.
            onCellClicked: (p) => p.data && !isDiscardCode(p.data.code) && onOpenCode(p.data),
            cellRenderer: (p: ICellRendererParams<GridItem>) => (
              <button type="button" className="bg-transparent border-0 p-0 text-accent cursor-pointer font-mono text-[12.5px]">
                {p.value as string}
              </button>
            ),
          };
        case 'dateRange':
        case 'date':
          return {
            ...textEdit(),
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              if (!p.data) return false;
              const text = String(p.newValue ?? '').trim();
              if (text && !parseDateRange(text).ok) {
                onInvalid('Use dd/mm/yyyy or dd/mm/yyyy - dd/mm/yyyy.');
                return false;
              }
              (p.data as Record<string, unknown>)[spec.field!] = text;
              return true;
            },
          };
        case 'yesno': {
          const f = spec.field as 'digital' | 'redigital' | 'discard';
          if (f === 'discard') {
            // Discard has one more choice: "Yes and clear code" — asks first (the old code cannot come back), then the server
            // marks the row Discard, renames it PREFIX-DISCARD_n and moves it to the end of the sheet.
            return {
              ...base,
              editable: canDecide,
              valueGetter: (p) => (p.data ? triText(p.data.discard) : ''),
              valueSetter: (p: ValueSetterParams<GridItem>) => {
                if (!p.data) return false;
                if (p.newValue === DISCARD_CLEAR_CODE) {
                  onClearCode(p.data);
                  return false;
                }
                p.data.discard = triParse(p.newValue);
                return true;
              },
              cellEditor: 'agSelectCellEditor',
              cellEditorParams: { values: [...TRI_VALUES, DISCARD_CLEAR_CODE] },
            };
          }
          return {
            ...base,
            editable: canDecide,
            ...triGetterSetter(
              (d) => d[f],
              (d, v) => {
                d[f] = v;
              },
            ),
          };
        }
        case 'flag': {
          const f = spec.field as 'captured' | 'taggedInMls' | 'logged';
          return {
            ...base,
            editable: canDetails,
            valueGetter: (p) => (p.data ? (p.data[f] ? 'Yes' : 'No') : ''),
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              if (!p.data) return false;
              p.data[f] = p.newValue === 'Yes';
              return true;
            },
            cellEditor: 'agSelectCellEditor',
            cellEditorParams: { values: ['Yes', 'No'] },
          };
        }
        case 'disposition':
          return {
            ...base,
            editable: (p) => canDetails && p.data?.dispositionStatus !== 'done',
            valueGetter: (p) => (p.data?.disposition === 'return' ? 'Return' : p.data?.disposition === 'discard' ? 'Discard' : ''),
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              if (!p.data) return false;
              p.data.disposition = p.newValue === 'Return' ? 'return' : p.newValue === 'Discard' ? 'discard' : null;
              return true;
            },
            cellEditor: 'agSelectCellEditor',
            cellEditorParams: { values: ['', 'Return', 'Discard'] },
          };
        case 'duplicate':
          return {
            ...base,
            cellClass: 'font-mono',
            editable: (p) => canDetails && !p.data?.duplicateCode,
            cellEditor: 'agTextCellEditor',
            valueGetter: (p) =>
              p.data?.duplicateCode
                ? p.data.duplicateCode
                : p.data?.duplicatedBy.length
                  ? `Duplicated by ${p.data.duplicatedBy.join(', ')}`
                  : '',
            // Typing a code never edits the cell — it opens the "which is the main one?" dialog.
            valueSetter: (p: ValueSetterParams<GridItem>) => {
              const text = String(p.newValue ?? '').trim();
              if (p.data && text) onDuplicate(p.data, text);
              return false;
            },
          };
        default:
          return textEdit();
      }
    };

    // The Archive code is pinned, so it sits outside the department bands (AG Grid would
    // otherwise split "Details" into two bands at the pin boundary).
    const codeCol = columns.find((c) => c.kind === 'code');
    const groups: ColGroupDef<GridItem>[] = DEPARTMENTS.map((d) => ({
      headerName: deptLabel(d.id),
      marryChildren: true,
      headerGroupComponent: DeptHeader,
      headerGroupComponentParams: {
        onOpenSectionMenu,
        info: {
          label: deptLabel(d.id),
          active: onlyDept === d.id,
          onShowOnly: () => onShowOnly(d.id),
          onShowAll: () => onShowOnly(null),
          onHideAll: () => onHideDept(d.id),
        } satisfies SectionMenuInfo,
      } satisfies Partial<DeptHeaderParams>,
      children: columns.filter((c) => c.dept === d.id && c.kind !== 'code').map(build),
    })).filter((g) => g.children.length > 0);

    const all: (ColDef<GridItem> | ColGroupDef<GridItem>)[] = [
      {
        colId: 'rowNo',
        headerName: '#',
        filter: false,
        floatingFilter: false,
        width: 78,
        pinned: 'left',
        suppressMovable: true,
        sortable: false,
        resizable: false,
        rowDrag: canReorder,
        valueGetter: (p) => (p.node?.rowIndex ?? 0) + 1,
        cellClass: 'text-ink-4 text-[12px]',
        headerClass: 'text-ink-4',
      },
      ...(codeCol ? [build(codeCol)] : []),
      ...groups,
    ];
    return all.map(lockInactive).map(withMarks(marks));
  }, [marks, columns, canDetails, canDecide, canReorder, refLists, onOpenPhotos, onViewPhotos, onOpenStatus, onDocStage, onOpenCode, onClearCode, onDuplicate, onOpenMenu, onOpenSectionMenu, pinnedIds, onOrder, onPin, onHide, onDeleteColumn, onShowOnly, onHideDept, onlyDept, onInvalid]);

  const onCellValueChanged = (e: CellValueChangedEvent<GridItem>) => {
    if (!e.data) return;
    const spec = specById.get(e.column.getColId());
    if (!spec) return;
    const id = e.data.id;
    if (spec.custom) {
      onSave([id], { custom: { [spec.custom.key]: e.data.custom[spec.custom.key] ?? null } });
      return;
    }
    if (spec.attr) {
      const v = e.data.attrs[spec.id];
      const patch: Record<string, string | number | boolean | null> = { [spec.id]: spec.kind === 'flag' ? v === true : (v ?? null) };
      // Changing a dropdown also saves what it cleared (Category → Subcategory).
      for (const r of spec.resets ?? []) patch[r] = e.data.attrs[r] ?? null;
      onSave([id], { attrs: patch });
      return;
    }
    const field = spec.field as keyof ItemsBulkSet | undefined;
    if (!field) return;
    let value: unknown = (e.data as Record<string, unknown>)[field];
    if (typeof value === 'string' && value.trim() === '') value = null;
    onSave([id], { [field]: value } as ItemsBulkSet);
  };

  const onRowDragEnd = (e: RowDragEndEvent<GridItem>) => {
    const ids: string[] = [];
    e.api.forEachNode((n) => {
      if (n.data) ids.push(n.data.id);
    });
    onReorder(lineIndex, ids);
  };

  return (
    // Full screen asks for "100%": the wrapper must then fill its parent, and the grid fill what the filter bar leaves.
    <div className="flex w-full flex-col" style={height === '100%' ? { height: '100%' } : undefined}>
      {filtersActive ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft bg-accent-soft px-3 py-1.5 text-[12.5px] text-ink-2">
          <span>
            Column filters are on: showing <span className="font-semibold tabular-nums text-ink">{shownCount}</span> of{' '}
            <span className="font-semibold tabular-nums text-ink">{rows.length}</span> rows. Rows cannot be dragged while filtering.
          </span>
          <button
            type="button"
            onClick={() => apiRef.current?.setFilterModel(null)}
            className="h-8 cursor-pointer rounded-[6px] border border-line-strong bg-surface px-3 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-sunken"
          >
            Clear Filters
          </button>
        </div>
      ) : null}
    <div className={height === '100%' ? 'w-full min-h-[160px] flex-1' : 'w-full min-h-[160px]'} style={height === '100%' ? undefined : { height }}>
      <AgGridReact<GridItem>
        // A new grid when the filter row is switched on or off, so the filter boxes appear or go away at once (and no filter is left behind).
        key={filterRow ? 'filters-on' : 'filters-off'}
        theme={gridTheme}
        context={filterContext}
        rowData={rows}
        columnDefs={columnDefs}
        defaultColDef={defaultColDef}
        onFilterChanged={(e: FilterChangedEvent<GridItem>) => syncFilterState(e.api)}
        onRowDataUpdated={(e) => syncFilterState(e.api)}
        onColumnMoved={(e) => {
          // Dropped (not still dragging): remember the new order of the columns of this sheet.
          if (!e.finished || !e.api || e.source !== 'uiColumnMoved') return;
          const ids = e.api.getAllDisplayedColumns().map((c) => c.getColId()).filter((id) => specById.has(id));
          if (ids.length > 0 && ids.join() !== columns.map((c) => c.id).join()) onOrder(ids);
        }}
        getRowId={(p) => p.data.id}
        getRowClass={(p) => {
          const mark = p.data ? marks?.rows.get(p.data.id) : undefined;
          if (mark) return mark === 'added' ? 'hist-row-added' : 'hist-row-removed';
          return p.data && isInactive(p.data) ? 'opacity-60' : undefined;
        }}
        rowSelection={canDetails ? { mode: 'multiRow', checkboxes: true, headerCheckbox: true, enableClickSelection: false, selectAll: 'filtered' } : undefined}
        selectionColumnDef={{ pinned: 'left', width: 44, lockPosition: 'left' }}
        rowDragManaged={canReorder}
        animateRows={canReorder}
        onRowDragEnd={onRowDragEnd}
        onGridReady={(e: GridReadyEvent<GridItem>) => {
          apiRef.current = e.api;
          onApi(lineIndex, e.api);
        }}
        onGridPreDestroyed={() => {
          apiRef.current = null;
          onApi(lineIndex, null);
          onSelectionChange(lineIndex, []);
        }}
        onSelectionChanged={(e: SelectionChangedEvent<GridItem>) =>
          onSelectionChange(lineIndex, e.api.getSelectedRows().map((r) => r.id))
        }
        onCellValueChanged={onCellValueChanged}
        singleClickEdit
        stopEditingWhenCellsLoseFocus
        enterNavigatesVerticallyAfterEdit
        tooltipShowDelay={400}
        overlayNoRowsTemplate="<span>No items match this filter.</span>"
      />
    </div>
    </div>
  );
}
