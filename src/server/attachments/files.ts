import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat, access } from 'node:fs/promises';
import { dirname, resolve, sep, extname, basename } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { HttpError } from '@/lib/api';
import { getStorageConfig } from '@/server/storage-config';
import { describeServer } from '@/server/storage-config';

/**
 * Attachment files on the own server's disk. Layout inside the storage folder (Settings → Storage):
 *
 *   Attachments/<Project name>/<LOT-2026-1191>/2026-12-05_Intake list.xlsx
 *   Attachments/<Project name>/_Project files/2026-12-05_Contract.pdf
 *   Attachments/No project/<LOT-2026-1191>/…
 *
 * Attachments are never kept in Cloudinary: when this copy of the app has no own-server folder, they are switched off with a
 * clear message instead.
 */

export const ATTACHMENTS_DIR = 'Attachments';
export const PROJECT_FILES_DIR = '_Project files';
export const NO_PROJECT_DIR = 'No project';

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** One folder or file name that is valid on Windows and Linux: no \ / : * ? " < > | or control characters, no trailing dot/space. */
export function safeSegment(input: string, fallback = 'file', max = 80): string {
  let s = input
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  if (s.length > max) s = s.slice(0, max).replace(/[. ]+$/, '');
  if (!s || RESERVED.test(s.split('.')[0] ?? '')) s = s ? `_${s}` : fallback;
  return s;
}

/** `Intake list.xlsx` -> `2026-12-05_Intake list.xlsx`, keeping the extension and cutting a very long name. */
export function datedName(original: string, when: Date): string {
  const rawExt = safeSegment(extname(original).slice(1), '', 12);
  const ext = rawExt && rawExt !== 'file' ? `.${rawExt}` : '';
  const stem = safeSegment(basename(original, extname(original)), 'file', 100);
  const day = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
  return `${day}_${stem}${ext}`;
}

export interface AttachmentStorage {
  available: boolean;
  /** Why attachments are off (shown to the user). */
  reason: string | null;
  /** Absolute path of the Attachments folder, when available. */
  root: string | null;
  base: string | null;
}

/** Whether this copy of the app can save attachments, and where. */
export async function attachmentStorage(): Promise<AttachmentStorage> {
  const cfg = await getStorageConfig();
  if (describeServer().hosted) {
    return { available: false, reason: 'Attachments are saved on your own server. This online copy has no folder, so open the app on your own server to add or open attachments.', root: null, base: null };
  }
  if (cfg.driver !== 'disk' || !cfg.root) {
    return { available: false, reason: 'Attachments need the own-server folder. Choose it in Admin → Settings → Storage → Own server.', root: null, base: null };
  }
  const base = resolve(cfg.root);
  return { available: true, reason: null, root: resolve(base, ATTACHMENTS_DIR), base };
}

export async function requireAttachmentStorage(): Promise<{ root: string; base: string }> {
  const s = await attachmentStorage();
  if (!s.available || !s.root || !s.base) throw new HttpError(503, s.reason ?? 'Attachments are not available.');
  return { root: s.root, base: s.base };
}

/** The storage path (relative to the storage folder, forward slashes) of a folder. */
export function folderPath(opts: { projectName: string | null; lotReference: string | null }): string[] {
  const project = opts.projectName ? safeSegment(opts.projectName, 'Project') : null;
  if (opts.lotReference) return [ATTACHMENTS_DIR, project ?? NO_PROJECT_DIR, safeSegment(opts.lotReference, 'Lot')];
  return [ATTACHMENTS_DIR, project ?? NO_PROJECT_DIR, PROJECT_FILES_DIR];
}

/** Absolute path of a stored file, only if it is inside the storage folder (a crafted record can never reach another file). */
export function resolveInside(base: string, storagePath: string): string | null {
  if (!storagePath || storagePath.includes('\\') || storagePath.includes('\0') || /^[a-zA-Z]:/.test(storagePath)) return null;
  const parts = storagePath.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  const full = resolve(base, ...parts);
  return full.startsWith(base + sep) ? full : null;
}

async function exists(p: string) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** A name that is free in `dirAbs`: `a.xlsx`, then `a (2).xlsx`, `a (3).xlsx` … */
export async function freeName(dirAbs: string, name: string): Promise<string> {
  if (!(await exists(resolve(dirAbs, name)))) return name;
  const ext = extname(name);
  const stem = basename(name, ext);
  for (let n = 2; n < 1000; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!(await exists(resolve(dirAbs, candidate)))) return candidate;
  }
  throw new HttpError(409, 'Too many files with that name in this folder.');
}

/** Streams an upload body straight to a new file (never held in memory). Returns the size. Removes the partial file on failure. */
export async function saveStream(body: ReadableStream<Uint8Array>, fileAbs: string): Promise<number> {
  await mkdir(dirname(fileAbs), { recursive: true });
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as never), counter, createWriteStream(fileAbs, { flags: 'wx' }));
  } catch (error) {
    await rm(fileAbs, { force: true });
    throw error;
  }
  return bytes;
}

export async function removeFile(fileAbs: string): Promise<void> {
  await rm(fileAbs, { force: true });
}

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', json: 'application/json',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip',
};

/** The type to store: what the browser said, or a guess from the extension. */
export function guessContentType(name: string, given: string | null): string {
  const ext = extname(name).slice(1).toLowerCase();
  const g = (given ?? '').trim().toLowerCase();
  if (g && g !== 'application/octet-stream') return g.slice(0, 120);
  return TYPES[ext] ?? 'application/octet-stream';
}

/** Types the browser may show inline; everything else downloads. (SVG and HTML are never shown inline: they can run scripts.) */
export const INLINE_OK = /^(image\/(jpeg|png|gif|webp|avif)|video\/|audio\/|application\/pdf|text\/plain)/;

export interface FileRange {
  start: number;
  end: number;
}

/** Opens the file (or one byte range) as a web stream; returns the size too. */
export async function openFile(fileAbs: string, range: FileRange | null): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null> {
  let size: number;
  try {
    size = (await stat(fileAbs)).size;
  } catch {
    return null;
  }
  const node = createReadStream(fileAbs, range ? { start: range.start, end: range.end } : undefined);
  return { stream: Readable.toWeb(node) as unknown as ReadableStream<Uint8Array>, size };
}

/** Parses `Range: bytes=a-b` for a file of `size` bytes; null when absent, 'bad' when unsatisfiable. */
export function parseRange(header: string | null, size: number): FileRange | null | 'bad' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (!n) return 'bad';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return 'bad';
  return { start, end };
}
