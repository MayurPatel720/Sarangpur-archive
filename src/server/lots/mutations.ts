import { Types, type ClientSession, type HydratedDocument } from 'mongoose';
import { connectToDatabase } from '@/lib/mongo';
import { HttpError } from '@/lib/api';
import type { MutationContext } from '@/lib/api';
import { ArchiveLot, type ArchiveLotDoc } from '@/models/ArchiveLot';
import { LotItem } from '@/models/LotItem';
import { parseDateRange } from '@/lib/date-range';
import { ActivityLog } from '@/models/ActivityLog';
import { can } from '@/server/permissions';
import { withAudit, auditActor } from '@/server/audit';
import { LOT_PATCH_SHARED_KEYS, propagateFromLot } from '@/server/projects/sync';
import { intakeMissing } from '@/lib/intake-gate';
import { autoDecisionFields, bornDigitalFields, PHYSICAL_ONLY_FORMATS } from '@/lib/item-decision';
import { assertActiveReferenceValue, getActiveReferenceItems, getReferenceList, bumpUsage, transferUsage } from '@/server/reference';
import { mediaSubtypeListKeyAsync } from '@/server/lots/queries';
import { assertActive } from '@/server/reference/runtime';
import { computeVerdict, unionSignificanceFlags, type SignificanceFlags, type Verdict } from '@/server/lots/decision-rule';
import { allocateItemCodes, generateLotReference, generateNamingCode, itemSlot, FORMAT_DEFAULT_PREFIX } from '@/server/codes';
import { isTerminalStage } from '@/server/lots/queries';
import { FORMATS, FORMAT_LABELS, PENDING_CODE_PREFIX, docStageOf, isPendingCode, lotDocStage, type Format, type Stage } from '@/lib/domain';
import { User } from '@/models/User';
import { assertNotPast, assertRealDay, createTaskInSession } from '@/server/tasks/mutations';
import { recordNewLotsInProject, requireProject } from '@/server/projects/membership';
import { tracked } from '@/server/lots/history-core';
import type { LotCreateBody, LotPatchBody, DecisionBody, DecisionResponse, OverrideRequestBody, OverrideDecideBody } from '@/types/lot';
import type { TriageBulkBody } from '@/types/triage';

async function subtypeLabel(format: string, value: string): Promise<string> {
  const key = await mediaSubtypeListKeyAsync(format);
  if (!key) return value;
  const items = await getReferenceList(key);
  return items.find((i) => i.value === value)?.label ?? value;
}

/**
 * Intake body as the core insert sees it. Standalone intake (`createIntake`)
 * always supplies `dateReceived`/`originSource`/`owner` (the API schema requires
 * them); a project child lot may not know them yet, so they are optional here
 * and the Intake→Decision gate blocks the lot until they are filled.
 */
export type LotInsertBody = Omit<LotCreateBody, 'dateReceived' | 'originSource' | 'owner'> & {
  dateReceived?: string | null;
  originSource?: string | null;
  owner?: LotCreateBody['owner'] | null;
};

export interface LotInsertExtras {
  syncProjectId?: Types.ObjectId | null;
  projectIds?: Types.ObjectId[];
  /** Lots saved together from one intake form share this id. */
  linkGroupId?: Types.ObjectId | null;
  assignee?: { id: string; name: string } | null;
}

interface NormalisedLine {
  format: string;
  dataType: string;
  mediaSubtype: string;
  quantity: number;
  quantityToDigitize: number;
  quantityAlreadyDigitized: number;
  notDigitizedReason: string | null;
  quantityRemarks: string | null;
  guru: string | null;
}

/** Normalises media lines and rejects retired/unknown vocabulary — runs BEFORE the transaction. */
export async function validateLotVocab(
  body: LotInsertBody,
): Promise<{ lines: NormalisedLine[]; subtypeKeys: (string | null)[] }> {
  const lines: NormalisedLine[] = body.mediaLines.map((l) => ({
    format: l.format,
    // Prasadi items are kept as the physical things they are: never digital, whatever the request says.
    dataType: l.format === 'prasadi' ? 'physical' : l.dataType,
    mediaSubtype: l.mediaSubtype,
    quantity: l.quantity,
    quantityToDigitize: l.quantityToDigitize ?? 0,
    quantityAlreadyDigitized: l.quantityAlreadyDigitized ?? 0,
    notDigitizedReason: l.notDigitizedReason ?? null,
    quantityRemarks: l.quantityRemarks ?? null,
    guru: l.format === 'documents' ? (l.guru ?? null) : null,
  }));
  await Promise.all([
    body.originSource ? assertActiveReferenceValue('originSource', body.originSource) : Promise.resolve(),
    body.returnFormat ? assertActiveReferenceValue('returnFormat', body.returnFormat) : Promise.resolve(),
    body.rights?.type ? assertActiveReferenceValue('rightsType', body.rights.type) : Promise.resolve(),
    ...lines.flatMap((l) => [
      ...(l.guru ? [assertActiveReferenceValue('letterGuru', l.guru)] : []),
      assertActiveReferenceValue('format', l.format),
      assertActiveReferenceValue('dataType', l.dataType),
      ...(l.notDigitizedReason
        ? [assertActiveReferenceValue('notDigitizedReason', l.notDigitizedReason)]
        : []),
    ]),
  ]);
  const subtypeKeys = await Promise.all(lines.map((l) => mediaSubtypeListKeyAsync(l.format)));
  await Promise.all(
    lines.map((l, i) =>
      subtypeKeys[i] ? assertActiveReferenceValue(subtypeKeys[i]!, l.mediaSubtype) : Promise.resolve(),
    ),
  );
  return { lines, subtypeKeys };
}

/**
 * One item document per unit of every media line. Codes come from the item's OWN
 * sub-type (`MDV-AHM-0002-R-000`), so a lot with mixed sub-types gets mixed prefixes.
 * Group/position are a running 36-per-group index across the lot; each line's first
 * `quantityToDigitize` items are selected for digitizing.
 */
async function buildItemDocs(
  lotId: Types.ObjectId,
  lines: NormalisedLine[],
  origin: string,
  session: ClientSession,
  lotReference: string,
): Promise<Record<string, unknown>[]> {
  const docs: Record<string, unknown>[] = [];
  const pending = new Map<string, number>();
  let n = 0;
  for (const [lineIndex, line] of lines.entries()) {
    // Default pair (sub-type prefix + origin); the user can change both from the Excel.
    // Letters get no automatic code: each waits under a placeholder until its scanned file is chosen (its file name becomes the code).
    const codes =
      line.format === 'documents'
        ? Array.from({ length: line.quantity }, (_, k) => `${PENDING_CODE_PREFIX}${lotReference}-${String(n + k + 1).padStart(3, '0')}`)
        : await allocateItemCodes(await namingPrefix(line.format, line.mediaSubtype), origin, line.quantity, session, pending);
    codes.forEach((code, idx) => {
      const selected = idx < line.quantityToDigitize;
      docs.push({
        lot: lotId,
        code,
        format: line.format,
        ...itemSlot(n),
        sortOrder: n,
        lineIndex,
        // Letters: each one carries its own Guru (the Guru column of the sheet).
        ...(line.format === 'documents' && line.guru ? { attrs: { letterGuru: line.guru } } : {}),
        selectedForDigitization: selected,
        notDigitizedReason: selected ? null : line.notDigitizedReason,
        // Prasadi is never digitized: it starts already decided as "keep physical".
        ...autoDecisionFields(line.format),
        // A digital copy already exists (a digital photo / video line, or Physical + Digital): "Digital" starts as Yes.
        ...bornDigitalFields(line.format, line.dataType),
      });
      n += 1;
    });
  }
  return docs;
}

