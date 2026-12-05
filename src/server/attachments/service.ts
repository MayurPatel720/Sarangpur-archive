import { Types, type FilterQuery } from 'mongoose';
import { HttpError, type MutationContext } from '@/lib/api';
import { FORMATS } from '@/lib/domain';
import { connectToDatabase } from '@/lib/mongo';
import { ActivityLog } from '@/models/ActivityLog';
import { ArchiveLot } from '@/models/ArchiveLot';
import { Attachment, type AttachmentDoc } from '@/models/Attachment';
import { Project } from '@/models/Project';
import { can } from '@/server/permissions';
import type { AttachmentDto, AttachmentListQuery, AttachmentListResponse } from '@/types/attachment';
import {
  attachmentStorage,
  datedName,
  folderPath,
  freeName,
  guessContentType,
  removeFile,
  requireAttachmentStorage,
  resolveInside,
  saveStream,
} from './files';

/**
 * Attachments: files kept with a lot or a project. Viewing and uploading follow `lot:view` / `project:view`; deleting needs
 * `lot:edit` / `project:edit`. Bytes go to the own-server folder (see files.ts); this file keeps the records and the trail.
 */

const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Row = AttachmentDoc & { _id: unknown };

function shape(d: Row, ctx: MutationContext): AttachmentDto {
  return {
    id: String(d._id),
    fileName: d.fileName,
    storagePath: d.storagePath,
    contentType: d.contentType,
    sizeBytes: d.sizeBytes,
    note: d.note ?? null,
    lotId: d.lot ? String(d.lot) : null,
    lotReference: d.lotReference ?? null,
    projectId: d.project ? String(d.project) : null,
    projectCode: d.projectCode ?? null,
    projectName: d.projectName ?? null,
    uploadedByName: d.uploadedByName ?? null,
    uploadedAt: new Date(d.uploadedAt).toISOString(),
    canDelete: d.lot ? can(ctx.grants, 'lot:edit') : can(ctx.grants, 'project:edit'),
  };
}

