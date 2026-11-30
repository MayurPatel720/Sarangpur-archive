import { handleQuery } from '@/lib/api';
import { getPrasadiJob } from '@/server/import/prasadi-job';
import { prasadiStatusResponseSchema } from '@/types/import';

export const dynamic = 'force-dynamic';

/** GET /api/import/prasadi/status?jobId= — progress of an import started by the same user. */
export async function GET(req: Request) {
  const jobId = new URL(req.url).searchParams.get('jobId') ?? '';
  return handleQuery(prasadiStatusResponseSchema, async (ctx) => getPrasadiJob(jobId, ctx!.userId), { permission: 'lot:create' });
}