/**
 * Inserts one lot + its items + vocabulary usage + audit entries INSIDE the caller's
 * transaction (SPEC §4.4): allocates the lotReference, inserts the lot,
 * bulk-inserts one LotItem per unit of quantity (each line's first
 * `quantityToDigitize` items selected, carrying that line's `lineIndex`), bumps
 * usage, and writes one `intake_created` entry per media line.
 *
 * The legacy top-level media fields are derived — primary = first line,
 * quantities = across-lines sums — so every existing pipeline keeps working.
 */
export async function insertLotInSession(
  body: LotInsertBody,
  vocab: { lines: NormalisedLine[]; subtypeKeys: (string | null)[] },
  ctx: MutationContext,
  session: ClientSession,
  extras: LotInsertExtras = {},
): Promise<{ id: string; lotReference: string; format: string; itemsCreated: number }> {
  const { lines, subtypeKeys } = vocab;
  const primary = lines[0]!;
  const totalQuantity = lines.reduce((sum, l) => sum + l.quantity, 0);
  const totalToDigitize = lines.reduce((sum, l) => sum + l.quantityToDigitize, 0);
  const totalAlreadyDigitized = lines.reduce((sum, l) => sum + l.quantityAlreadyDigitized, 0);

  const lotReference = await generateLotReference(session);
  const [lot] = await ArchiveLot.create(
    [
      {
        lotReference,
        originSource: body.originSource ?? undefined,
        dateReceived: body.dateReceived ? new Date(body.dateReceived) : null,
        receiver: new Types.ObjectId(ctx.userId),
        owner: body.owner ?? undefined,
        pointsOfContact: body.pointsOfContact ?? [],
        referencePeople: body.referencePeople ?? [],
        facilitator: body.facilitator ?? null,
        locationReceiver: body.locationReceiver ?? null,
        format: primary.format,
        dataType: primary.dataType,
        mediaSubtype: primary.mediaSubtype,
        quantity: totalQuantity,
        quantityToDigitize: totalToDigitize,
        quantityAlreadyDigitized: totalAlreadyDigitized,
        quantityRemarks: primary.quantityRemarks,
        mediaLines: lines,
        conditionNotes: body.conditionNotes,
        conditionPhotoUrl: body.conditionPhotoUrl,
        reasonForSending: body.reasonForSending,
        senderRemarks: body.senderRemarks,
        photoDate: body.photoDate ?? null,
        photoLocation: body.photoLocation ?? null,
        photoEvent: body.photoEvent ?? null,
        peopleInPhoto: body.peopleInPhoto ?? null,
        digitalFilePath: body.digitalFilePath ?? null,
        physicalLabelApplied: body.physicalLabelApplied ?? false,
        containerLabelApplied: body.containerLabelApplied ?? false,
        rights: {
          type: body.rights?.type ?? null,
          deedReference: body.rights?.deedReference ?? null,
          notes: body.rights?.notes ?? null,
        },
        return: {
          requested: body.returnRequested ?? false,
          format: body.returnFormat ?? 'none',
          durationText: body.returnDuration ?? null,
          dueAt: body.returnDueAt ? new Date(body.returnDueAt) : null,
          status: body.returnRequested ? 'pending' : 'not_requested',
          returnedAt: null,
          method: null,
          handledBy: null,
          trackingReference: null,
          notes: null,
        },
        projectIds: extras.projectIds ?? [],
        syncProjectId: extras.syncProjectId ?? null,
        linkGroupId: extras.linkGroupId ?? null,
        assignee: extras.assignee ? new Types.ObjectId(extras.assignee.id) : null,
        assigneeName: extras.assignee?.name ?? null,
        // Letters skip the usual pipeline and start their own cycle.
        // One Guru for the whole lot, or none (shown as "Mixed Gurus") when the letters belong to different ones.
        guru: primary.format === 'documents' ? (new Set(lines.map((l) => l.guru ?? '')).size === 1 ? (primary.guru ?? null) : null) : null,
        stage: primary.format === 'documents' ? 'doc_scan' : 'intake',
        stageEnteredAt: new Date(),
      },
    ],
    { session },
  );
  lot!.set('digitization.expectedFileCount', totalToDigitize);
  await lot!.save({ session });

  const docs = await buildItemDocs(lot!._id, lines, body.originSource ?? 'OTH', session, lotReference);
  for (let i = 0; i < docs.length; i += 2000) {
    await LotItem.insertMany(docs.slice(i, i + 2000), { session });
  }

  // What the intake already said about the photos (when, where, which event, who) is the starting point for every item, so nobody retypes it.
  const seed: Record<string, unknown> = {};
  if (body.photoLocation?.trim()) seed.place = body.photoLocation.trim();
  if (body.photoEvent?.trim()) seed.event = body.photoEvent.trim();
  if (body.peopleInPhoto?.trim()) seed.people = body.peopleInPhoto.trim();
  const when = body.photoDate?.trim() ? parseDateRange(body.photoDate.trim()) : null;
  if (when?.ok) {
    seed.dateFrom = new Date(`${when.from}T00:00:00.000Z`);
    seed.dateTo = new Date(`${when.to}T00:00:00.000Z`);
  }
  if (Object.keys(seed).length > 0) await LotItem.updateMany({ lot: lot!._id }, { $set: seed }, { session });

  // usageCount for open-list values the lot will never change again.
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (subtypeKeys[i]) await bumpUsage(subtypeKeys[i]!, line.mediaSubtype, session);
  }
  if (body.rights?.type) await bumpUsage('rightsType', body.rights.type, session);
  if (body.originSource) await bumpUsage('originSource', body.originSource, session);
  for (const value of new Set(lines.map((l) => l.format))) {
    await bumpUsage('format', value, session);
  }
  for (const value of new Set(lines.map((l) => l.dataType))) {
    await bumpUsage('dataType', value, session);
  }
  if (body.returnFormat) await bumpUsage('returnFormat', body.returnFormat, session);
  for (const value of new Set(lines.map((l) => l.notDigitizedReason).filter((r): r is string => r != null))) {
    await bumpUsage('notDigitizedReason', value, session);
  }

  const actorId = new Types.ObjectId(ctx.userId);
  const now = new Date();
  const entries = await Promise.all(
    lines.map(async (line, i) => ({
      lot: lot!._id,
      lotCode: lotReference,
      // Per-line format: a multi-line intake logs each line under the
      // format it actually belongs to. Write-time denormalisation.
      format: line.format,
      kind: 'intake_created',
      title: lines.length > 1 ? `Intake created — line ${i + 1}` : 'Intake created',
      detail: `${line.quantity} items · ${await subtypeLabel(line.format, line.mediaSubtype)}${lines.length > 1 ? ` (${i + 1} of ${lines.length})` : ''}.${extras.syncProjectId ? ' Created from a project.' : ' Condition photo attached.'}`,
      mediaSubtype: line.mediaSubtype,
      mediaLineIndex: i,
      actor: actorId,
      actorName: ctx.userName,
      at: now,
      changes: [],
    })),
  );
  if (extras.assignee) {
    entries.push({
      lot: lot!._id,
      lotCode: lotReference,
      format: primary.format,
      kind: 'lot_assigned',
      title: `Assigned to ${extras.assignee.name}`,
      detail: '',
      mediaSubtype: primary.mediaSubtype,
      mediaLineIndex: 0,
      actor: actorId,
      actorName: ctx.userName,
      at: now,
      changes: [],
    });
  }
  await ActivityLog.create(entries, { session, ordered: true });

  return { id: String(lot!._id), lotReference, format: primary.format, itemsCreated: totalQuantity };
}

