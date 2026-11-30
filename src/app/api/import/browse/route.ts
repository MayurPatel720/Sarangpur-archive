import { handleQuery } from '@/lib/api';
import { browseFolders } from '@/server/admin/storage-browse';
import { folderBrowseResponseSchema } from '@/types/admin';

export const dynamic = 'force-dynamic';

/** GET /api/import/browse?path= — folders (names only) of this server, for choosing an import folder. `lot:create`. */
export async function GET(req: Request) {
  const path = new URL(req.url).searchParams.get('path') ?? '';
  return handleQuery(folderBrowseResponseSchema, () => browseFolders(path, { withSuggestions: false }), { permission: 'lot:create' });
}
