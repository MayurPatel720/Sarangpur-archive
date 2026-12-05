import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

/**
 * A file attached to a lot or to a project (an Excel kept as a backup, a Word note, a photo, a video, an audio clip — any file).
 *
 * The bytes live in the own-server folder (Settings → Storage → "Own server"), under
 * `Attachments/<Project>/<Lot>/<date>_<name>`; MongoDB keeps only this record. `storagePath` is that path relative to the
 * storage folder, so the folder can be moved and the record still resolves. Never stored in Cloudinary.
 *
 * Exactly one of `lot` / `project` is the owner. The lot reference, project code and names are copied at upload time (the
 * Attachments page lists thousands of rows without a lookup), and are written once.
 */
const attachmentSchema = new Schema(
  {
    lot: { type: Schema.Types.ObjectId, ref: 'ArchiveLot', default: null, index: true },
    lotReference: { type: String, trim: true, default: null },
    /** The lot's format (photo / video / …) so the Attachments page can scope by the formats a user may see. */
    format: { type: String, trim: true, default: null, index: true },
    project: { type: Schema.Types.ObjectId, ref: 'Project', default: null, index: true },
    projectCode: { type: String, trim: true, default: null },
    projectName: { type: String, trim: true, default: null },

    /** The name the file had when it was uploaded. */
    fileName: { type: String, required: true, trim: true },
    /** The name it is saved under on disk (date-prefixed, Windows-safe, unique in its folder). */
    savedName: { type: String, required: true, trim: true },
    contentType: { type: String, required: true, trim: true },
    sizeBytes: { type: Number, required: true, min: 0 },
    /** Path inside the storage folder, forward slashes: `Attachments/DIWALI-2026/LOT-2026-1191/2026-12-05_list.xlsx`. */
    storagePath: { type: String, required: true, trim: true, unique: true },
    note: { type: String, trim: true, default: null },

    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    uploadedByName: { type: String, trim: true, default: null },
    uploadedAt: { type: Date, required: true, index: true },
  },
  { timestamps: true, collection: 'attachments' },
);

attachmentSchema.index({ uploadedAt: -1 }); // the Attachments page, newest first
attachmentSchema.index({ project: 1, uploadedAt: -1 });
attachmentSchema.index({ lot: 1, uploadedAt: -1 });

export type AttachmentDoc = InferSchemaType<typeof attachmentSchema>;

// A running dev server may still hold the older Attachment model (it was lot-only, with `kind` and `storageKey`):
// drop it so the schema above is the one used.
if (models.Attachment && !models.Attachment.schema.path('storagePath')) delete models.Attachment;

export const Attachment: Model<AttachmentDoc> =
  (models.Attachment as Model<AttachmentDoc>) ??
  model<AttachmentDoc>('Attachment', attachmentSchema);
