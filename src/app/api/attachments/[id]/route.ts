import { NextResponse } from 'next/server';
import { authorize, handleQuery, HttpError } from '@/lib/api';
import { attachmentDeleteResponseSchema } from '@/types/attachment';
import { deleteAttachment, openAttachmentRecord } from '@/server/attachments/service';
import { INLINE_OK, openFile, parseRange } from '@/server/attachments/files';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/attachments/<id>[?download=1] — the file itself, for a signed-in user who may see its lot / project. Supports
 * byte ranges so videos and audio can be played and skipped in the browser. Only safe types are shown inline; anything else
 * (and any file with ?download=1) is downloaded.
 */
export async function GET(req: Request, { params }: Ctx) {
  try {
    const ctx = await authorize();
    const { id } = await params;
    const { doc, fileAbs } = await openAttachmentRecord(id, ctx);
    const probe = await openFile(fileAbs, null);
    if (!probe) return new Response('This file is missing from the storage folder.', { status: 404 });
    // Re-open for the real read (a range, or the whole file); `probe` is only used for the size.
    void probe.stream.cancel();
    const size = probe.size;
    const range = parseRange(req.headers.get('range'), size);
    if (range === 'bad') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const opened = await openFile(fileAbs, range);
    if (!opened) return new Response('This file is missing from the storage folder.', { status: 404 });

    const download = new URL(req.url).searchParams.get('download') === '1' || !INLINE_OK.test(doc.contentType);
    const asciiName = doc.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    const headers: Record<string, string> = {
      'Content-Type': doc.contentType,
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    };
    if (range) {
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
      headers['Content-Length'] = String(range.end - range.start + 1);
      return new Response(opened.stream, { status: 206, headers });
    }
    headers['Content-Length'] = String(size);
    return new Response(opened.stream, { status: 200, headers });
  } catch (error) {
    if (error instanceof HttpError) return new Response(error.message, { status: error.status });
    throw error;
  }
}

/** DELETE /api/attachments/<id> — removes the record and the file; needs lot:edit (lot files) or project:edit (project files). */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return handleQuery(attachmentDeleteResponseSchema, (ctx) => deleteAttachment(id, ctx!), { session: true });
}
