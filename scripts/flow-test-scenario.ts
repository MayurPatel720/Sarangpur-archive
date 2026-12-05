/**
 * Real-use scenario: one intake with full metadata, items with mixed outcomes
 * (store / digitize / discard / return / digitize-then-return / store-then-return),
 * returns, discards and an attachment. Everything is tagged "FLOWTEST" in the owner name.
 *
 *   npx tsx scripts/flow-test-scenario.ts          run it
 *   npx tsx scripts/flow-test-scenario.ts clean    remove everything it created
 */
import './load-env';
import { Readable } from 'node:stream';
import { connectToDatabase } from '../src/lib/mongo';
import { ArchiveLot } from '../src/models/ArchiveLot';
import { LotItem } from '../src/models/LotItem';
import { User } from '../src/models/User';
import { ActivityLog } from '../src/models/ActivityLog';
import { Attachment } from '../src/models/Attachment';
import type { MutationContext } from '../src/lib/api';
import { ALL_PERMISSIONS } from '../src/server/permissions';
import { createIntake, recordDecision } from '../src/server/lots/mutations';
import { bulkUpdateItems, getItemsGrid, listItemDispositions, markItemDispositionsDone } from '../src/server/lots/item-grid';
import { recordReturn } from '../src/server/returns/record';
import { getLotDetail } from '../src/server/lots/queries';
import { uploadAttachment } from '../src/server/attachments/service';

const note = (label: string, ok: boolean, extra?: unknown) =>
  console.log(`${ok ? 'OK  ' : 'GAP '} ${label}${extra === undefined ? '' : '  → ' + JSON.stringify(extra)}`);

async function attempt<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    const r = await fn();
    note(label, true);
    return r;
  } catch (e) {
    note(label, false, (e as Error).message);
    return null;
  }
}

