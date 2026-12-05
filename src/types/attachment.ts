import { z } from 'zod';

/** The kinds the Attachments page can filter by (decided from the file's type). */
export const ATTACHMENT_TYPE_FILTERS = ['image', 'video', 'audio', 'document', 'sheet', 'other'] as const;
export type AttachmentTypeFilter = (typeof ATTACHMENT_TYPE_FILTERS)[number];

export const ATTACHMENT_TYPE_LABELS: Record<AttachmentTypeFilter, string> = {
  image: 'Images',
  video: 'Videos',
  audio: 'Audio',
  document: 'Documents (Word, PDF, text)',
  sheet: 'Spreadsheets',
  other: 'Other files',
};

export const attachmentSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  /** The folder-relative path, for display: Attachments/<Project>/<Lot>/<file>. */
  storagePath: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  note: z.string().nullable(),
  lotId: z.string().nullable(),
  lotReference: z.string().nullable(),
  projectId: z.string().nullable(),
  projectCode: z.string().nullable(),
  projectName: z.string().nullable(),
  uploadedByName: z.string().nullable(),
  uploadedAt: z.string(),
  /** Whether the signed-in user may delete this one. */
  canDelete: z.boolean(),
});
export type AttachmentDto = z.output<typeof attachmentSchema>;

export const attachmentListQuerySchema = z.object({
  lot: z.string().optional(),
  project: z.string().optional(),
  q: z.string().trim().max(120).optional(),
  type: z.enum(ATTACHMENT_TYPE_FILTERS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AttachmentListQuery = z.output<typeof attachmentListQuerySchema>;

export const attachmentListResponseSchema = z.object({
  items: z.array(attachmentSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  totalBytes: z.number(),
  storage: z.object({ available: z.boolean(), reason: z.string().nullable() }),
  /** Whether the user may upload to the lot / project asked for (always true on the all-files page: they upload from a lot). */
  canUpload: z.boolean(),
});
export type AttachmentListResponse = z.output<typeof attachmentListResponseSchema>;

export const attachmentDeleteResponseSchema = z.object({ ok: z.literal(true) });
export const attachmentUploadResponseSchema = z.object({ attachment: attachmentSchema });