const isTaskFormat = (f: string): f is Format => (FORMATS as readonly string[]).includes(f);

type IntakeOwner = { id: string; name: string };

/**
 * Checks the optional per-format owners / tasks of a standalone intake BEFORE any write: owners
 * need `project:assign`, tasks need `task:assign` and an owner for the same format, every
 * format must be one the media table uses, due dates must be real days not in the past, and every
 * person must exist. Errors about a task start with "<Format> lot task:" so the form can reopen
 * that row. Returns the owner of each assigned format.
 */
async function resolveIntakeAssignments(
  body: LotCreateBody,
  ctx: MutationContext,
): Promise<Map<string, IntakeOwner>> {
  const owners = new Map<string, IntakeOwner>();
  const assignments = body.assignments ?? [];
  const tasks = body.tasks ?? [];
  if (assignments.length === 0 && tasks.length === 0) return owners;
  if (!can(ctx.grants, 'project:assign')) throw new HttpError(403, 'Your role cannot assign a lot.');
  const formats = new Set(body.mediaLines.map((l) => l.format));
  const label = (f: string) => (isTaskFormat(f) ? FORMAT_LABELS[f] : f);

  for (const a of assignments) {
    if (!formats.has(a.format)) throw new HttpError(400, `Assignment given for "${a.format}", but no media line uses that format.`);
  }
  const seenTask = new Set<string>();
  for (const t of tasks) {
    if (!formats.has(t.format)) throw new HttpError(400, `${label(t.format)} lot task: no media line uses that format.`);
    if (seenTask.has(t.format)) throw new HttpError(400, `${label(t.format)} lot task: given more than once.`);
    seenTask.add(t.format);
    if (!can(ctx.grants, 'task:assign')) throw new HttpError(403, 'Your role cannot assign tasks. Choose only the lot owner.');
    if (!assignments.some((a) => a.format === t.format)) {
      throw new HttpError(400, `${label(t.format)} lot task: pick the lot owner first.`);
    }
    if (t.dueDate) {
      try {
        assertRealDay(t.dueDate);
        assertNotPast(t.dueDate);
      } catch (e) {
        if (e instanceof HttpError) throw new HttpError(e.status, `${label(t.format)} lot task: ${e.message}`);
        throw e;
      }
    }
  }

  const ids = [...new Set([...assignments.map((a) => a.assigneeId), ...tasks.flatMap((t) => t.assigneeIds)])];
  const users = await User.find({ _id: { $in: ids } }).select('name').lean();
  if (users.length !== ids.length) throw new HttpError(400, 'Unknown user selected.');
  const nameOf = new Map(users.map((u) => [String(u._id), u.name as string]));
  for (const a of assignments) owners.set(a.format, { id: a.assigneeId, name: nameOf.get(a.assigneeId)! });
  return owners;
}

/**
 * Standalone intake. Normally ONE lot (any mix of formats): owned by the assigned person, or by
 * the first assigned format's person when only some formats are assigned. When different formats
 * are assigned to DIFFERENT people it becomes one lot per format — a lot has a single owner, and
 * only its owner (or an admin) may edit it — each with its own owner and tasks, exactly like a
 * project's child lots. One transaction: a failed task rolls every lot back.
 */
export async function createIntake(
  body: LotCreateBody,
  ctx: MutationContext,
): Promise<{ id: string; lotReference: string; itemsCreated: number; lots: { id: string; lotReference: string; format: string }[] }> {
  const owners = await resolveIntakeAssignments(body, ctx);
  // One lot per media format, always (letters too: one lot whatever the Gurus — each letter keeps its own). Lots saved together share a link id so each shows its siblings.
  const keyOf = (l: LotCreateBody['mediaLines'][number]) => l.format;
  const keys = [...new Set(body.mediaLines.map(keyOf))];
  const groups = keys.map((k) => {
    const lines = body.mediaLines.filter((l) => keyOf(l) === k);
    return { formats: [lines[0]!.format], lines };
  });
  const linkGroupId = groups.length > 1 ? new Types.ObjectId() : null;
  if (body.projectId && !can(ctx.grants, 'project:assign')) {
    throw new HttpError(403, 'Your role cannot add lots to a project.');
  }
  const project = body.projectId ? await requireProject(body.projectId) : null;
  const vocabs = await Promise.all(groups.map((g) => validateLotVocab({ ...body, mediaLines: g.lines } as LotInsertBody)));
  await connectToDatabase();

  const session = await ArchiveLot.startSession();
  try {
    const lots: { id: string; lotReference: string; format: string }[] = [];
    let itemsCreated = 0;
    await session.withTransaction(async () => {
      lots.length = 0;
      itemsCreated = 0;
      for (const [i, g] of groups.entries()) {
        // The lot's owner: its format's person, else (one lot) the first assigned format's person.
        const owner = g.formats.map((f) => owners.get(f)).find(Boolean) ?? null;
        const lot = await insertLotInSession({ ...body, mediaLines: g.lines } as LotInsertBody, vocabs[i]!, ctx, session, {
          assignee: owner,
          linkGroupId,
          projectIds: project ? [project.id] : [],
        });
        lots.push({ id: lot.id, lotReference: lot.lotReference, format: lot.format });
        itemsCreated += lot.itemsCreated;
        // Tasks (owner + others) are created in the same transaction.
        for (const t of body.tasks ?? []) {
          if (!g.formats.includes(t.format) || !isTaskFormat(lot.format)) continue;
          const fmt = isTaskFormat(t.format) ? t.format : lot.format;
          try {
            await createTaskInSession(
              {
                title: `${lot.lotReference} — ${FORMAT_LABELS[fmt]} lot`.slice(0, 160),
                description: t.description || undefined,
                assigneeIds: t.assigneeIds,
                priority: t.priority,
                dueDate: t.dueDate,
                format: lot.format,
                lotId: lot.id,
                checklist: t.checklist,
              },
              ctx,
              session,
            );
          } catch (e) {
            if (e instanceof HttpError) throw new HttpError(e.status, `${FORMAT_LABELS[fmt]} lot task: ${e.message}`);
            throw e;
          }
        }
      }
      // Opened from a project: the new lots are counted into it and their history written, in this same transaction.
      if (project) await recordNewLotsInProject(session, project, lots, ctx);
    });
    const first = lots[0]!;
    return { id: first.id, lotReference: first.lotReference, itemsCreated, lots };
  } finally {
    await session.endSession();
  }
}

/**
 * Letters lot with some coded letters: apply the new media lines WITHOUT rebuilding the sheet. Lines are matched by position.
 *  - quantity up: new letters (placeholder codes) are added to the line;
 *  - quantity down: only letters without a code are removed, last first (never below the number already coded);
 *  - Guru changed: updated on every letter of the line;
 *  - format / data type of a line with coded letters: not changeable; a line with coded letters cannot be removed.
 * Items keep their row order (sortOrder / group / item numbers are renumbered per sheet after the change).
 */