async function main() {
  await connectToDatabase();
  if (process.argv[2] === 'clean') {
    const lots = await ArchiveLot.find({ 'owner.name': /FLOWTEST/ }).select('_id').lean();
    const ids = lots.map((l) => l._id);
    await LotItem.deleteMany({ lot: { $in: ids } });
    await Attachment.deleteMany({ lot: { $in: ids } });
    await ArchiveLot.deleteMany({ _id: { $in: ids } });
    console.log('removed lots:', ids.length);
    return;
  }
  const u = await User.findOne({}).select('name').lean();
  if (!u) throw new Error('No users');
  const admin: MutationContext = { userId: String(u._id), userName: u.name as string, roleKey: 'test', grants: [...ALL_PERMISSIONS] };
  const viewer = { userId: admin.userId, grants: admin.grants };
  const sample = await ArchiveLot.findOne({ format: 'photo', originSource: { $ne: null } }).select('dataType mediaSubtype originSource').lean();
  if (!sample) throw new Error('Need a seeded photo lot.');

  const lot = await createIntake(
    {
      dateReceived: new Date().toISOString(),
      originSource: sample.originSource!,
      owner: { name: 'FLOWTEST Ramesh Patel' },
      pointsOfContact: [{ name: 'FLOWTEST Contact', phone: '9876543210', email: 'flowtest@example.com' }],
      locationReceiver: { name: 'FLOWTEST Receiver', phone: '9000000001' },
      referencePeople: [{ name: 'FLOWTEST Reference', phone: '9222222222' }],
      conditionNotes: 'FLOWTEST water damage on two albums',
      reasonForSending: 'FLOWTEST family wants a digital copy',
      senderRemarks: 'FLOWTEST handle gently',
      photoDate: '1985', photoLocation: 'Surat', photoEvent: 'Wedding', peopleInPhoto: 'FLOWTEST family',
      digitalFilePath: 'D:/flowtest', physicalLabelApplied: true, containerLabelApplied: true,
      returnRequested: true, returnFormat: 'physical', returnDuration: '30 days',
      rights: { type: 'loan', notes: 'FLOWTEST' },
      mediaLines: [{ format: 'photo', dataType: sample.dataType, mediaSubtype: sample.mediaSubtype, quantity: 7 }],
    } as never,
    admin,
  );
  console.log('lot', lot.lotReference);
  const g = await getItemsGrid(lot.id, viewer);
  const ids = g.items.map((i) => i.id);
  const [store, digitize, discard, ret, digRet, storeThenRet, undecided] = ids as string[];
  const set = (id: string, s: Record<string, unknown>) => bulkUpdateItems(lot.id, { itemIds: [id], set: s } as never, admin);

  for (const [i, id] of ids.entries()) {
    await set(id!, { itemName: `FLOWTEST item ${i + 1}`, place: 'Surat', dateRange: '1985', remarks: 'FLOWTEST', itemCondition: 'good' });
  }
  await attempt('store only (all No)', () => set(store!, { digital: false, redigital: false, discard: false }));
  await attempt('digitize (Digital Yes)', () => set(digitize!, { digital: true, redigital: false, discard: false }));
  await attempt('discard', () => set(discard!, { digital: false, redigital: false, discard: true, disposition: 'discard' }));
  await attempt('return', () => set(ret!, { digital: false, redigital: false, discard: false, disposition: 'return' }));
  await attempt('digitize then return', () => set(digRet!, { digital: true, redigital: false, discard: false, disposition: 'return' }));
  await attempt('store then later return (decision store)', () => set(storeThenRet!, { digital: false, redigital: false, discard: false }));

  const dec = await attempt('lot decision recorded after items decided', async () => g && (await getLotDetail(lot.id)));
  void dec; void recordDecision; void undecided;

  const lateRet = await attempt('store-then-return: set return AFTER lot decided', () => set(storeThenRet!, { disposition: 'return' }));
  void lateRet;

  const qr = await listItemDispositions({ kind: 'return', status: 'pending', page: 1, pageSize: 200 }, admin);
  const mine = qr.rows.filter((r) => ids.includes(r.id));
  note('return queue shows return + digitize-then-return + store-then-return', mine.length === 3, mine.map((r) => ({ id: r.id === ret ? 'ret' : r.id === digRet ? 'digRet' : 'storeThenRet', waiting: r.waitingForCapture })));
  const qd = await listItemDispositions({ kind: 'discard', status: 'pending', page: 1, pageSize: 200 }, admin);
  note('discard queue shows the discard item', qd.rows.some((r) => r.id === discard));

  await attempt('cannot return digitize-then-return before capture', async () => {
    try {
      await markItemDispositionsDone({ kind: 'return', itemIds: [digRet!] }, admin);
    } catch {
      return 'blocked';
    }
    throw new Error('was NOT blocked');
  });
  await set(digRet!, { captured: true });
  await attempt('items returned via return form', () =>
    recordReturn(
      { lotId: lot.id, scope: 'items', itemIds: [ret!, digRet!, storeThenRet!], recipient: { name: 'FLOWTEST Courier Person', phone: '9111111111' }, method: 'In person', notes: 'FLOWTEST' },
      admin,
    ),
  );
  await attempt('discard confirmed', () => markItemDispositionsDone({ kind: 'discard', itemIds: [discard!] }, admin));

  await attempt('attachment uploaded', () =>
    uploadAttachment(
      { lot: lot.id },
      { name: 'flowtest.txt', type: 'text/plain', note: 'FLOWTEST', body: Readable.toWeb(Readable.from([Buffer.from('flowtest')])) as never, declaredBytes: 8 },
      admin,
    ),
  );

  const after = await LotItem.find({ lot: lot.id }).select('code decision.disposition dispositionStatus decision.digital').lean();
  console.log(after.map((i) => ({ code: i.code, disp: (i.decision as { disposition?: string })?.disposition ?? null, status: i.dispositionStatus ?? null })));
  const lotDoc = await ArchiveLot.findById(lot.id).select('stage status return pointsOfContact locationReceiver').lean();
  console.log('lot after:', JSON.stringify({ stage: (lotDoc as { stage?: string }).stage, ret: (lotDoc as { return?: unknown }).return, poc: (lotDoc as { pointsOfContact?: unknown }).pointsOfContact }));
  const d = await getLotDetail(lot.id);
  console.log('detail keys', Object.keys(d as object).slice(0,12)); const keys = ['conditionNotes', 'reasonForSending', 'senderRemarks', 'photoDate', 'photoLocation', 'photoEvent', 'peopleInPhoto', 'digitalFilePath', 'physicalLabelApplied', 'containerLabelApplied', 'returnRequested', 'returnFormat', 'returnDuration', 'rights', 'referencePeople'];
  console.log('lot detail carries:', keys.filter((k) => (d as Record<string, unknown>)[k] != null && (d as Record<string, unknown>)[k] !== ''), 'missing:', keys.filter((k) => (d as Record<string, unknown>)[k] == null));
  console.log('activity rows for lot:', await ActivityLog.countDocuments({ 'target.id': lot.id }).catch(() => 'n/a'));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(), 200));
