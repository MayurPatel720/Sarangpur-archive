import { handleMutation } from '@/lib/api';
import { startPrasadiImport } from '@/server/import/prasadi-job';
import { prasadiImportBodySchema, prasadiStartResponseSchema } from '@/types/import';

export const dynamic = 'force-dynamic';

/** POST /api/import/prasadi/start { folder, perLot } — starts the import in the background; poll /status with the jobId. */
export async function POST(req: Request) {
  return handleMutation(req, prasadiImportBodySchema, prasadiStartResponseSchema, {
    permission: 'lot:create',
    status: 202,
    run: (body, ctx) => startPrasadiImport(body, ctx),
  });
}
