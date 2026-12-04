import { gunzipSync } from 'node:zlib';
import type { MutationContext } from '@/lib/api';
import { HttpError } from '@/lib/api';
import { connectToDatabase } from '@/lib/mongo';
import { can } from '@/server/permissions';
import { buildPlan, type PlanItem } from '@/server/import/prasadi-app';
import {
  chunkOf,
  ensurePartLot,
  fillPartItems,
  markerPrefixFor,
  originValue,
  photoWorkForPart,
  summarizePlan,
  unfilledIndexes,
} from '@/server/import/prasadi-steps';
import type {
  PrasadiPreviewResponse,
  UploadFillBody,
  UploadFillResponse,
  UploadItemsResponse,
  UploadPartBody,
  UploadPrepareResponse,
  UploadSource,
} from '@/types/import';

/**
 * The PrasadiApp import for a folder chosen in the BROWSER (see types/import.ts). The page reads the folder on the user's own
 * computer and calls these steps one after another; photos are uploaded by the page through the normal item-photo upload.
 * No state is kept here: each call rebuilds the plan from the SQL it is given, so every step can be repeated and the whole
 * import can be resumed (lots are found again by their marker; only items still missing details or photos are touched).
 */

const MAX_SQL_CHARS = 200 * 1024 * 1024;

function decodeSql(src: UploadSource): string {
  if (!src.gz) return src.sql;
  try {
    return gunzipSync(Buffer.from(src.sql, 'base64'), { maxOutputLength: MAX_SQL_CHARS }).toString('utf8');
  } catch {
    throw new HttpError(400, 'The data file could not be read. Choose the folder again.');
  }
}

function planOf(src: UploadSource) {
  const sql = decodeSql(src);
  const plan = buildPlan(sql, new Set(src.imageFiles));
  if (plan.items.length === 0) throw new HttpError(400, 'No items found in that .sql file.');
  const prefix = markerPrefixFor(`upload:${src.sqlName}:${sql.length}`, plan.items.length);
  return { plan, prefix, parts: chunkOf(plan.items, src.perLot) };
}

function assertImporter(ctx: MutationContext) {
  if (!can(ctx.grants, 'lot:create') || !can(ctx.grants, 'lot:edit')) {
    throw new HttpError(403, 'Importing needs permission to create and edit lots.');
  }
}

function partOf(parts: PlanItem[][], index: number): PlanItem[] {
  const part = parts[index];
  if (!part) throw new HttpError(400, 'That part does not exist. Check the folder again.');
  return part;
}

/** Check step: what an import of this folder would do. Writes nothing. */
export async function analyzeUpload(src: UploadSource): Promise<PrasadiPreviewResponse> {
  await connectToDatabase();
  const { plan, prefix } = planOf(src);
  return summarizePlan(plan, { folder: 'Chosen on this computer', sqlFile: src.sqlName, perLot: src.perLot, prefix });
}

/** Finds or creates the lot of one part and says which of its items still need their details. */
export async function prepareUploadPart(body: UploadPartBody, ctx: MutationContext): Promise<UploadPrepareResponse> {
  assertImporter(ctx);
  await connectToDatabase();
  const { prefix, parts } = planOf(body);
  const part = partOf(parts, body.part);
  const lot = await ensurePartLot({ prefix, index: body.part, total: parts.length, size: part.length, origin: await originValue(), ctx });
  return {
    lotId: lot.lotId,
    lotReference: lot.reference,
    itemCount: part.length,
    unfilled: await unfilledIndexes(lot.lotId, ctx, part.length),
  };
}

/** Fills the details of a batch of items (by position) of one part. */
export async function fillUploadPart(body: UploadFillBody, ctx: MutationContext): Promise<UploadFillResponse> {
  assertImporter(ctx);
  await connectToDatabase();
  const { prefix, parts } = planOf(body);
  const part = partOf(parts, body.part);
  const lot = await ensurePartLot({ prefix, index: body.part, total: parts.length, size: part.length, origin: await originValue(), ctx });
  const notes: string[] = [];
  const filled = await fillPartItems(lot.lotId, part, body.indexes, ctx, (t) => {
    if (notes.length < 25) notes.push(t);
  });
  return { filled, notes };
}

/** The items of one part that have photos in the data, with what is already there, so the page can upload what is missing. */
export async function itemsUploadPart(body: UploadPartBody, ctx: MutationContext): Promise<UploadItemsResponse> {
  assertImporter(ctx);
  await connectToDatabase();
  const { prefix, parts } = planOf(body);
  const part = partOf(parts, body.part);
  const lot = await ensurePartLot({ prefix, index: body.part, total: parts.length, size: part.length, origin: await originValue(), ctx });
  return { items: await photoWorkForPart(lot.lotId, part, ctx) };
}
