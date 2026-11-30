import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import type { MutationContext } from '@/lib/api';
import { HttpError } from '@/lib/api';
import { connectToDatabase } from '@/lib/mongo';
import { ArchiveLot } from '@/models/ArchiveLot';
import { can } from '@/server/permissions';
import { getActiveReferenceItems } from '@/server/reference';
import { createIntake } from '@/server/lots/mutations';
import { getItemsGrid } from '@/server/lots/item-grid';
import { importItems } from '@/server/lots/item-import';
import { addItemImage } from '@/server/lots/item-images';
import { DETAILS, buildPlan, oldCodeOf, type PlanItem, type PrasadiPlan } from '@/server/import/prasadi-app';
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

const chunkOf = <T>(list: T[], size: number): T[][] => {
  const n = size > 0 ? size : Math.max(1, list.length);
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

/** One marker per folder + data, so a re-run finds the lots an earlier run made. */
function markerPrefix(data: FolderData, itemCount: number): string {
  const hash = createHash('sha1').update(`${data.root.toLowerCase()}:${data.sql.length}:${itemCount}`).digest('hex').slice(0, 8);
  return `PrasadiApp import [${hash}]`;
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ----------------------------------------------------------------------------- preview */

export async function previewPrasadi(body: PrasadiImportBody): Promise<PrasadiPreviewResponse> {
  await connectToDatabase();
  const data = await readFolder(body.folder);
  const plan = buildPlan(data.sql, data.imageFiles);
  if (plan.items.length === 0) throw new HttpError(400, 'No items found in that .sql file.');
  const prefix = markerPrefix(data, plan.items.length);
  const existingLots = await ArchiveLot.countDocuments({ senderRemarks: new RegExp('^' + escapeRe(prefix)) });
  const cell = (p: PlanItem, k: string) => p.cells[`${DETAILS}${k}`] ?? '';
  return {
    folder: data.root,
    sqlFile: data.sqlFile,
    itemCount: plan.items.length,
    categoryCount: plan.categoryCount,
    photoRows: plan.photoRows,
    photosFound: plan.photoFiles,
    lotCount: chunkOf(plan.items, body.perLot).length,
    perLot: body.perLot,
    existingLots,
    attention: plan.attention.slice(0, 40),
    sample: plan.items.slice(0, 8).map((p) => ({ title: p.title, category: cell(p, 'Category'), guru: cell(p, 'Guru'), room: cell(p, 'Room'), photoCount: p.photos.length })),
  };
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
  const prefix = markerPrefix(data, plan.items.length);
  const origin = (await getActiveReferenceItems('originSource'))[0]?.value;
  if (!origin) throw new HttpError(400, 'Add at least one Origin in Admin → Lists first.');
  const actor = { userId: ctx.userId, grants: ctx.grants };

  job.itemsTotal = plan.items.length;
  job.photosTotal = plan.photoFiles;
  job.lotsTotal = parts.length;
  job.phase = 'lots';

  const done: { lotId: string; items: PlanItem[] }[] = [];
  for (const [i, part] of parts.entries()) {
    const marker = `${prefix} · part ${i + 1} of ${parts.length}`;
    job.message = `Creating lot ${i + 1} of ${parts.length}…`;
    let lot = await ArchiveLot.findOne({ senderRemarks: marker }).select('_id lotReference').lean();
    let lotId = lot ? String(lot._id) : '';
    let reference = lot?.lotReference ?? '';
    if (!lot) {
      const made = await createIntake(
        {
          dateReceived: new Date().toISOString(),
          originSource: origin,
          owner: { name: 'PrasadiApp (import)' },
          locationReceiver: { name: 'Archive Receiver' },
          mediaLines: [{ format: 'prasadi', dataType: 'physical', mediaSubtype: 'Prasadi', quantity: part.length }],
          reasonForSending: 'Items imported from the old PrasadiApp database.',
          senderRemarks: marker,
        },
        ctx,
      );
      lotId = made.id;
      reference = made.lotReference;
      const grid = await getItemsGrid(lotId, actor);
      let rows = grid.items.slice(0, part.length).map((it, k) => ({ code: it.code, cells: { ...part[k]!.cells } }));
      // The same cell checks as typing in the grid. A value the lists do not have is skipped (and reported), not a reason to stop.
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const check = await importItems(lotId, { apply: false, rows }, ctx);
        if (check.errors.length === 0) break;
        const bad = new Map<string, Set<string>>();
        for (const e of check.errors) {
          const label = e.column.split(' › ').pop() ?? e.column;
          bad.set(e.code, (bad.get(e.code) ?? new Set()).add(label));
          note(job, `${e.code}: ${label} skipped (${e.message})`);
        }
        rows = rows.map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).filter(([h]) => !bad.get(r.code)?.has(h.split('|').pop() ?? h))) }));
      }
      await importItems(lotId, { apply: true, rows }, ctx);
    }
    job.lotsDone += 1;
    job.itemsDone += part.length;
    job.lots.push({ id: lotId, lotReference: reference, items: part.length });
    done.push({ lotId, items: part });
  }

  // Photos: matched to items by the old code kept in Item history, so a re-run only fills what is missing.
  job.phase = 'photos';
  job.message = 'Adding photos…';
  const queue: { lotId: string; itemId: string; item: PlanItem }[] = [];
  for (const d of done) {
    const grid = await getItemsGrid(d.lotId, actor);
    const byOld = new Map<string, { id: string; imageCount: number }>();
    for (const it of grid.items) {
      const code = oldCodeOf(String((it.attrs as Record<string, unknown>).history ?? ''));
      if (code) byOld.set(code, { id: it.id, imageCount: it.imageCount });
    }
    for (const p of d.items) {
      const hit = byOld.get(p.oldCode);
      if (!hit || p.photos.length === 0) continue;
      if (hit.imageCount > 0) {
        job.photosDone += p.photos.length; // already has its photos from an earlier run
        continue;
      }
      queue.push({ lotId: d.lotId, itemId: hit.id, item: p });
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
