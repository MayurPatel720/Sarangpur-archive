import { handleMutation } from '@/lib/api';
import { pickFolderNative } from '@/server/admin/native-folder';
import { folderPickBodySchema, folderPickResponseSchema } from '@/types/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 600;

/** POST /api/import/pick { title?, start? } — opens the Windows folder window on this PC (localhost only). `lot:create`. */
export async function POST(req: Request) {
  return handleMutation(req, folderPickBodySchema, folderPickResponseSchema, {
    permission: 'lot:create',
    run: (body) => pickFolderNative(body, req),
  });
}
