import { handleMutation } from '@/lib/api';
import { analyzeUpload } from '@/server/import/prasadi-upload';
import { prasadiPreviewResponseSchema, uploadSourceSchema } from '@/types/import';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST /api/import/prasadi/upload/analyze — what importing a folder chosen in the browser would do. Writes nothing. `lot:create`. */
export async function POST(req: Request) {
  return handleMutation(req, uploadSourceSchema, prasadiPreviewResponseSchema, {
    permission: 'lot:create',
    run: (body) => analyzeUpload(body),
  });
}