async function adjustLetterLines(
  lot: HydratedDocument<ArchiveLotDoc>,
  lines: NormalisedLine[],
  session: ClientSession,
): Promise<void> {
  if (lines.some((l) => l.format !== 'documents')) {
    throw new HttpError(400, 'Some letters already have a code, so every line here must stay Documents.');
  }
  const items = await LotItem.find({ lot: lot._id }).sort({ lineIndex: 1, sortOrder: 1 }).session(session).lean();
  const byLine = new Map<number, typeof items>();
  for (const it of items) byLine.set(it.lineIndex, [...(byLine.get(it.lineIndex) ?? []), it]);
  const oldLines = (lot.mediaLines ?? []) as unknown as { format: string; dataType: string }[];

  // Lines taken off the end: only fine when none of their letters has a code.
  const removeIds: Types.ObjectId[] = [];
  for (const [idx, list] of byLine) {
    if (idx < lines.length) continue;
    if (list.some((it) => !isPendingCode(it.code))) {
      throw new HttpError(400, `Line ${idx + 1} has letters with codes, so it cannot be removed.`);
    }
    removeIds.push(...list.map((it) => it._id as Types.ObjectId));
  }

  // Next free placeholder number for this lot.
  const prefix = `${PENDING_CODE_PREFIX}${lot.lotReference}-`;
  let nextPending =
    items.reduce((max, it) => (it.code.startsWith(prefix) ? Math.max(max, Number(it.code.slice(prefix.length)) || 0) : max), 0) + 1;

  const newDocs: Record<string, unknown>[] = [];
  const ops: Parameters<typeof LotItem.bulkWrite>[0] = [];
  for (const [i, line] of lines.entries()) {
    const list = byLine.get(i) ?? [];
    const coded = list.filter((it) => !isPendingCode(it.code));
    const old = oldLines[i];
    if (coded.length > 0 && old && (old.format !== line.format || old.dataType !== line.dataType)) {
      throw new HttpError(400, `Line ${i + 1}: ${coded.length} ${coded.length === 1 ? 'letter has' : 'letters have'} a code, so its format and data type cannot change.`);
    }
    if (line.quantity < coded.length) {
      throw new HttpError(400, `Line ${i + 1}: ${coded.length} ${coded.length === 1 ? 'letter already has' : 'letters already have'} a code, so the quantity cannot go below ${coded.length}.`);
    }
    // Take away the surplus, uncoded letters from the end.
    const surplus = list.length - line.quantity;
    let kept = list;
    if (surplus > 0) {
      const drop = [...list].reverse().filter((it) => isPendingCode(it.code)).slice(0, surplus);
      const dropIds = new Set(drop.map((it) => String(it._id)));
      removeIds.push(...drop.map((it) => it._id as Types.ObjectId));
      kept = list.filter((it) => !dropIds.has(String(it._id)));
    }
    // Guru of the letters that stay.
    for (const it of kept) {
      const current = (it.attrs as Record<string, unknown> | undefined)?.letterGuru ?? null;
      const wanted = line.guru ?? null;
      if (current === wanted) continue;
      ops.push({
        updateOne: {
          filter: { _id: it._id },
          update: wanted ? { $set: { 'attrs.letterGuru': wanted } } : { $unset: { 'attrs.letterGuru': '' } },
        },
      });
    }
    // New letters.
    for (let k = kept.length; k < line.quantity; k += 1) {
      newDocs.push({
        lot: lot._id,
        code: `${prefix}${String(nextPending).padStart(3, '0')}`,
        format: line.format,
        lineIndex: i,
        ...itemSlot(0), // group / item numbers are required; the real ones are set when the rows are renumbered below
        sortOrder: 1_000_000 + newDocs.length, // placed below, then renumbered
        ...(line.guru ? { attrs: { letterGuru: line.guru } } : {}),
        selectedForDigitization: k < line.quantityToDigitize,
        notDigitizedReason: k < line.quantityToDigitize ? null : line.notDigitizedReason,
        ...autoDecisionFields(line.format),
        ...bornDigitalFields(line.format, line.dataType),
      });
      nextPending += 1;
    }
  }

  if (removeIds.length > 0) await LotItem.deleteMany({ _id: { $in: removeIds } }, { session });
  if (ops.length > 0) await LotItem.bulkWrite(ops, { session });
  if (newDocs.length > 0) await LotItem.insertMany(newDocs, { session });

  // Renumber the rows (per sheet, in order) so sortOrder / group / item numbers stay gap-free.
  const all = await LotItem.find({ lot: lot._id }).sort({ lineIndex: 1, sortOrder: 1 }).select('sortOrder groupNo itemNo attrs').session(session).lean();
  const renumber: Parameters<typeof LotItem.bulkWrite>[0] = [];
  all.forEach((it, n) => {
    const slot = itemSlot(n);
    if (it.sortOrder !== n || it.groupNo !== slot.groupNo || it.itemNo !== slot.itemNo) {
      renumber.push({ updateOne: { filter: { _id: it._id }, update: { $set: { sortOrder: n, ...slot } } } });
    }
  });
  if (renumber.length > 0) await LotItem.bulkWrite(renumber, { session });

  const primary = lines[0]!;
  lot.format = primary.format;
  lot.dataType = primary.dataType;
  lot.mediaSubtype = primary.mediaSubtype;
  lot.quantity = lines.reduce((sum, l) => sum + l.quantity, 0);
  lot.quantityToDigitize = lines.reduce((sum, l) => sum + l.quantityToDigitize, 0);
  lot.quantityAlreadyDigitized = lines.reduce((sum, l) => sum + l.quantityAlreadyDigitized, 0);
  lot.quantityRemarks = primary.quantityRemarks ?? undefined;
  lot.set('mediaLines', lines);
  lot.guru = new Set(lines.map((l) => l.guru ?? '')).size === 1 ? (primary.guru ?? null) : null;
  lot.set('digitization.expectedFileCount', lot.quantityToDigitize);
  // A lot is at its least advanced letter; new letters start at "Scan & storage".
  lot.stage = lotDocStage(all.map((it) => docStageOf(it.attrs as Record<string, unknown> | undefined)));
}

/**
 * Replace a lot's media lines (add / edit / remove rows, change quantities) while it
 * is still in Intake. Intake lots have no scan or MLS data yet, so the items are
 * simply regenerated from the new lines — refused if any item already carries a
 * file name or progress (which cannot be reproduced). Project child lots stay
 * single-format. Route permission: `lot:edit`; the assignee rule applies.
 */
/** Replaces the media table (and so the items); recorded in the lot's version history. */
export async function replaceMediaLines(
  lotId: string,
  body: { version: number; mediaLines: LotCreateBody['mediaLines'] },
  ctx: MutationContext,
): Promise<{ id: string; lotReference: string; quantity: number; version: number }> {
  return tracked({ lotId, ctx, kind: 'media_lines', label: 'Changed the media lines', scope: 'all', checkpoint: 'Before changing the media lines', run: () => replaceMediaLinesCore(lotId, body, ctx) });
}

