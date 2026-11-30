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

export const prasadiPreviewResponseSchema = z.object({
  folder: z.string(),
  sqlFile: z.string(),
  itemCount: z.number(),
  categoryCount: z.number(),
  photoRows: z.number(),
  photosFound: z.number(),
  lotCount: z.number(),
  perLot: z.number(),
  /** Lots from an earlier run of this same folder (a re-run only adds what is missing). */
  existingLots: z.number(),
  attention: z.array(attentionSchema),
  sample: z.array(
    z.object({
      title: z.string(),
      category: z.string(),
      guru: z.string(),
      room: z.string(),
      photoCount: z.number(),
    }),
  ),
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
