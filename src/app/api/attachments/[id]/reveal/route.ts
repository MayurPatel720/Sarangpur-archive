import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { NextResponse } from 'next/server';
import { authorize, HttpError } from '@/lib/api';
import { isLocalRequest } from '@/server/admin/native-folder';
import { openAttachmentRecord } from '@/server/attachments/service';
import { describeServer } from '@/server/storage-config';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST /api/attachments/<id>/reveal — opens the folder holding this file on THIS machine and selects the file (Windows
 * Explorer; Finder / the file manager elsewhere). Only for someone using the app on the server's own PC (localhost): the
 * window opens on the server's screen, so it is refused for any other computer and on a cloud host.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await authorize();
    if (describeServer().hosted || !isLocalRequest(req)) {
      throw new HttpError(403, 'The folder can only be opened when you are using the app on the same computer that stores the files.');
    }
    const { id } = await params;
    const { fileAbs } = await openAttachmentRecord(id, ctx);
    // The path comes from our own record (checked to sit inside the storage folder) and is passed as an argument, never to a shell.
    const [cmd, args]: [string, string[]] =
      process.platform === 'win32'
        ? ['explorer.exe', [`/select,"${fileAbs}"`]]
        : process.platform === 'darwin'
          ? ['open', ['-R', fileAbs]]
          : ['xdg-open', [dirname(fileAbs)]];
    // Explorer reads its own command line and needs `/select,"C:\path with spaces\file"` exactly: Node would otherwise wrap the
    // whole argument in quotes (when the path has a space) and Explorer then ignores it and opens Documents. The path cannot contain
    // a double quote (file names are made safe on upload), so quoting it here is safe.
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: process.platform === 'win32' });
    child.on('error', () => undefined);
    child.unref();
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[api] reveal attachment failed:', error);
    return NextResponse.json({ error: 'Could not open the folder.' }, { status: 500 });
  }
}