async function replaceMediaLinesCore(
  lotId: string,
  body: { version: number; mediaLines: LotCreateBody['mediaLines'] },
  ctx: MutationContext,
): Promise<{ id: string; lotReference: string; quantity: number; version: number }> {
  const vocab = await validateLotVocab({ mediaLines: body.mediaLines } as LotInsertBody);
  const { lines, subtypeKeys } = vocab;
  const total = lines.reduce((sum, l) => sum + l.quantity, 0);
  if (total > 20000) throw new HttpError(400, 'Total quantity across media lines cannot exceed 20000.');

  const { id, lotReference } = await withAudit({
    lotId,
    actor: auditActor(ctx),
    kind: 'intake_updated',
    title: 'Media lines updated',
    mutate: async (lot, session) => {
      if ((lot.__v ?? 0) !== body.version) {
        throw new HttpError(409, 'This record changed since you opened it. Reload and try again.');
      }
      if (lot.format !== 'documents' && lot.stage !== 'intake') {
        throw new HttpError(400, 'Quantities can only be changed while the lot is still in Intake.');
      }
      // Letters: once some have a code (a scanned file was chosen) the sheet is NOT rebuilt. Only what differs is changed:
      // letters are added or removed (uncoded ones only) and a Guru is updated, so coded letters keep their codes and stages.
      if (lot.format === 'documents' && (await LotItem.exists({ lot: lot._id, code: { $not: new RegExp('^' + PENDING_CODE_PREFIX) } }).session(session))) {
        await adjustLetterLines(lot, lines, session);
        return { id: String(lot._id), lotReference: lot.lotReference };
      }
      if (lot.stage !== 'intake' && lot.stage !== 'doc_scan') {
        throw new HttpError(400, 'Quantities can only be changed while the lot is still in Intake.');
      }
      if (lot.syncProjectId && lines.some((l) => l.format !== lot.format)) {
        throw new HttpError(400, `This lot is the ${lot.format} lot of its project — every line must be ${lot.format}.`);
      }
      const touched = await LotItem.countDocuments({
        lot: lot._id,
        $or: [
          { digitized: true },
          { taggedInMls: true },
          { fileName: { $ne: null } },
          { senderCode: { $nin: [null, ''] } },
          { nameOnTape: { $nin: [null, ''] } },
          { nameOnCase: { $nin: [null, ''] } },
          { place: { $nin: [null, ''] } },
          { duplicateCode: { $nin: [null, ''] } },
          // Auto-decided items (Prasadi starts as "keep physical") are not user work.
          { 'decision.verdict': { $ne: null }, format: { $nin: [...PHYSICAL_ONLY_FORMATS] } },
        ],
      }).session(session);
      if (touched > 0) {
        throw new HttpError(
          409,
          'Items on this lot already have details, decisions or files, so the quantities are locked. Use "Add item" in the Items tab instead.',
        );
      }

      const primary = lines[0]!;
      const toDigitize = lines.reduce((sum, l) => sum + l.quantityToDigitize, 0);
      lot.format = primary.format;
      lot.dataType = primary.dataType;
      lot.mediaSubtype = primary.mediaSubtype;
      lot.quantity = total;
      lot.quantityToDigitize = toDigitize;
      lot.quantityAlreadyDigitized = lines.reduce((sum, l) => sum + l.quantityAlreadyDigitized, 0);
      lot.quantityRemarks = primary.quantityRemarks ?? undefined;
      lot.set('mediaLines', lines);
      if (primary.format === 'documents') lot.guru = new Set(lines.map((l) => l.guru ?? '')).size === 1 ? (primary.guru ?? null) : null;
      lot.set('digitization.expectedFileCount', toDigitize);

      await LotItem.deleteMany({ lot: lot._id }, { session });
      const docs = await buildItemDocs(lot._id, lines, lot.originSource ?? 'OTH', session, lot.lotReference);
      for (let i = 0; i < docs.length; i += 2000) {
        await LotItem.insertMany(docs.slice(i, i + 2000), { session });
      }
      for (let i = 0; i < lines.length; i += 1) {
        if (subtypeKeys[i]) await bumpUsage(subtypeKeys[i]!, lines[i]!.mediaSubtype, session);
      }
      return { id: String(lot._id), lotReference: lot.lotReference };
    },
  });
  const fresh = await ArchiveLot.findById(id).select('__v quantity').lean();
  return { id, lotReference, quantity: fresh?.quantity ?? total, version: fresh?.__v ?? 0 };
}

/**
 * Partial intake-field update through `withAudit()` (kind `intake_updated`).
 * Optimistic concurrency via `__v`; terminal-stage lots need `lot:editTerminal`.
 */
export async function patchLot(
  lotId: string,
  body: LotPatchBody,
  ctx: MutationContext,
): Promise<{ id: string; lotReference: string; version: number }> {
  if (body.originSource) {
    await assertActiveReferenceValue('originSource', body.originSource);
  }
  if (body.format) {
    await assertActiveReferenceValue('format', body.format);
  }
  if (body.dataType) {
    await assertActiveReferenceValue('dataType', body.dataType);
  }
  if (body.notDigitizedReason) {
    await assertActiveReferenceValue('notDigitizedReason', body.notDigitizedReason);
  }
  if (body.mediaSubtype) {
    // Format may change in the same PATCH — validate against the NEW format.
    const current = await ArchiveLot.findById(lotId).select('format').lean();
    if (!current) throw new HttpError(404, 'Lot not found.');
    const formatForValidation = body.format ?? current.format;
    const key = await mediaSubtypeListKeyAsync(formatForValidation);
    if (key) await assertActiveReferenceValue(key, body.mediaSubtype);
  }
  if (body.rights?.type) {
    await assertActiveReferenceValue('rightsType', body.rights.type);
  }

  const { id, lotReference } = await withAudit({
    lotId,
    actor: auditActor(ctx),
    kind: 'intake_updated',
    title: 'Intake updated',
    mutate: async (lot) => {
      if ((lot.__v ?? 0) !== body.version) {
        throw new HttpError(409, 'This record changed since you opened it. Reload and try again.');
      }
      if (isTerminalStage(lot.stage) && !can(ctx.grants, 'lot:editTerminal')) {
        throw new HttpError(403, 'Finished lots are locked. Your role cannot edit them.');
      }
      if (body.quantityToDigitize !== undefined && body.quantityToDigitize > lot.quantity) {
        throw new HttpError(400, 'Quantity to digitize cannot exceed quantity.');
      }

      const prevFormat = lot.format;
      const prevSubtype = lot.mediaSubtype;
      const prevOrigin = lot.originSource;
      const prevDataType = lot.dataType;
      const prevRightsType = lot.rights?.type ?? null;

      if (body.dateReceived !== undefined) lot.dateReceived = new Date(body.dateReceived);
      if (body.originSource !== undefined) lot.originSource = body.originSource;
      if (body.format !== undefined) lot.format = body.format;
      if (body.dataType !== undefined) lot.dataType = body.dataType;
      if (body.notDigitizedReason !== undefined) {
        // Items that remain unselected inherit the new reason.
        await LotItem.updateMany(
          { lot: lot._id, selectedForDigitization: false },
          { $set: { notDigitizedReason: body.notDigitizedReason ?? null } },
          { session: lot.$session() ?? undefined },
        );
      }
      if (body.owner !== undefined) lot.owner = body.owner as typeof lot.owner;
      if (body.pointsOfContact !== undefined) lot.pointsOfContact = body.pointsOfContact as typeof lot.pointsOfContact;
      if (body.referencePeople !== undefined) lot.referencePeople = body.referencePeople as typeof lot.referencePeople;
      if (body.facilitator !== undefined) lot.facilitator = (body.facilitator ?? null) as typeof lot.facilitator;
      if (body.locationReceiver !== undefined) lot.locationReceiver = body.locationReceiver as typeof lot.locationReceiver;
      if (body.mediaSubtype !== undefined) lot.mediaSubtype = body.mediaSubtype;
      if (body.quantityToDigitize !== undefined) {
        lot.quantityToDigitize = body.quantityToDigitize;
        lot.set('digitization.expectedFileCount', body.quantityToDigitize);
      }
      const clearable: (keyof LotPatchBody)[] = [
        'quantityRemarks',
        'conditionNotes',
        'reasonForSending',
        'senderRemarks',
        'photoDate',
        'photoLocation',
        'photoEvent',
        'peopleInPhoto',
        'digitalFilePath',
      ];
      for (const field of clearable) {
        if (body[field] !== undefined) {
          (lot as unknown as Record<string, unknown>)[field] = body[field] ?? null;
        }
      }
      if (body.physicalLabelApplied !== undefined) lot.physicalLabelApplied = body.physicalLabelApplied;
      if (body.containerLabelApplied !== undefined) lot.containerLabelApplied = body.containerLabelApplied;
      if (body.conditionPhotoUrl !== undefined) lot.conditionPhotoUrl = body.conditionPhotoUrl;
      if (body.rights !== undefined) {
        if (body.rights === null) {
          lot.rights = { type: null, deedReference: null, notes: null };
        } else {
          lot.rights = {
            type: body.rights.type ?? lot.rights?.type ?? null,
            deedReference: body.rights.deedReference ?? lot.rights?.deedReference ?? null,
            notes: body.rights.notes ?? lot.rights?.notes ?? null,
          };
        }
      }

      const session = lot.$session() ?? undefined;
      if (body.mediaSubtype !== undefined) {
        const key = await mediaSubtypeListKeyAsync(prevFormat);
        if (key) await transferUsage(key, prevSubtype, body.mediaSubtype, session);
        const newKey = await mediaSubtypeListKeyAsync(lot.format);
        if (newKey && newKey !== key) await bumpUsage(newKey, body.mediaSubtype, session);
      }
      if (body.originSource !== undefined) {
        await transferUsage('originSource', prevOrigin, body.originSource, session);
      }
      if (body.format !== undefined) await transferUsage('format', prevFormat, body.format, session);
      if (body.dataType !== undefined) {
        await transferUsage('dataType', prevDataType, body.dataType, session);
      }
      if (body.notDigitizedReason) {
        await bumpUsage('notDigitizedReason', body.notDigitizedReason, session);
      }
      if (body.rights?.type) {
        await transferUsage('rightsType', prevRightsType, body.rights.type, session);
      }

      return { id: String(lot._id), lotReference: lot.lotReference };
    },
  });

  // Shared intake fields on a project child lot: push to the project and every sibling.
  const sharedKeys = LOT_PATCH_SHARED_KEYS.filter((k) => (body as Record<string, unknown>)[k] !== undefined);
  if (sharedKeys.length > 0) await propagateFromLot(id, sharedKeys, ctx);

  const fresh = await ArchiveLot.findById(id).select('__v').lean();
  return { id, lotReference, version: fresh?.__v ?? 0 };
}