const TYPE_FILTER: Record<string, FilterQuery<AttachmentDoc>> = {
  image: { contentType: /^image\// },
  video: { contentType: /^video\// },
  audio: { contentType: /^audio\// },
  document: { $or: [{ contentType: /^text\// }, { contentType: /pdf|msword|wordprocessingml|presentation|opendocument\.text/ }] },
  sheet: { contentType: /spreadsheet|ms-excel|csv/ },
};

export async function listAttachments(query: AttachmentListQuery, ctx: MutationContext): Promise<AttachmentListResponse> {
  await connectToDatabase();
  const storage = await attachmentStorage();
  const and: FilterQuery<AttachmentDoc>[] = [];
  let canUpload = false;

  if (query.lot) {
    if (!Types.ObjectId.isValid(query.lot)) throw new HttpError(404, 'Lot not found.');
    if (!can(ctx.grants, 'lot:view')) throw new HttpError(403, 'Your role does not allow this action.');
    and.push({ lot: new Types.ObjectId(query.lot) });
    canUpload = true;
  } else if (query.project) {
    if (!Types.ObjectId.isValid(query.project)) throw new HttpError(404, 'Project not found.');
    if (!can(ctx.grants, 'project:view')) throw new HttpError(403, 'Your role does not allow this action.');
    and.push({ project: new Types.ObjectId(query.project) });
    canUpload = true;
  } else {
    // Everything the user may see: lot files of the formats their role holds, and project files if they can view projects.
    const formats = FORMATS.filter((f) => can(ctx.grants, `format:${f}` as never));
    const seeLots = can(ctx.grants, 'lot:view');
    const seeProjects = can(ctx.grants, 'project:view');
    if (!seeLots && !seeProjects) throw new HttpError(403, 'Your role does not allow this action.');
    const any: FilterQuery<AttachmentDoc>[] = [];
    if (seeLots) any.push({ lot: { $ne: null }, format: { $in: formats } });
    if (seeProjects) any.push({ lot: null, project: { $ne: null } });
    and.push({ $or: any });
  }
  if (query.type && query.type !== 'other') and.push(TYPE_FILTER[query.type]!);
  if (query.type === 'other') and.push({ $nor: Object.values(TYPE_FILTER) });
  const q = query.q?.trim();
  if (q) {
    const rx = new RegExp(esc(q), 'i');
    and.push({ $or: [{ fileName: rx }, { lotReference: rx }, { projectCode: rx }, { projectName: rx }, { note: rx }, { uploadedByName: rx }] });
  }
  const filter: FilterQuery<AttachmentDoc> = and.length ? { $and: and } : {};

  const [rows, total, sum] = await Promise.all([
    Attachment.find(filter)
      .sort({ uploadedAt: -1 })
      .skip((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .lean(),
    Attachment.countDocuments(filter),
    Attachment.aggregate<{ _id: null; bytes: number }>([{ $match: filter }, { $group: { _id: null, bytes: { $sum: '$sizeBytes' } } }]),
  ]);
  return {
    items: rows.map((r) => shape(r as Row, ctx)),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalBytes: sum[0]?.bytes ?? 0,
    storage: { available: storage.available, reason: storage.reason },
    canUpload: canUpload && storage.available,
  };
}

interface Owner {
  lot: { _id: Types.ObjectId; lotReference: string; format: string } | null;
  project: { _id: Types.ObjectId; code: string; name: string } | null;
  /** The project whose folder the files go in (a lot's first project, or the project itself). */
  folderProjectName: string | null;
}

async function resolveOwner(target: { lot?: string; project?: string }): Promise<Owner> {
  if (target.lot) {
    if (!Types.ObjectId.isValid(target.lot)) throw new HttpError(404, 'Lot not found.');
    const lot = await ArchiveLot.findById(target.lot).select('lotReference format projectIds syncProjectId').lean();
    if (!lot) throw new HttpError(404, 'Lot not found.');
    const pid = (lot.syncProjectId as Types.ObjectId | null) ?? (lot.projectIds as Types.ObjectId[] | undefined)?.[0] ?? null;
    const p = pid ? await Project.findById(pid).select('code name').lean() : null;
    return {
      lot: { _id: lot._id, lotReference: lot.lotReference, format: lot.format },
      project: p ? { _id: p._id, code: p.code, name: p.name } : null,
      folderProjectName: p?.name ?? null,
    };
  }
  if (target.project) {
    if (!Types.ObjectId.isValid(target.project)) throw new HttpError(404, 'Project not found.');
    const p = await Project.findById(target.project).select('code name').lean();
    if (!p) throw new HttpError(404, 'Project not found.');
    return { lot: null, project: { _id: p._id, code: p.code, name: p.name }, folderProjectName: p.name };
  }
  throw new HttpError(400, 'Say which lot or project the file belongs to.');
}

/**
 * Saves one uploaded file (the request body is the file itself, streamed to disk). `fileName` is what the browser called it.
 * A lot file also remembers the lot's project (for its folder and for the Attachments page), but belongs to the lot.
 */
export async function uploadAttachment(
  target: { lot?: string; project?: string },
  file: { name: string; type: string | null; note: string | null; body: ReadableStream<Uint8Array> | null; declaredBytes: number | null },
  ctx: MutationContext,
): Promise<{ attachment: AttachmentDto }> {
  await connectToDatabase();
  if (target.lot ? !can(ctx.grants, 'lot:view') : !can(ctx.grants, 'project:view')) {
    throw new HttpError(403, 'Your role does not allow this action.');
  }
  if (!file.body) throw new HttpError(400, 'Choose a file to upload.');
  const name = file.name.trim();
  if (!name) throw new HttpError(400, 'The file has no name.');
  const { base } = await requireAttachmentStorage();
  const owner = await resolveOwner(target);

  const when = new Date();
  const folder = folderPath({ projectName: owner.folderProjectName, lotReference: owner.lot?.lotReference ?? null });
  const dirAbs = resolveInside(base, folder.join('/'));
  if (!dirAbs) throw new HttpError(400, 'That name cannot be used as a folder.');
  const saved = await freeName(dirAbs, datedName(name, when));
  const storagePath = [...folder, saved].join('/');
  const fileAbs = resolveInside(base, storagePath);
  if (!fileAbs) throw new HttpError(400, 'That file name cannot be used.');

  const bytes = await saveStream(file.body, fileAbs);
  if (bytes === 0) {
    await removeFile(fileAbs);
    throw new HttpError(400, 'That file is empty.');
  }

  const session = await Attachment.startSession();
  try {
    let created: AttachmentDto | null = null;
    await session.withTransaction(async () => {
      const [doc] = await Attachment.create(
        [
          {
            lot: owner.lot?._id ?? null,
            lotReference: owner.lot?.lotReference ?? null,
            format: owner.lot?.format ?? null,
            project: owner.lot ? null : (owner.project?._id ?? null),
            projectCode: owner.project?.code ?? null,
            projectName: owner.project?.name ?? null,
            fileName: name.slice(0, 255),
            savedName: saved,
            contentType: guessContentType(name, file.type),
            sizeBytes: bytes,
            storagePath,
            note: file.note?.trim() ? file.note.trim().slice(0, 500) : null,
            uploadedBy: new Types.ObjectId(ctx.userId),
            uploadedByName: ctx.userName,
            uploadedAt: when,
          },
        ],
        { session },
      );
      if (!doc) throw new HttpError(500, 'Could not save the attachment.');
      await ActivityLog.create(
        [
          {
            lot: owner.lot?._id ?? null,
            lotCode: owner.lot?.lotReference ?? null,
            format: owner.lot?.format ?? null,
            project: owner.lot ? null : (owner.project?._id ?? null),
            projectCode: owner.lot ? null : (owner.project?.code ?? null),
            kind: 'attachment_added',
            title: `Attachment added · ${name.slice(0, 120)}`,
            detail: storagePath,
            actor: new Types.ObjectId(ctx.userId),
            actorName: ctx.userName,
            at: when,
            changes: [],
          },
        ],
        { session },
      );
      created = shape(doc.toObject() as Row, ctx);
    });
    if (!created) throw new HttpError(500, 'Could not save the attachment.');
    return { attachment: created };
  } catch (error) {
    await removeFile(fileAbs); // the record failed: do not leave an orphan file
    throw error;
  } finally {
    await session.endSession();
  }
}

/** The record and absolute file of an attachment the user may open. */
export async function openAttachmentRecord(id: string, ctx: MutationContext): Promise<{ doc: Row; fileAbs: string }> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, 'Attachment not found.');
  const doc = (await Attachment.findById(id).lean()) as Row | null;
  if (!doc) throw new HttpError(404, 'Attachment not found.');
  if (doc.lot ? !can(ctx.grants, 'lot:view') || !can(ctx.grants, `format:${doc.format}` as never) : !can(ctx.grants, 'project:view')) {
    throw new HttpError(403, 'Your role does not allow this action.');
  }
  const { base } = await requireAttachmentStorage();
  const fileAbs = resolveInside(base, doc.storagePath);
  if (!fileAbs) throw new HttpError(404, 'Attachment not found.');
  return { doc, fileAbs };
}

export async function deleteAttachment(id: string, ctx: MutationContext): Promise<{ ok: true }> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, 'Attachment not found.');
  const doc = (await Attachment.findById(id).lean()) as Row | null;
  if (!doc) throw new HttpError(404, 'Attachment not found.');
  if (!can(ctx.grants, doc.lot ? 'lot:edit' : 'project:edit')) {
    throw new HttpError(403, `You need the ${doc.lot ? 'lot:edit' : 'project:edit'} permission to delete attachments.`);
  }
  const { base } = await requireAttachmentStorage();
  const fileAbs = resolveInside(base, doc.storagePath);

  const session = await Attachment.startSession();
  try {
    await session.withTransaction(async () => {
      await Attachment.deleteOne({ _id: doc._id }, { session });
      await ActivityLog.create(
        [
          {
            lot: doc.lot ?? null,
            lotCode: doc.lotReference ?? null,
            format: doc.format ?? null,
            project: doc.lot ? null : (doc.project ?? null),
            projectCode: doc.lot ? null : (doc.projectCode ?? null),
            kind: 'attachment_removed',
            title: `Attachment removed · ${doc.fileName.slice(0, 120)}`,
            detail: doc.storagePath,
            actor: new Types.ObjectId(ctx.userId),
            actorName: ctx.userName,
            at: new Date(),
            changes: [],
          },
        ],
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  // The record is gone; now the file (a leftover file is harmless, a record without a file is not).
  if (fileAbs) await removeFile(fileAbs);
  return { ok: true };
}
