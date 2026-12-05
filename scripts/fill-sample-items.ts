/**
 * Fills in full sample information on the first few items of one lot, so every column and flow can be tried by hand.
 * The rest of the lot is left blank.
 *
 *   npx tsx scripts/fill-sample-items.ts LOT-2026-1191 8
 */

// Must come first: it populates process.env before anything below reads it.
import { requireEnv } from './load-env';

import mongoose from 'mongoose';

import { ArchiveLot } from '../src/models/ArchiveLot';
import { LotItem } from '../src/models/LotItem';

const PLACES = ['Sarangpur Mandir', 'Mumbai', 'Ahmedabad', 'Vadodara', 'Rajkot', 'Surat', 'Pune', 'Delhi'];
const EVENTS = ['Diksha day', 'Festival', 'Home visit', 'Satsang', 'Anniversary', 'Pravachan', 'Padhramani', 'Sabha'];
const SOURCES = ['Mumbai', 'Ahmedabad', 'Sarangpur', 'Vadodara'];
const SENDERS = ['Kishor Patel', 'Amit Shah', 'Hiren Desai', 'Nilesh Mehta'];

async function main() {
  const ref = process.argv[2];
  const count = Number(process.argv[3] ?? 8);
  if (!ref) throw new Error('Usage: tsx scripts/fill-sample-items.ts <LOT-REFERENCE> [count]');
  await mongoose.connect(requireEnv('MONGODB_URI'));
  try {
    const lot = await ArchiveLot.findOne({ lotReference: ref }).select('_id lotReference').lean();
    if (!lot) throw new Error(`No lot ${ref}`);
    const items = await LotItem.find({ lot: lot._id }).sort({ lineIndex: 1, sortOrder: 1, groupNo: 1, itemNo: 1 }).limit(count).select('_id code').lean();
    console.log(`${ref}: filling ${items.length} item(s)`);
    let i = 0;
    for (const it of items) {
      const day = new Date(Date.UTC(2019 + (i % 6), i % 12, 1 + i * 2));
      const yes = i % 3 !== 2; // two of every three get Digital = Yes
      const set: Record<string, unknown> = {
        senderCode: `SND-${100 + i}`,
        dateFrom: day,
        dateTo: i % 2 ? new Date(day.getTime() + 3 * 86400000) : day,
        place: PLACES[i % PLACES.length],
        event: EVENTS[i % EVENTS.length],
        nameOnTape: `Tape ${i + 1} — ${EVENTS[i % EVENTS.length]}`,
        nameOnCase: `Case ${i + 1}`,
        physicalSource: SOURCES[i % SOURCES.length],
        itemCondition: i % 2 ? 'Good' : 'Fragile',
        remarks: `Sample details remark ${i + 1}`,
        digitalSource: SOURCES[(i + 1) % SOURCES.length],
        phyStorageLoc: `Cabinet ${1 + (i % 3)}, Shelf ${1 + (i % 4)}`,
        storageRemark: `Stored safely, box ${i + 1}`,
        'decision.digital': yes,
        'decision.redigital': i % 4 === 0 ? true : i % 4 === 1 ? false : null,
        'decision.discard': yes ? null : true,
        'decision.remark': yes ? 'Clear recording, keep' : 'Damaged, discard',
        logged: i % 2 === 0,
        loggedAt: i % 2 === 0 ? new Date() : null,
        loggerName: i % 2 === 0 ? SENDERS[i % SENDERS.length] : null,
        fileName: `D:\\Archive\\${ref}\\${it.code}.mp4`,
      };
      await LotItem.updateOne({ _id: it._id }, { $set: set });
      console.log(`  ${it.code}`);
      i++;
    }
    console.log('done.');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
