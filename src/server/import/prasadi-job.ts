import { randomUUID } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import type { MutationContext } from '@/lib/api';
import { HttpError } from '@/lib/api';
import { connectToDatabase } from '@/lib/mongo';
import { can } from '@/server/permissions';
import { addItemImage } from '@/server/lots/item-images';
import { buildPlan, type PlanItem, type PrasadiPlan } from '@/server/import/prasadi-app';
import { chunkOf, ensurePartLot, fillPartItems, markerPrefixFor, originValue, photoWorkForPart, summarizePlan, unfilledIndexes } from '@/server/import/prasadi-steps';
import type { PrasadiImportBody, PrasadiPreviewResponse, PrasadiStatusResponse } from '@/types/import';

/**
 * The PrasadiApp import behind the Import screen. A folder ON THE SERVER holds the .sql export and an images/ folder.
 * `previewPrasadi` reads it and says what would happen (nothing is written). `startPrasadiImport` runs it in the background
 * (creating lots, filling the items, adding the photos) while the screen polls `getPrasadiJob`. It goes through the app's own
 * intake, Excel-import and photo-upload code, so audit entries, statuses and photo storage are exactly what the app writes.
 *
 * Run it again on the same folder to add what is missing (for example photos that failed): lots already made are found by
 * their marker and left alone. Progress is kept in memory, so it is lost if the server restarts (the data already saved stays).
 */

const MAX_SQL_BYTES = 300 * 1024 * 1024;
const PHOTO_WORKERS = 4;
const MAX_NOTES = 25;

/* ------------------------------------------------------------------- reading the folder */

interface FolderData {
  root: string;
  sqlFile: string;
  sql: string;
  imagesDir: string | null;
  imageFiles: Set<string>;
}

async function readFolder(folder: string): Promise<FolderData> {
  const root = resolve(folder.trim());
  if (!isAbsolute(folder.trim())) throw new HttpError(400, 'Use a full folder path.');
  try {
    if (!(await stat(/* turbopackIgnore: true */ root)).isDirectory()) throw new Error('not a folder');
  } catch {
    throw new HttpError(400, "That folder doesn't exist or this server can't reach it.");
  }
  const entries = await readdir(/* turbopackIgnore: true */ root, { withFileTypes: true });
  const sqls = entries.filter((e) => e.isFile() && /\.sql$/i.test(e.name));
  const pick = sqls.length === 1 ? sqls[0] : sqls.find((e) => /prasadi/i.test(e.name));
  if (!pick) {
    throw new HttpError(400, sqls.length === 0 ? 'No .sql file in that folder. Choose the folder that holds the PrasadiApp export.' : 'More than one .sql file in that folder. Keep only the PrasadiApp one.');
  }
  const sqlPath = join(/* turbopackIgnore: true */ root, pick.name);
  if ((await stat(/* turbopackIgnore: true */ sqlPath)).size > MAX_SQL_BYTES) throw new HttpError(400, 'That .sql file is too large (over 300 MB).');
  const sql = await readFile(/* turbopackIgnore: true */ sqlPath, 'utf8');
  const imagesEntry = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === 'images');
  const imagesDir = imagesEntry ? join(/* turbopackIgnore: true */ root, imagesEntry.name) : null;
  const imageFiles = new Set(imagesDir ? await readdir(/* turbopackIgnore: true */ imagesDir) : []);
  return { root, sqlFile: pick.name, sql, imagesDir, imageFiles };
}

/* ----------------------------------------------------------------------------- preview */

export async function previewPrasadi(body: PrasadiImportBody): Promise<PrasadiPreviewResponse> {
  await connectToDatabase();
  const data = await readFolder(body.folder);
  const plan = buildPlan(data.sql, data.imageFiles);
  if (plan.items.length === 0) throw new HttpError(400, 'No items found in that .sql file.');
  const prefix = markerPrefixFor(data.root.toLowerCase() + ':' + data.sql.length, plan.items.length);
  return summarizePlan(plan, { folder: data.root, sqlFile: data.sqlFile, perLot: body.perLot, prefix });
}

/* -------------------------------------------------------------------------------- jobs */

interface Job extends PrasadiStatusResponse {
  userId: string;
}
const store = globalThis as unknown as { __prasadiJobs?: Map<string, Job> };
const jobs = (store.__prasadiJobs ??= new Map<string, Job>());

export function getPrasadiJob(jobId: string, userId: string): PrasadiStatusResponse {
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) throw new HttpError(404, 'That import is not running any more. If the server restarted, start it again: lots already made are kept.');
  const { userId: _owner, ...status } = job;
  return status;
}

function note(job: Job, text: string) {
  if (job.notes.length < MAX_NOTES) job.notes.push(text);
}

export async function startPrasadiImport(body: PrasadiImportBody, ctx: MutationContext): Promise<{ jobId: string }> {
  if (!can(ctx.grants, 'lot:create') || !can(ctx.grants, 'lot:edit')) {
    throw new HttpError(403, 'Importing needs permission to create and edit lots.');
  }
  for (const j of jobs.values()) if (!j.finished) throw new HttpError(409, 'An import is already running. Wait for it to finish.');
  const data = await readFolder(body.folder); // fail fast, before the background run
  const job: Job = {
    userId: ctx.userId,
    jobId: randomUUID(),
    phase: 'starting',
    message: 'Reading the folder…',
    lotsTotal: 0,
    lotsDone: 0,
    itemsTotal: 0,
    itemsDone: 0,
    photosTotal: 0,
    photosDone: 0,
    photosFailed: 0,
    notes: [],
    lots: [],
    finished: false,
  };
  jobs.set(job.jobId, job);
  // Keep only a few finished jobs around.
  for (const [id, j] of jobs) if (j.finished && id !== job.jobId && jobs.size > 5) jobs.delete(id);
  void run(job, data, body, ctx).catch((e: unknown) => {
    job.phase = 'failed';
    job.finished = true;
    job.message = e instanceof Error ? e.message : 'The import stopped unexpectedly.';
  });
  return { jobId: job.jobId };
}

