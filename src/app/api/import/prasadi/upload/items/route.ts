import { handleMutation } from '@/lib/api';
import { itemsUploadPart } from '@/server/import/prasadi-upload';
import { uploadItemsResponseSchema, uploadPartBodySchema } from '@/types/import';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST /api/import/prasadi/upload/items — the items of one part that have photos, so the page can upload what is missing. `lot:create`. */
export async function POST(req: Request) {
  return handleMutation(req, uploadPartBodySchema, uploadItemsResponseSchema, {
    permission: 'lot:create',
    run: (body, ctx) => itemsUploadPart(body, ctx),
  });
}