/**
 * Moves a lot one step along the front of the pipeline: Intake → Data entry, then Data entry →
 * Decision. Route permission: `lot:edit`.
 */
export async function submitForDecision(
  lotId: string,
  ctx: MutationContext,
): Promise<{ id: string; lotReference: string; stage: 'metadata' | 'decision'; version: number }> {
  await connectToDatabase();
  const current = await ArchiveLot.findById(lotId).select('stage').lean();
  const from = current?.stage === 'metadata' ? 'metadata' : 'intake';
  const to = from === 'intake' ? 'metadata' : 'decision';
  const { id, lotReference } = await withAudit({
    lotId,
    actor: auditActor(ctx),
    kind: 'submitted_for_decision',
    title: to === 'metadata' ? 'Submitted for data entry' : 'Submitted for decision',
    mutate: async (lot) => {
      if (!lot.decision) throw new HttpError(500, 'Lot decision block is missing.');
      if (lot.stage !== from) {
        throw new HttpError(400, 'Only intake or data entry lots can be submitted.');
      }
      const missing = intakeMissing(lot);
      if (missing.length > 0) {
        throw new HttpError(
          400,
          `Fill in ${missing.join(', ')} before sending this lot on.`,
        );
      }
      if (lot.decision.status !== 'pending') {
        throw new HttpError(409, 'This lot already has a recorded decision.');
      }
      lot.stage = to;
      return { id: String(lot._id), lotReference: lot.lotReference };
    },
  });

  const fresh = await ArchiveLot.findById(id).select('__v').lean();
  return { id, lotReference, stage: to, version: fresh?.__v ?? 0 };
}

/**
 * Naming-code prefix: the Tier-2 vocabulary item's `codePrefix` when the
 * format has a managed list, else the format fallback (documents/prasadi are
 * free text per SPEC Q2, so there is no item to read).
 */
export async function namingPrefix(format: string, mediaSubtype: string): Promise<string> {
  const key = await mediaSubtypeListKeyAsync(format);
  if (key) {
    const list = await getReferenceList(key);
    const prefix = list.find((i) => i.value === mediaSubtype)?.meta?.codePrefix;
    if (typeof prefix === 'string' && prefix.length > 0) return prefix;
  }
  return FORMAT_DEFAULT_PREFIX[format] ?? 'GEN';
}

/**
 * Shared decision-write core (API.md §4). Both the checklist route and the
 * triage bulk route answer the same lot facts (`DecisionFacts`) and run through
 * here, so the verdict, guards, stage transition, item recode and side effects
 * live in exactly one place. The verdict is computed here on the server, never
 * trusted from the client:
 * - verdict `archive` → status archive, stage metadata, naming code issued,
 *   items recoded to it. A `disposition` contradicts the verdict and needs an
 *   approved override (else 400 naming the verdict).
 * - verdict `return_or_discard` → `disposition` (return|discard) is required.
 * Re-recording needs an approved override, which is consumed by the write.
 * Route permission: `decision:record`.
 */
type DecisionFacts = {
  existsInMls: boolean;
  newCopyIsBetter?: boolean | undefined;
  mlsMatchPaths?: string[] | undefined;
  conditionUsable: boolean;
  conditionIssue?: string | undefined;
  significanceFlags: SignificanceFlags;
  notes?: string | undefined;
  disposition?: 'return' | 'discard' | undefined;
  discardReason?: string | undefined;
  discardNotes?: string | undefined;
  /** Archived lot with nothing to digitize (Excel item decisions): skips digitization, goes to storage. */
  keepPhysical?: boolean | undefined;
};

