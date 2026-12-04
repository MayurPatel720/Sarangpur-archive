import { handleMutation } from '@/lib/api';
import { prepareUploadPart } from '@/server/import/prasadi-upload';
import { uploadPartBodySchema, uploadPrepareResponseSchema } from '@/types/import';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST /api/import/prasadi/upload/prepare — finds or creates the lot of one part. `lot:create` (and `lot:edit`). */
export async function POST(req: Request) {
  return handleMutation(req, uploadPartBodySchema, uploadPrepareResponseSchema, {
    permission: 'lot:create',
    run: (body, ctx) => prepareUploadPart(body, ctx),
  });
}
