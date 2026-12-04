import { createHash } from 'node:crypto';
import type { MutationContext } from '@/lib/api';
import { HttpError } from '@/lib/api';
import { ArchiveLot } from '@/models/ArchiveLot';
import { getActiveReferenceItems } from '@/server/reference';
import { createIntake } from '@/server/lots/mutations';
import { getItemsGrid } from '@/server/lots/item-grid';
import { importItems } from '@/server/lots/item-import';
import { DETAILS, oldCodeOf, type PlanItem, type PrasadiPlan } from '@/server/import/prasadi-app';
import { ROWS_CAP, type PrasadiPreviewResponse } from '@/types/import';

/**
 * The steps of a PrasadiApp import, shared by the server-folder import (prasadi-job.ts, one background job) and the
 * browser import (prasadi-upload.ts, one small request per step). Every step is safe to repeat: lots are found again by
 * their marker, and only items that still lack their details or photos are touched.
 */

export const chunkOf = <T>(list: T[], size: number): T[][] => {
  const n = size > 0 ? size : Math.max(1, list.length);
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One marker per source + data, so a re-run finds the lots an earlier run made. `seed` names the source (a folder path, or an uploaded file). */
export function markerPrefixFor(seed: string, itemCount: number): string {
  const hash = createHash('sha1').update(`${seed}:${itemCount}`).digest('hex').slice(0, 8);
  return `PrasadiApp import [${hash}]`;
}

export const partMarker = (prefix: string, index: number, total: number) => `${prefix} · part ${index + 1} of ${total}`;

/** What the Check step shows. */
export async function summarizePlan(
  plan: PrasadiPlan,
  info: { folder: string; sqlFile: string; perLot: number; prefix: string },
): Promise<PrasadiPreviewResponse> {
  const existingLots = await ArchiveLot.countDocuments({ senderRemarks: new RegExp('^' + escapeRe(info.prefix)) });
  const cell = (p: PlanItem, k: string) => p.cells[`${DETAILS}${k}`] ?? '';
  return {
    folder: info.folder,
    sqlFile: info.sqlFile,
    itemCount: plan.items.length,
    categoryCount: plan.categoryCount,
    photoRows: plan.photoRows,
    photosFound: plan.photoFiles,
    itemsWithPhotos: plan.items.filter((p) => p.photos.length > 0).length,
    lotCount: chunkOf(plan.items, info.perLot).length,
    perLot: info.perLot,
    existingLots,
    attention: plan.attention.slice(0, 40),
    rows: plan.items.slice(0, ROWS_CAP).map((p, i) => ({
      n: i + 1,
      title: p.title,
      category: cell(p, 'Category'),
      subcategory: cell(p, 'Subcategory'),
      guru: cell(p, 'Guru'),
      usedOn: cell(p, 'Date used by Guru'),
      area: cell(p, 'Area used by Guru'),
      details: cell(p, 'Item details').slice(0, 220),
      history: cell(p, 'Item history').slice(0, 220),
      room: cell(p, 'Room'),
      cabinet: cell(p, 'Cabinet'),
      shelf: cell(p, 'Shelf'),
      received: cell(p, 'Date received'),
      photos: p.photos,
      unmatched: p.unmatched,
    })),
    rowsTruncated: plan.items.length > ROWS_CAP,
  };
}

export async function originValue(): Promise<string> {
  const origin = (await getActiveReferenceItems('originSource'))[0]?.value;
  if (!origin) throw new HttpError(400, 'Add at least one Origin in Admin → Lists first.');
  return origin;
}

/** The lot for one part: found by its marker, or created (empty items, details not yet filled). */
export async function ensurePartLot(args: {
  prefix: string;
  index: number;
  total: number;
  size: number;
  origin: string;
  ctx: MutationContext;
}): Promise<{ lotId: string; reference: string; created: boolean }> {
  const marker = partMarker(args.prefix, args.index, args.total);
  const found = await ArchiveLot.findOne({ senderRemarks: marker }).select('_id lotReference').lean();
  if (found) return { lotId: String(found._id), reference: found.lotReference, created: false };
  const made = await createIntake(
    {
      dateReceived: new Date().toISOString(),
      originSource: args.origin,
      owner: { name: 'PrasadiApp (import)' },
      locationReceiver: { name: 'Archive Receiver' },
      mediaLines: [{ format: 'prasadi', dataType: 'physical', mediaSubtype: 'Prasadi', quantity: args.size }],
      reasonForSending: 'Items imported from the old PrasadiApp database.',
      senderRemarks: marker,
    },
    args.ctx,
  );
  return { lotId: made.id, reference: made.lotReference, created: true };
}

const hasHistory = (it: { attrs: unknown }) => String((it.attrs as Record<string, unknown>).history ?? '').trim() !== '';

/** Which items of a lot (by position) still have no details filled in. */
export async function unfilledIndexes(lotId: string, ctx: MutationContext, size: number): Promise<number[]> {
  const grid = await getItemsGrid(lotId, { userId: ctx.userId, grants: ctx.grants });
  return grid.items
    .slice(0, size)
    .map((it, k) => (hasHistory(it) ? -1 : k))
    .filter((k) => k >= 0);
}

/**
 * Fills the details of the given items (by position) with the plan's cells, using the same cell checks as typing in the grid.
 * A value the lists do not have is skipped (and reported), not a reason to stop.
 */
export async function fillPartItems(
  lotId: string,
  part: PlanItem[],
  indexes: number[],
  ctx: MutationContext,
  note: (text: string) => void,
): Promise<number> {
  if (indexes.length === 0) return 0;
  const grid = await getItemsGrid(lotId, { userId: ctx.userId, grants: ctx.grants });
  let rows = indexes
    .filter((k) => grid.items[k] && part[k])
    .map((k) => ({ code: grid.items[k]!.code, cells: { ...part[k]!.cells } }));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const check = await importItems(lotId, { apply: false, rows }, ctx);
    if (check.errors.length === 0) break;
    const bad = new Map<string, Set<string>>();
    for (const e of check.errors) {
      const label = e.column.split(' › ').pop() ?? e.column;
      bad.set(e.code, (bad.get(e.code) ?? new Set()).add(label));
      note(`${e.code}: ${label} skipped (${e.message})`);
    }
    rows = rows.map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).filter(([h]) => !bad.get(r.code)?.has(h.split('|').pop() ?? h))) }));
  }
  await importItems(lotId, { apply: true, rows }, ctx);
  return rows.length;
}

export interface PhotoWork {
  id: string;
  oldCode: string;
  title: string;
  imageCount: number;
  photos: { file: string; kind: string }[];
}

/** Items of a lot that have photos in the data, matched by the old code kept in Item history (so a re-run only fills what is missing). */
export async function photoWorkForPart(lotId: string, part: PlanItem[], ctx: MutationContext): Promise<PhotoWork[]> {
  const grid = await getItemsGrid(lotId, { userId: ctx.userId, grants: ctx.grants });
  const byOld = new Map<string, { id: string; imageCount: number }>();
  for (const it of grid.items) {
    const code = oldCodeOf(String((it.attrs as Record<string, unknown>).history ?? ''));
    if (code) byOld.set(code, { id: it.id, imageCount: it.imageCount });
  }
  const out: PhotoWork[] = [];
  for (const p of part) {
    const hit = byOld.get(p.oldCode);
    if (hit && p.photos.length > 0) out.push({ id: hit.id, oldCode: p.oldCode, title: p.title, imageCount: hit.imageCount, photos: p.photos });
  }
  return out;
}
