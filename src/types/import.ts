import { z } from 'zod';

/** PrasadiApp import screen: preview, start, progress. Server folder in, lots + items + photos out. */

export const prasadiImportBodySchema = z.object({
  /** A folder on the server holding the .sql export and an images/ folder. */
  folder: z.string().trim().min(1, 'Choose the folder with the data.').max(500),
  /** Items per lot; 0 = everything in one lot. */
  perLot: z.number().int().min(0).max(5000),
});
export type PrasadiImportBody = z.infer<typeof prasadiImportBodySchema>;

export const attentionSchema = z.object({
  kind: z.enum(['guru', 'category', 'room', 'photo']),
  value: z.string(),
  count: z.number(),
  example: z.string(),
});

/** One item as it would appear in the Prasadi sheet. */
export const previewRowSchema = z.object({
  n: z.number(),
  title: z.string(),
  category: z.string(),
  subcategory: z.string(),
  guru: z.string(),
  usedOn: z.string(),
  area: z.string(),
  details: z.string(),
  history: z.string(),
  room: z.string(),
  cabinet: z.string(),
  shelf: z.string(),
  received: z.string(),
  photos: z.array(z.object({ file: z.string(), kind: z.string() })),
  /** What the data says where the app's lists have no match (those cells stay blank). */
  unmatched: z.object({ guru: z.string().optional(), category: z.string().optional(), room: z.string().optional() }),
});
export type PreviewRow = z.infer<typeof previewRowSchema>;
export const ROWS_CAP = 6000;

export const prasadiPreviewResponseSchema = z.object({
  folder: z.string(),
  sqlFile: z.string(),
  itemCount: z.number(),
  categoryCount: z.number(),
  photoRows: z.number(),
  photosFound: z.number(),
  /** How many items have at least one photo in the data. */
  itemsWithPhotos: z.number(),
  lotCount: z.number(),
  perLot: z.number(),
  /** Lots from an earlier run of this same folder (a re-run only adds what is missing). */
  existingLots: z.number(),
  attention: z.array(attentionSchema),
  /** Every item as the Prasadi sheet would show it (capped at ROWS_CAP for very large data). */
  rows: z.array(previewRowSchema),
  rowsTruncated: z.boolean(),
});
export type PrasadiPreviewResponse = z.infer<typeof prasadiPreviewResponseSchema>;

export const prasadiStartResponseSchema = z.object({ jobId: z.string() });
export type PrasadiStartResponse = z.infer<typeof prasadiStartResponseSchema>;

export const prasadiStatusResponseSchema = z.object({
  jobId: z.string(),
  phase: z.enum(['starting', 'lots', 'photos', 'done', 'failed']),
  message: z.string(),
  lotsTotal: z.number(),
  lotsDone: z.number(),
  itemsTotal: z.number(),
  itemsDone: z.number(),
  photosTotal: z.number(),
  photosDone: z.number(),
  photosFailed: z.number(),
  /** The first few problems (a skipped cell, a photo that failed), for the report. */
  notes: z.array(z.string()),
  lots: z.array(z.object({ id: z.string(), lotReference: z.string(), items: z.number() })),
  finished: z.boolean(),
});
export type PrasadiStatusResponse = z.infer<typeof prasadiStatusResponseSchema>;

/* ---------------------------------------------------------------- browser (upload) import */

/**
 * Importing from a folder chosen in the browser: the page reads the folder on the user's own computer and sends the pieces, so
 * it works on the online site too. The server holds no state between requests: every step carries the (compressed) SQL again.
 */
export const uploadSourceSchema = z.object({
  /** The .sql text: gzip-compressed and base64-encoded when `gz` is true, plain text otherwise. */
  sql: z.string().min(1).max(12_000_000),
  gz: z.boolean(),
  sqlName: z.string().max(200),
  /** The names of the files in the images folder (the photos themselves are uploaded one by one afterwards). */
  imageFiles: z.array(z.string().max(200)).max(50_000),
  perLot: z.number().int().min(0).max(5000),
});
export type UploadSource = z.infer<typeof uploadSourceSchema>;

export const uploadPartBodySchema = uploadSourceSchema.extend({ part: z.number().int().min(0).max(5000) });
export type UploadPartBody = z.infer<typeof uploadPartBodySchema>;

export const uploadFillBodySchema = uploadPartBodySchema.extend({ indexes: z.array(z.number().int().min(0).max(5000)).max(200) });
export type UploadFillBody = z.infer<typeof uploadFillBodySchema>;

export const uploadPrepareResponseSchema = z.object({
  lotId: z.string(),
  lotReference: z.string(),
  itemCount: z.number(),
  /** Positions of the items that still have no details filled in (all of them for a new lot). */
  unfilled: z.array(z.number()),
});
export type UploadPrepareResponse = z.infer<typeof uploadPrepareResponseSchema>;

export const uploadFillResponseSchema = z.object({ filled: z.number(), notes: z.array(z.string()) });
export type UploadFillResponse = z.infer<typeof uploadFillResponseSchema>;

export const uploadItemsResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      oldCode: z.string(),
      title: z.string(),
      imageCount: z.number(),
      photos: z.array(z.object({ file: z.string(), kind: z.string() })),
    }),
  ),
});
export type UploadItemsResponse = z.infer<typeof uploadItemsResponseSchema>;
