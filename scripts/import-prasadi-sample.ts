/**
 * Command-line twin of the Import screen (Register → Import). Both run the same code (src/server/import/prasadi-job.ts):
 * the screen is easier, this is for scripts, remote sessions and checks.
 *
 *   npm run db:import-prasadi-sample -- "<folder>"                       dry run: what would happen, nothing written
 *   npm run db:import-prasadi-sample -- "<folder>" --apply               import (default 500 items per lot)
 *   npm run db:import-prasadi-sample -- "<folder>" --apply --per-lot 200 items per lot (0 = one lot)
 *
 * <folder> holds the PrasadiApp .sql export and its images/ folder. Running --apply again on the same folder (with the same
 * --per-lot) adds only what is missing, such as photos that failed. Photos are saved where Admin → Settings → Photo Storage says.
 */
import './load-env';

import type { MutationContext } from '../src/lib/api';
import { connectToDatabase } from '../src/lib/mongo';
import { User } from '../src/models/User';
import { ALL_PERMISSIONS } from '../src/server/permissions';
import { getPrasadiJob, previewPrasadi, startPrasadiImport } from '../src/server/import/prasadi-job';

/**
 * Cloudinary signs uploads with the machine clock and refuses requests over an hour off. If this PC's clock is wrong, sign with the
 * real time (read from the internet) instead. Only the SDK timestamp is changed. Not needed when photos go to a server folder.
 */
async function alignClockWithInternet() {
  try {
    const header = (await fetch('https://api.cloudinary.com/v1_1/ping')).headers.get('date');
    const offset = header ? new Date(header).getTime() - Date.now() : 0;
    if (Math.abs(offset) < 5 * 60_000) return;
    const { v2 } = await import('cloudinary');
    (v2.utils as unknown as { timestamp: () => number }).timestamp = () => Math.floor((Date.now() + offset) / 1000);
    console.log(`note: this PC clock is ${Math.round(offset / 60000)} minutes off; signing uploads with internet time`);
  } catch {
    /* offline: keep the PC clock */
  }
}

async function main() {
  const folder = process.argv[2];
  const apply = process.argv.includes('--apply');
  const at = process.argv.indexOf('--per-lot');
  const perLot = at > 0 ? Number(process.argv[at + 1]) : 500;
  if (!folder || folder.startsWith('--') || !Number.isInteger(perLot) || perLot < 0) {
    console.error('Usage: npm run db:import-prasadi-sample -- "<folder>" [--apply] [--per-lot N]');
    process.exit(1);
  }
  await connectToDatabase();

  const p = await previewPrasadi({ folder, perLot });
  console.log(`folder: ${p.folder}\nread ${p.itemCount} items (${p.categoryCount} categories), ${p.photosFound} of ${p.photoRows} photos found`);
  console.log(`would create ${p.lotCount} lot(s) of up to ${perLot || 'all'} items${p.existingLots ? ` (${p.existingLots} already made by an earlier run)` : ''}\n`);
  for (const r of p.rows.slice(0, 12)) console.log(`  ${r.title} | ${r.category || '-'} | ${r.guru || '-'} | ${r.room || '-'} | ${r.photos.length} photo(s)`);
  if (p.rows.length > 12) console.log(`  … and ${p.rows.length - 12} more items`);
  console.log(`\nNeeds attention (${p.attention.length}):`);
  for (const a of p.attention) console.log(`  - ${a.kind}: "${a.value}" on ${a.count} item(s), e.g. ${a.example}`);
  if (p.attention.length === 0) console.log('  none');
  if (!apply) {
    console.log('\nDry run only: nothing was written. Add --apply to import.');
    process.exit(0);
  }

  if (!process.env.STORAGE_DRIVER || process.env.STORAGE_DRIVER !== 'disk') await alignClockWithInternet();
  const user = (await User.findOne({ username: 'admin' }).select('name').lean()) ?? (await User.findOne({}).select('name').lean());
  if (!user) throw new Error('No users found. Run `npm run seed` first.');
  const ctx: MutationContext = { userId: String(user._id), userName: user.name as string, roleKey: 'admin', grants: [...ALL_PERMISSIONS] };

  const { jobId } = await startPrasadiImport({ folder, perLot }, ctx);
  let last = '';
  for (;;) {
    const s = getPrasadiJob(jobId, ctx.userId);
    const line = `${s.phase}: lots ${s.lotsDone}/${s.lotsTotal}, items ${s.itemsDone}/${s.itemsTotal}, photos ${s.photosDone}/${s.photosTotal}${s.photosFailed ? ` (${s.photosFailed} failed)` : ''}`;
    if (line !== last) console.log(line);
    last = line;
    if (s.finished) {
      console.log(`\n${s.message}`);
      for (const n of s.notes) console.log(`  - ${n}`);
      for (const l of s.lots) console.log(`  ${l.lotReference}: /register/${l.id}`);
      process.exit(s.phase === 'failed' ? 1 : 0);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
