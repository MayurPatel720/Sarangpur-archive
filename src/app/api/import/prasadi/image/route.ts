import { authorize, HttpError } from '@/lib/api';
import { readPreviewImage } from '@/server/import/prasadi-job';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/import/prasadi/image?folder=&file=&size=thumb|large — a photo from the server data folder, for the import preview
 * (only photos inside that folder's images/ folder; `lot:create`). Previews of a folder chosen in the browser do not use this:
 * the page shows the files straight from the user's own computer.
 */
export async function GET(req: Request) {
  try {
    const ctx = await authorize('lot:create');
    void ctx;
  } catch (error) {
    if (error instanceof HttpError) return new Response(error.message, { status: error.status });
    throw error;
  }
  const q = new URL(req.url).searchParams;
  const found = await readPreviewImage(q.get('folder') ?? '', q.get('file') ?? '', q.get('size') === 'large' ? 'large' : 'thumb');
  if (!found) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      'Content-Type': found.contentType,
      'Content-Length': String(found.bytes.length),
      'Cache-Control': 'private, max-age=600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
