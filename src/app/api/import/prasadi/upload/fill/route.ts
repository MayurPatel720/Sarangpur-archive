import { handleMutation } from '@/lib/api';
import { fillUploadPart } from '@/server/import/prasadi-upload';
import { uploadFillBodySchema, uploadFillResponseSchema } from '@/types/import';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST /api/import/prasadi/upload/fill — fills the details of a batch of items of one part. `lot:create` (and `lot:edit`). */
export async function POST(req: Request) {
  return handleMutation(req, uploadFillBodySchema, uploadFillResponseSchema, {
    permission: 'lot:create',
    run: (body, ctx) => fillUploadPart(body, ctx),
  });
}
