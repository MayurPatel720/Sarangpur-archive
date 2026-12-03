import { spawn } from 'node:child_process';
import { describeServer } from '@/server/storage-config';
import type { FolderPickBody, FolderPickResponse } from '@/types/admin';

/**
 * The standard Windows "Browse for Folder" window, opened on THIS machine by the app's server. It is meant for using the app on
 * your own PC (http://localhost:3000): the window opens on your screen and the chosen path is returned. It is never offered
 * when the request comes from another computer (the window would open on the server, not in front of you), on a cloud host, or
 * off Windows; the caller then falls back to the in-app folder list.
 */

const WAIT_MS = 10 * 60 * 1000;

/** True when the browser is on the same machine as the server (localhost). */
export function isLocalRequest(req: Request): boolean {
  const host = (req.headers.get('host') ?? '').toLowerCase().replace(/:\d+$/, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
}

// The title and start folder travel in environment variables, never inside the script text.
const SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-32000, -32000)
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Show()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = $env:PICK_TITLE
$dialog.ShowNewFolderButton = $true
if ($env:PICK_START -and (Test-Path -LiteralPath $env:PICK_START -PathType Container)) { $dialog.SelectedPath = $env:PICK_START }
$result = $dialog.ShowDialog($owner)
$owner.Close()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  [Console]::Out.WriteLine($dialog.SelectedPath)
}
`;

export async function pickFolderNative(body: FolderPickBody, req: Request, waitMs: number = WAIT_MS): Promise<FolderPickResponse> {
  const server = describeServer();
  if (server.hosted) return { status: 'unavailable', path: '', reason: 'hosted' };
  if (process.platform !== 'win32') return { status: 'unavailable', path: '', reason: 'not-windows' };
  if (!isLocalRequest(req)) return { status: 'unavailable', path: '', reason: 'remote' };

  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
  return new Promise<FolderPickResponse>((resolveResult) => {
    let out = '';
    let settled = false;
    const finish = (r: FolderPickResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveResult(r);
    };
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      env: { ...process.env, PICK_TITLE: body.title ?? 'Choose a folder', PICK_START: body.start ?? '' },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      child.kill();
      finish({ status: 'cancelled', path: '', reason: '' });
    }, waitMs);
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    child.on('error', () => finish({ status: 'unavailable', path: '', reason: 'not-windows' }));
    child.on('close', () => {
      const path = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? '';
      finish(path ? { status: 'picked', path, reason: '' } : { status: 'cancelled', path: '', reason: '' });
    });
  });
}
