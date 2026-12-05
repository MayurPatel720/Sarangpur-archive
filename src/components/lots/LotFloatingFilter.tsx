'use client';

import type { CustomFloatingFilterProps } from 'ag-grid-react';
import { ColumnFilterInput, YESNO_FILTER_OPTIONS, type FilterOption } from '@/components/ui/ColumnFilterInput';
import type { ColumnSpec } from '@/lib/item-columns';
import { ITEM_STATUS_LABELS } from '@/lib/item-status';
import { refOptions, type RefLists } from '@/lib/ref-lists';

/** What the grid passes to every filter box (the grid's `context`). */
export interface LotFilterContext {
  specs: Map<string, ColumnSpec>;
  refLists: RefLists;
}

const BLANK = '__blank__';

interface TextModel {
  filterType: 'text';
  type: 'contains' | 'equals' | 'blank';
  filter?: string;
}

/** The fixed choices of a column, or null when it is free text. The value of each is the text the cell shows. */
function choicesOf(spec: ColumnSpec | undefined, refLists: RefLists): FilterOption[] | null {
  if (!spec) return null;
  switch (spec.kind) {
    case 'yesno':
      return YESNO_FILTER_OPTIONS.map((o) => (o.value === 'blank' ? { ...o, value: BLANK } : { ...o, value: o.label }));
    case 'flag':
      return [
        { value: 'Yes', label: 'Yes' },
        { value: BLANK, label: 'Blank' },
      ];
    case 'status':
      return Object.values(ITEM_STATUS_LABELS).map((l) => ({ value: l, label: l }));
    case 'photo':
      return [
        { value: 'with photo', label: 'With photo' },
        { value: 'no photo', label: 'No photo' },
      ];
    case 'docStage':
      return [
        { value: 'done', label: 'Done' },
        { value: 'current', label: 'Current' },
        { value: BLANK, label: 'Blank' },
      ];
    case 'ref':
      return refOptions(spec, refLists).map((o) => ({ value: o.label, label: o.label }));
    default:
      return null;
  }
}

/**
 * The filter box under a heading in a lot's Items tab. It looks and behaves like the Master Excel's (see ColumnFilterInput):
 * "Filter…" for text, an All / option dropdown for Yes / No, lists, status and photo. It drives the column's AG Grid text filter.
 */
export function LotFloatingFilter(props: CustomFloatingFilterProps) {
  const ctx = props.context as LotFilterContext;
  const colId = props.column.getColId();
  const spec = ctx.specs.get(colId);
  const choices = choicesOf(spec, ctx.refLists);
  const model = props.model as TextModel | null;
  const label = spec?.label ?? colId;
  const name = `filter-${colId}`;

  if (!choices) {
    return (
      <ColumnFilterInput
        type="text"
        value={model?.type === 'contains' ? (model.filter ?? '') : ''}
        onChange={(v) => props.onModelChange(v === '' ? null : { filterType: 'text', type: 'contains', filter: v })}
        label={label}
        name={name}
      />
    );
  }
  const value = !model ? '' : model.type === 'blank' ? BLANK : (choices.find((o) => o.value.toLowerCase() === (model.filter ?? '').toLowerCase())?.value ?? '');
  return (
    <ColumnFilterInput
      type="select"
      value={value}
      options={choices}
      onChange={(v) => props.onModelChange(v === '' ? null : v === BLANK ? { filterType: 'text', type: 'blank' } : { filterType: 'text', type: 'equals', filter: v })}
      label={label}
      name={name}
    />
  );
}
