import { NextResponse } from 'next/server';
import { authorize, handleQuery, HttpError, parseQueryParams } from '@/lib/api';
import { attachmentListQuerySchema, attachmentListResponseSchema, attachmentUploadResponseSchema } from '@/types/attachment';
import { listAttachments, uploadAttachment } from '@/server/attachments/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/attachments?lot=|project=&q=&type=&page= — attachments of one lot / project, or all the user may see. */
export async function GET(req: Request) {
  return handleQuery(
    attachmentListResponseSchema,
    (ctx) => listAttachments(parseQueryParams(attachmentListQuerySchema, req), ctx!),
    { session: true },
  );
}

/**
 * POST /api/attachments?lot=<id>|project=<id>[&note=…] — the request body IS the file (not multipart), streamed straight to
 * disk so a large video never sits in memory. The file's name goes in the `x-file-name` header (URL-encoded).
 */
export async function POST(req: Request) {
  try {
    const ctx = await authorize();
    const url = new URL(req.url);
    const lot = url.searchParams.get('lot') ?? undefined;
    const project = url.searchParams.get('project') ?? undefined;
    if (Boolean(lot) === Boolean(project)) throw new HttpError(400, 'Give either a lot or a project.');
    let name = '';
    try {
      name = decodeURIComponent(req.headers.get('x-file-name') ?? '');
    } catch {
      throw new HttpError(400, 'The file name is not valid.');
    }
    const declared = Number(req.headers.get('content-length'));
    const data = await uploadAttachment(
      { lot, project },
      {
        name,
        type: req.headers.get('x-file-type'),
        note: url.searchParams.get('note'),
        body: req.body,
        declaredBytes: Number.isFinite(declared) ? declared : null,
      },
      ctx,
    );
    const parsed = attachmentUploadResponseSchema.safeParse(data);
    if (!parsed.success) return NextResponse.json({ error: 'The server produced a malformed response.' }, { status: 500 });
    return NextResponse.json(parsed.data, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[api] attachment upload failed:', error);
    return NextResponse.json({ error: 'The upload failed. Check that the storage folder is available and try again.' }, { status: 500 });
  }
}
