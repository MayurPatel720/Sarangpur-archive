import { handleMutation } from '@/lib/api';
import { previewPrasadi } from '@/server/import/prasadi-job';
import { prasadiImportBodySchema, prasadiPreviewResponseSchema } from '@/types/import';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST /api/import/prasadi/preview { folder, perLot } — reads the folder and reports what an import would do. Writes nothing. */
export async function POST(req: Request) {
  return handleMutation(req, prasadiImportBodySchema, prasadiPreviewResponseSchema, {
    permission: 'lot:create',
    run: (body) => previewPrasadi(body),
  });
}