async function run(job: Job, data: FolderData, body: PrasadiImportBody, ctx: MutationContext) {
  await connectToDatabase();
  const plan: PrasadiPlan = buildPlan(data.sql, data.imageFiles);
  if (plan.items.length === 0) throw new HttpError(400, 'No items found in that .sql file.');
  const parts = chunkOf(plan.items, body.perLot);
  const prefix = markerPrefixFor(data.root.toLowerCase() + ':' + data.sql.length, plan.items.length);
  const origin = await originValue();
  const addNote = (text: string) => note(job, text);

  job.itemsTotal = plan.items.length;
  job.photosTotal = plan.photoFiles;
  job.lotsTotal = parts.length;
  job.phase = 'lots';

  const done: { lotId: string; items: PlanItem[] }[] = [];
  for (const [i, part] of parts.entries()) {
    job.message = `Creating lot ${i + 1} of ${parts.length}…`;
    const lot = await ensurePartLot({ prefix, index: i, total: parts.length, size: part.length, origin, ctx });
    // Only items without details yet are filled, so a re-run continues instead of starting over.
    await fillPartItems(lot.lotId, part, await unfilledIndexes(lot.lotId, ctx, part.length), ctx, addNote);
    job.lotsDone += 1;
    job.itemsDone += part.length;
    job.lots.push({ id: lot.lotId, lotReference: lot.reference, items: part.length });
    done.push({ lotId: lot.lotId, items: part });
  }

  // Photos: matched to items by the old code kept in Item history, so a re-run only fills what is missing.
  job.phase = 'photos';
  job.message = 'Adding photos…';
  const queue: { lotId: string; itemId: string; item: PlanItem }[] = [];
  for (const d of done) {
    for (const w of await photoWorkForPart(d.lotId, d.items, ctx)) {
      if (w.imageCount > 0) {
        job.photosDone += w.photos.length; // already has its photos from an earlier run
        continue;
      }
      const item = d.items.find((x) => x.oldCode === w.oldCode);
      if (item) queue.push({ lotId: d.lotId, itemId: w.id, item });
    }
  }
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const q = queue[next++]!;
      for (const ph of q.item.photos) {
        try {
          if (!data.imagesDir) throw new Error('no images folder');
          const bytes = await readFile(/* turbopackIgnore: true */ join(/* turbopackIgnore: true */ data.imagesDir, basename(ph.file)));
          const file = new File([new Uint8Array(bytes)], basename(ph.file), { type: 'image/jpeg' });
          await addItemImage(q.lotId, q.itemId, { file, caption: ph.kind === 'thumb' ? 'Cover' : 'Gallery', format: 'prasadi', width: 800, height: 600 }, ctx);
          job.photosDone += 1;
        } catch (e) {
          job.photosFailed += 1;
          note(job, `Photo ${ph.file} (${q.item.title}): ${e instanceof Error ? e.message : 'failed'}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PHOTO_WORKERS, queue.length) }, worker));

  job.phase = 'done';
  job.finished = true;
  job.message =
    job.photosFailed > 0
      ? `Imported ${job.itemsTotal} items in ${job.lotsTotal} lot${job.lotsTotal === 1 ? '' : 's'}. ${job.photosFailed} photo${job.photosFailed === 1 ? '' : 's'} failed: run the import again to add them.`
      : `Imported ${job.itemsTotal} items in ${job.lotsTotal} lot${job.lotsTotal === 1 ? '' : 's'}, with ${job.photosDone} photo${job.photosDone === 1 ? '' : 's'}.`;
}

/* --------------------------------------------------------------------- preview photos */

const PREVIEW_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/**
 * One photo of the data folder for the import preview, resized so a page of thumbnails loads fast. Only a plain file name inside
 * the folder's images/ folder is served (no paths, no other folders), and only picture types.
 */
export async function readPreviewImage(folder: string, file: string, size: 'thumb' | 'large'): Promise<{ bytes: Buffer; contentType: string } | null> {
  const ext = file.split('.').pop()?.toLowerCase() ?? '';
  if (!file || file !== basename(file) || !PREVIEW_TYPES[ext] || !folder.trim() || !isAbsolute(folder.trim())) return null;
  try {
    const root = resolve(folder.trim());
    const entries = await readdir(/* turbopackIgnore: true */ root, { withFileTypes: true });
    const dir = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === 'images');
    if (!dir) return null;
    const bytes = await readFile(/* turbopackIgnore: true */ join(/* turbopackIgnore: true */ root, dir.name, file));
    try {
      const { default: sharp } = await import('sharp');
      const px = size === 'large' ? 1400 : 240;
      const out = await sharp(bytes).rotate().resize({ width: px, height: px, fit: size === 'large' ? 'inside' : 'cover', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
      return { bytes: out, contentType: 'image/jpeg' };
    } catch {
      return { bytes, contentType: PREVIEW_TYPES[ext]! }; // not decodable here: send it as it is
    }
  } catch {
    return null;
  }
}
