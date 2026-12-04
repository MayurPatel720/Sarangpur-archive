import { itemImagesApi } from '@/lib/api-client';
import { buildPhotoForm, preparePhoto } from '@/lib/project-photos';

/**
 * Browser side of importing PrasadiApp data from a folder on the user's own computer: reading the chosen folder (the browser's
 * folder chooser gives the files, never a path), packing the SQL small enough to send, and uploading one photo.
 */

export interface ChosenFolder {
  /** The top folder's name, for display. */
  name: string;
  sqlName: string;
  sqlText: string;
  /** The files of the images folder by name. */
  images: Map<string, File>;
}

const MAX_PLAIN_BYTES = 3_500_000; // the online site accepts about 4.5 MB per request

/** Reads what the folder chooser returned: the .sql export and the files of its images folder. Throws a readable Error. */
export async function readChosenFolder(list: FileList): Promise<ChosenFolder> {
  const files = Array.from(list);
  if (files.length === 0) throw new Error('That folder is empty.');
  const rel = (f: File) => ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).split('/');
  const top = rel(files[0]!)[0] ?? 'Folder';

  const sqls = files.filter((f) => /\.sql$/i.test(f.name));
  const sql = sqls.length === 1 ? sqls[0] : sqls.find((f) => /prasadi/i.test(f.name));
  if (!sql) {
    throw new Error(sqls.length === 0 ? 'No .sql file found in that folder. Choose the folder that holds the PrasadiApp export.' : 'More than one .sql file found. Keep only the PrasadiApp one.');
  }
  const images = new Map<string, File>();
  for (const f of files) {
    const parts = rel(f);
    if (parts.length >= 2 && parts[parts.length - 2]!.toLowerCase() === 'images') images.set(f.name, f);
  }
  return { name: top, sqlName: sql.name, sqlText: await sql.text(), images };
}

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** The SQL as the server wants it: gzip + base64 (a few MB of text becomes a few hundred KB), or plain text when it is already small. */
export async function packSql(text: string): Promise<{ sql: string; gz: boolean }> {
  if (typeof CompressionStream === 'function') {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    return { sql: toBase64(new Uint8Array(await new Response(stream).arrayBuffer())), gz: true };
  }
  if (new Blob([text]).size > MAX_PLAIN_BYTES) throw new Error('This browser cannot compress the data file, and it is too large to send. Use a newer Chrome or Edge.');
  return { sql: text, gz: false };
}

/** Uploads one photo to an item: shrunk in the browser first, then through the normal item-photo upload. */
export async function uploadItemPhoto(lotId: string, itemId: string, file: File, caption: string): Promise<void> {
  const prepared = await preparePhoto(file);
  await itemImagesApi.upload(lotId, itemId, buildPhotoForm(prepared, { caption, format: 'prasadi' }));
}