async function writeDecision(
  lotId: string,
  body: DecisionFacts,
  ctx: MutationContext,
  auditTitle: string,
  preWrite?: (lot: HydratedDocument<ArchiveLotDoc>, session: ClientSession) => Promise<void>,
): Promise<DecisionResponse> {
  const verdict = computeVerdict({
    existsInMls: body.existsInMls,
    newCopyIsBetter: body.newCopyIsBetter,
    conditionUsable: body.conditionUsable,
    significanceFlags: body.significanceFlags,
  });

  const outcome = await withAudit({
    lotId,
    actor: auditActor(ctx),
    kind: 'decision_recorded',
    title: auditTitle,
    detail: body.conditionIssue ? `Condition issue: ${body.conditionIssue}` : undefined,
    mutate: async (lot, session) => {
      if (preWrite) await preWrite(lot, session);
      const format = lot.format;
      const mediaSubtype = lot.mediaSubtype;
      const originSource = lot.originSource;
      if (lot.stage === 'intake') {
        const missing = intakeMissing(lot);
        if (missing.length > 0) {
          throw new HttpError(400, `Fill in ${missing.join(', ')} before recording a decision.`);
        }
      }
      if (!lot.decision || !mediaSubtype || !originSource) {
        throw new HttpError(500, 'Lot is missing required fields.');
      }
      const decided = lot.decision.status !== 'pending';
      const consumingApproval = lot.decision.overrideStatus === 'approved';
      // An approved override reopens the decision on any unfinished stage
      // (e.g. digitalization after an archive verdict). Finished lots stay locked.
      const stageOpen =
        lot.stage === 'intake' ||
        lot.stage === 'metadata' ||
        lot.stage === 'decision' ||
        (consumingApproval && !isTerminalStage(lot.stage));
      if (!stageOpen) {
        throw new HttpError(400, 'Decisions can only be recorded on unfinished lots.');
      }
      if (decided && !consumingApproval) {
        throw new HttpError(
          409,
          'A decision is already recorded. Request an override to revisit it.',
        );
      }

      let status: 'archive' | 'return' | 'discard';
      let stage: Stage;
      let namingCode: string | null = lot.namingCode ?? null;
      if (verdict === 'archive') {
        if (body.disposition && !consumingApproval) {
          throw new HttpError(
            400,
            'The server verdict is archive — recording return or discard needs an approved override.',
          );
        }
        if (body.disposition) {
          status = body.disposition;
          stage = body.disposition === 'return' ? 'returned' : 'discarded';
        } else {
          status = 'archive';
          stage = body.keepPhysical ? 'storage' : 'scanning';
          namingCode = await generateNamingCode(
            await namingPrefix(format, mediaSubtype),
            originSource,
            session,
          );
          lot.namingCode = namingCode;
          // Items keep their own codes (issued at creation); the naming code names the lot.
        }
      } else {
        if (!body.disposition) {
          throw new HttpError(
            400,
            'A disposition (return or discard) is required — the server verdict is return_or_discard.',
          );
        }
        status = body.disposition;
        stage = body.disposition === 'return' ? 'returned' : 'discarded';
      }

      if (consumingApproval) lot.decision.overrideStatus = 'none';
      lot.decision.status = status;
      lot.decision.verdict = verdict;
      lot.decision.decidedBy = new Types.ObjectId(ctx.userId);
      lot.decision.decidedAt = new Date();
      lot.decision.existsInMls = body.existsInMls;
      lot.decision.mlsMatchPaths = body.mlsMatchPaths ?? [];
      lot.decision.conditionUsable = body.conditionUsable;
      lot.decision.newCopyIsBetter =
        body.newCopyIsBetter === undefined ? null : body.newCopyIsBetter;
      lot.decision.conditionIssue = body.conditionIssue ?? null;
      lot.set('decision.significanceFlags', [...body.significanceFlags]);
      lot.set('decision.significanceNotes', body.notes ?? null);
      // Brief side-effects: a return disposition opens the return tracker; a
      // discard disposition records the reason the checklist chose.
      if (status === 'return') {
        lot.set('return.requested', true);
        if (lot.return?.status === 'not_requested' || !lot.return?.status) {
          lot.set('return.status', 'pending');
        }
      }
      if (status === 'discard') {
        const reason = body.discardReason ?? 'other';
        lot.set('discard.reason', reason);
        lot.set('discard.notes', body.discardNotes ?? null);
        lot.set('discard.discardedBy', new Types.ObjectId(ctx.userId));
        lot.set('discard.discardedAt', new Date());
        await bumpUsage('discardReason', reason, session);
      }
      lot.stage = stage;

      return {
        id: String(lot._id),
        lotReference: lot.lotReference,
        namingCode,
        verdict,
        decision: status,
        stage,
      };
    },
  });

  const fresh = await ArchiveLot.findById(outcome.id).select('__v').lean();
  return { ...outcome, version: fresh?.__v ?? 0 };
}

/**
 * Significance answers are positional — one boolean per active `significance`
 * question, in list order. The admin can reword, add, or retire questions, so
 * every write checks the answers still line up with the current list instead
 * of silently recording against shifted positions.
 */
async function significanceQuestionCount(): Promise<number> {
  const questions = await getActiveReferenceItems('significance');
  if (questions.length === 0) {
    throw new HttpError(500, 'No significance questions configured.');
  }
  return questions.length;
}

async function assertFlagsMatchQuestions(flags: readonly boolean[]): Promise<void> {
  const questionCount = await significanceQuestionCount();
  if (flags.length !== questionCount) {
    throw new HttpError(
      400,
      'The significance questions changed — re-answer them and record again.',
    );
  }
}

/** Checklist entry point — asserts vocabulary, builds the audit title, delegates. */
export async function recordDecision(
  lotId: string,
  body: DecisionBody,
  ctx: MutationContext,
): Promise<DecisionResponse> {
  if (body.discardReason) {
    await assertActive('discardReason', body.discardReason);
  }
  await assertFlagsMatchQuestions(body.significanceFlags);
  const verdict = computeVerdict({
    existsInMls: body.existsInMls,
    newCopyIsBetter: body.newCopyIsBetter,
    conditionUsable: body.conditionUsable,
    significanceFlags: body.significanceFlags,
  });
  const title =
    verdict === 'archive' && !body.disposition
      ? 'Decision recorded — archive'
      : `Decision recorded — ${body.disposition ?? 'archive'}`;
  return writeDecision(lotId, body, ctx, title);
}

/**
 * Triage bulk entry point. Every item id must belong to the lot; every dropped
 * item needs an active `notDigitizedReason`. Per-group significance flags are
 * OR-ed into one lot-level tuple, then the shared core records the decision —
 * selections land in the same transaction, and `expectedFileCount` is
 * recounted from the kept items so the digitize queue stays truthful.
 */
export async function recordTriageDecision(
  lotId: string,
  body: TriageBulkBody,
  ctx: MutationContext,
): Promise<DecisionResponse> {
  if (!Types.ObjectId.isValid(lotId)) throw new HttpError(404, 'Lot not found.');
  const lotObjectId = new Types.ObjectId(lotId);
  const ids = body.items.map((it) => it.id);
  if (ids.some((id) => !Types.ObjectId.isValid(id))) {
    throw new HttpError(404, 'Some items do not belong to this lot.');
  }
  const matchCount = await LotItem.countDocuments({
    _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
    lot: lotObjectId,
  });
  if (matchCount !== ids.length) {
    throw new HttpError(404, 'Some items do not belong to this lot.');
  }
  if (body.discardReason) {
    await assertActive('discardReason', body.discardReason);
  }
  const reasons = [...new Set(body.items.filter((it) => !it.selected).map((it) => it.reason))];
  await Promise.all(
    reasons.map((r) => assertActiveReferenceValue('notDigitizedReason', r ?? '')),
  );
  const questionCount = await significanceQuestionCount();
  if (body.groupFlags.some((g) => g.flags.length !== questionCount)) {
    throw new HttpError(
      400,
      'The significance questions changed — re-answer them and record again.',
    );
  }
  const significanceFlags = unionSignificanceFlags(
    body.groupFlags.map((g) => g.flags),
    questionCount,
  );
  const verdict = computeVerdict({
    existsInMls: body.existsInMls,
    newCopyIsBetter: body.newCopyIsBetter,
    conditionUsable: body.conditionUsable,
    significanceFlags,
  });
  const title =
    verdict === 'archive' && !body.disposition
      ? 'Decision recorded (triage) — archive'
      : `Decision recorded (triage) — ${body.disposition ?? 'archive'}`;

  return writeDecision(
    lotId,
    {
      existsInMls: body.existsInMls,
      newCopyIsBetter: body.newCopyIsBetter,
      mlsMatchPaths: body.mlsMatchPaths,
      conditionUsable: body.conditionUsable,
      conditionIssue: body.conditionIssue,
      significanceFlags,
      notes: body.notes,
      disposition: body.disposition,
      discardReason: body.discardReason,
      discardNotes: body.discardNotes,
    },
    ctx,
    title,
    async (lot, session) => {
      for (let i = 0; i < body.items.length; i += 1000) {
        await LotItem.bulkWrite(
          body.items.slice(i, i + 1000).map((it) => ({
            updateOne: {
              filter: { _id: new Types.ObjectId(it.id), lot: lot._id },
              update: {
                $set: {
                  selectedForDigitization: it.selected,
                  notDigitizedReason: it.selected ? null : it.reason,
                },
              },
            },
          })),
          { session },
        );
      }
      const selectedCount = await LotItem.countDocuments({
        lot: lot._id,
        selectedForDigitization: true,
      }).session(session);
      lot.set('digitization.expectedFileCount', selectedCount);
    },
  );
}

/**
 * Items-grid entry point: every item of the lot has its own final result
 * (archive / return / discard), so the LOT decision follows from them —
 * "split by item":
 * - any archived item → lot verdict archive: stage metadata, naming code issued,
 *   only archived items stay selected; the return/discard items are queued item by
 *   item (`dispositionStatus: 'pending'`) in the Returns / Discards queues.
 * - no archived item → lot-level return (any item to return) or discard; the
 *   existing lot return/discard flow handles it.
 * Runs through the shared `writeDecision` core so guards, gate, recode and side
 * effects stay in one place. Called by the grid save, never directly by a route.
 */
export async function finalizeItemDecisions(lotId: string, ctx: MutationContext): Promise<DecisionResponse> {
  const lotObjectId = new Types.ObjectId(lotId);
  const [digitize, discard, physical, total] = await Promise.all([
    // One answer in any of the three columns is enough (see `itemResultOf`).
    LotItem.countDocuments({
      lot: lotObjectId,
      $or: [{ 'decision.digital': true }, { 'decision.redigital': true }],
    }),
    LotItem.countDocuments({
      lot: lotObjectId,
      'decision.digital': { $ne: true },
      'decision.redigital': { $ne: true },
      'decision.discard': true,
    }),
    LotItem.countDocuments({
      lot: lotObjectId,
      'decision.digital': { $ne: true },
      'decision.redigital': { $ne: true },
      'decision.discard': { $ne: true },
      $or: [{ 'decision.digital': false }, { 'decision.redigital': false }, { 'decision.discard': false }],
    }),
    LotItem.countDocuments({ lot: lotObjectId }),
  ]);
  if (digitize + discard + physical !== total) {
    throw new HttpError(400, 'Every item needs a decision before the lot can move on.');
  }
  const questionCount = await significanceQuestionCount();
  const significanceFlags = Array.from({ length: questionCount }, (_, i) => i === 0);
  const summary = `Decided item by item: ${digitize} to digitize, ${discard} to discard, ${physical} kept physical only.`;
  // The lot is "archived" whenever it is kept at all. With nothing to digitize it goes
  // straight to storage; otherwise on to digitization. Items carry their own fate
  // (discard / return) in the item queues, so the lot never takes a lot-level return or discard.
  return writeDecision(
    lotId,
    {
      existsInMls: false,
      conditionUsable: true,
      significanceFlags,
      notes: summary,
      keepPhysical: digitize === 0,
    },
    ctx,
    `Decision recorded (items) — ${digitize > 0 ? 'archive' : 'physical only'}`,
    async (lot, session) => {
      lot.set('digitization.expectedFileCount', digitize);
      // Denormalised for the item return / discard queues (no $lookup on read).
      await LotItem.updateMany({ lot: lot._id }, { $set: { lotReference: lot.lotReference } }, { session });
    },
  );
}

/**
 * Opens an override on a recorded decision. The justification is stored on the
 * audit entry (the schema has no justification field — history must not be
 * rewritten). Route permission: `override:request`.
 */
export async function requestOverride(
  lotId: string,
  body: OverrideRequestBody,
  ctx: MutationContext,
): Promise<{ id: string; lotReference: string; overrideStatus: 'requested'; version: number }> {
  const { id, lotReference } = await withAudit({
    lotId,
    actor: auditActor(ctx),
    kind: 'override_requested',
    title: 'Override requested',
    detail: body.justification,
    mutate: async (lot) => {
      if (!lot.decision) throw new HttpError(500, 'Lot decision block is missing.');
      if (lot.decision.status === 'pending') {
        throw new HttpError(400, 'There is no recorded decision to override yet.');
      }
      if (lot.decision.overrideStatus === 'requested') {
        throw new HttpError(409, 'An override request is already open on this lot.');
      }
      if (lot.decision.overrideStatus === 'approved') {
        throw new HttpError(409, 'An approved override is already open — record the new decision first.');
      }
      lot.decision.overrideStatus = 'requested';
      lot.decision.overrideRequestedBy = new Types.ObjectId(ctx.userId);
      return { id: String(lot._id), lotReference: lot.lotReference };
    },
  });

  const fresh = await ArchiveLot.findById(id).select('__v').lean();
  return { id, lotReference, overrideStatus: 'requested' as const, version: fresh?.__v ?? 0 };
}

/**
 * Approves or rejects an open override request. An approval lets the reviewer
 * re-record the decision against the server verdict (consumed on write).
 * Route permission: `override:approve`.
 */
export async function decideOverride(
  lotId: string,
  body: OverrideDecideBody,
  ctx: MutationContext,
): Promise<{
  id: string;
  lotReference: string;
  overrideStatus: 'approved' | 'rejected';
  version: number;
}> {
  const { id, lotReference, overrideStatus } = await withAudit({
    lotId,
    actor: auditActor(ctx),
    kind: body.outcome === 'approved' ? 'override_approved' : 'override_rejected',
    title: body.outcome === 'approved' ? 'Override approved' : 'Override rejected',
    mutate: async (lot) => {
      if (!lot.decision) throw new HttpError(500, 'Lot decision block is missing.');
      if (lot.decision.overrideStatus !== 'requested') {
        throw new HttpError(409, 'There is no open override request on this lot.');
      }
      // Rejecting is always safe; approving on a finished lot would create an
      // approval that can never be consumed (re-decision stays locked there).
      if (body.outcome === 'approved' && isTerminalStage(lot.stage)) {
        throw new HttpError(400, 'Finished lots are locked — the decision cannot be revisited.');
      }
      lot.decision.overrideStatus = body.outcome;
      lot.decision.overrideApprovedBy = new Types.ObjectId(ctx.userId);
      return {
        id: String(lot._id),
        lotReference: lot.lotReference,
        overrideStatus: body.outcome,
      };
    },
  });

  const fresh = await ArchiveLot.findById(id).select('__v').lean();
  return { id, lotReference, overrideStatus, version: fresh?.__v ?? 0 };
}
