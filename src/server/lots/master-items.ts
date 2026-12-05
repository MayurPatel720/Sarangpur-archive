import { Types } from 'mongoose';
import type { MutationContext } from '@/lib/api';
import { connectToDatabase } from '@/lib/mongo';
import { FORMATS } from '@/lib/domain';
import { parseDateRange } from '@/lib/date-range';
import { BUILTIN_COLUMNS, PRASADI_FORMAT } from '@/lib/item-columns';
import { requiredColumns } from '@/lib/item-status';
import { ArchiveLot } from '@/models/ArchiveLot';
import { LotItem } from '@/models/LotItem';
import { Project } from '@/models/Project';
import { MasterColumn } from '@/models/MasterColumn';
import type { LotSource } from '@/lib/master-custom';
import { lotColumnId, lotDetailText, type LotDetails } from '@/server/lots/master-columns';
import { isoDayToDmy } from '@/lib/date-range';
import { getReferenceList } from '@/server/reference';
import { requireFormatScope } from '@/server/format-scope';
import { can } from '@/server/permissions';
import { mediaSubtypeListKeyAsync } from '@/server/lots/queries';
import { toGridRow, type ItemLean } from '@/server/lots/item-grid';
import type { MasterQuery, MasterResponse } from '@/types/master';

/**
 * The Master Excel: every item of every lot, with its lot and project, filtered and paginated
 * on the server. No $lookup (AGENTS rule 4) — lot-level filters (lot no, project, stage,
 * data type) resolve to lot ids first, item filters run on `lotitems`, and the lot / project
 * names of the page's rows are read with one `$in` query each.
 */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (v: string) => ({ $regex: escapeRe(v), $options: 'i' });
const MAX_LOT_IDS = 100_000;

type Filter = Record<string, unknown>;

/** Item columns the sheet can be sorted by, and where each lives. Lot-level columns keep the lot order. */
export const SORT_PATHS: Record<string, string> = {
  ...Object.fromEntries(BUILTIN_COLUMNS.filter((c) => c.attr).map((c) => [c.id, `attrs.${c.id}`])),
  code: 'code',
  senderCode: 'senderCode',
  place: 'place',
  nameOnTape: 'nameOnTape',
  nameOnCase: 'nameOnCase',
  physicalSource: 'physicalSource',
  remarks: 'remarks',
  itemName: 'name',
  description: 'description',
  event: 'event',
  itemCondition: 'itemCondition',
  dateRange: 'dateFrom',
  fileName: 'fileName',
  phyStorageLoc: 'phyStorageLoc',
  storageRemark: 'storageRemark',
  photo: 'imageCount',
  recheckWeeks: 'recheckWeeks',
  nextCheckDue: 'nextCheckDue',
  lastCheckedAt: 'lastCheckedAt',
  loggedAt: 'loggedAt',
  loggerName: 'loggerName',
  digital: 'decision.digital',
  redigital: 'decision.redigital',
  discard: 'decision.discard',
  decisionRemark: 'decision.remark',
};

/** Yes / No / blank on a three-state boolean (blank = unanswered, i.e. null or missing). */
function tri(f: Filter, path: string, v: string | undefined) {
  if (v === 'yes') f[path] = true;
  else if (v === 'no') f[path] = false;
  else if (v === 'blank') f[path] = null;
}
/** Yes / No on a two-state flag (No = anything that is not true). */
function flag(f: Filter, path: string, v: string | undefined) {
  if (v === 'yes') f[path] = true;
  else if (v === 'no' || v === 'blank') f[path] = { $ne: true };
}

/** What a lot's own custom column shows for one item (by the column's name in that lot; '' when the lot has no such column). */
function lotColumnText(lot: { customColumns?: { key: string; label: string; type: string }[] }, custom: Record<string, unknown>, label: string): string {
  const def = (lot.customColumns ?? []).find((c) => c.label.trim().toLowerCase() === label.trim().toLowerCase());
  if (!def) return '';
  const v = custom[def.key];
  if (v === null || v === undefined) return '';
  if (def.type === 'yesno') return v === true ? 'Yes' : v === false ? 'No' : '';
  if (def.type === 'date') return isoDayToDmy(String(v));
  return String(v);
}

export async function listMasterItems(query: MasterQuery, ctx: MutationContext): Promise<MasterResponse> {
  await connectToDatabase();

  // Format scope: one chosen format (needs its grant), else every format the caller holds.
  const one = requireFormatScope(query.format ?? null, ctx);
  const formats = one ? [one] : FORMATS.filter((f) => can(ctx.grants, `format:${f}`));
  if (formats.length === 0) return { rows: [], total: 0, page: query.page, pageSize: query.pageSize };

  // Someone who may open every format sees every item — no format condition at all, so an item
  // never drops out because of a missing or older `format` value. Others are limited to their formats.
  const f: Filter = one || formats.length < FORMATS.length ? { format: { $in: formats } } : {};

  // ---- lot-level filters → lot ids
  const lotFilter: Filter = {};
  if (query.lot) lotFilter.lotReference = contains(query.lot);
  if (query.stage) lotFilter.stage = query.stage;
  // Media type: lots with a media line of that sub-type (older lots keep it on the lot itself); the item filter below narrows to that line.
  if (query.mediaSubtype) lotFilter.$or = [{ 'mediaLines.mediaSubtype': query.mediaSubtype }, { mediaSubtype: query.mediaSubtype }];
  // "Project no" matches the code or the name; "Project name" matches the name only. Both may be set.
  const projectConds: Filter[] = [];
  for (const [value, match] of [
    [query.project, (v: string) => ({ $or: [{ code: contains(v) }, { name: contains(v) }] })],
    [query.projectName, (v: string) => ({ name: contains(v) })],
  ] as const) {
    if (!value) continue;
    const projects = await Project.find(match(value)).select('_id').limit(1000).lean();
    projectConds.push({ projectIds: { $in: projects.map((p) => p._id) } });
  }
  if (projectConds.length > 0) lotFilter.$and = projectConds;
  if (Object.keys(lotFilter).length > 0) {
    const lots = await ArchiveLot.find(lotFilter).select('_id mediaLines').limit(MAX_LOT_IDS).lean();
    f.lot = { $in: lots.map((l) => l._id) };
    if (query.mediaSubtype) {
      // A lot may mix media (Mini DVs and 120 Film): keep only the items of the matching line.
      const perLot = lots.map((l) => {
        const lines = (l.mediaLines ?? []) as { mediaSubtype: string }[];
        const idx = lines.flatMap((ln, i) => (ln.mediaSubtype === query.mediaSubtype ? [i] : []));
        return idx.length > 0 ? { lot: l._id, lineIndex: { $in: idx } } : { lot: l._id };
      });
      f.$and = [...((f.$and as Filter[] | undefined) ?? []), { $or: perLot.length > 0 ? perLot : [{ lot: { $in: [] } }] }];
    }
  }

  // ---- item filters
  if (query.code) f.code = contains(query.code);
  if (query.senderCode) f.senderCode = contains(query.senderCode);
  if (query.place) f.place = contains(query.place);
  if (query.itemName) f.name = contains(query.itemName);
  if (query.description) f.description = contains(query.description);
  if (query.event) f.event = contains(query.event);
  if (query.itemCondition) f.itemCondition = contains(query.itemCondition);
  // Format-specific columns: one generic filter per registry `attr` column (a_<id>).
  for (const col of BUILTIN_COLUMNS) {
    if (!col.attr) continue;
    const v = (query as unknown as Record<string, string | undefined>)[`a_${col.id}`];
    if (!v) continue;
    if (col.kind === 'flag') flag(f, `attrs.${col.id}`, v);
    else if (col.kind === 'ref') f[`attrs.${col.id}`] = v; //             a dropdown value: exact
    else if (col.kind === 'number') f[`attrs.${col.id}`] = Number.isFinite(Number(v)) ? Number(v) : -1; // exact number
    else f[`attrs.${col.id}`] = contains(v);
  }
  if (query.nameOnTape) f.nameOnTape = contains(query.nameOnTape);
  if (query.nameOnCase) f.nameOnCase = contains(query.nameOnCase);
  if (query.physicalSource) f.physicalSource = contains(query.physicalSource);
  if (query.remarks) f.remarks = contains(query.remarks);
  if (query.duplicateCode) f.duplicateCode = contains(query.duplicateCode);
  if (query.digitalSource) f.digitalSource = contains(query.digitalSource);
  if (query.fileName) f.fileName = contains(query.fileName);
  if (query.phyStorageLoc) f.phyStorageLoc = contains(query.phyStorageLoc);
  if (query.storageRemark) f.storageRemark = contains(query.storageRemark);
  if (query.loggerName) f.loggerName = contains(query.loggerName);
  if (query.decisionRemark) f['decision.remark'] = contains(query.decisionRemark);
  if (query.date) {
    const r = parseDateRange(query.date);
    if (r.ok) {
      // Overlap: the item's range touches the typed one.
      f.dateFrom = { $lte: new Date(`${r.to}T00:00:00.000Z`) };
      f.dateTo = { $gte: new Date(`${r.from}T00:00:00.000Z`) };
    }
  }
  tri(f, 'decision.digital', query.digital);
  tri(f, 'decision.redigital', query.redigital);
  tri(f, 'decision.discard', query.discard);
  flag(f, 'digitized', query.captured);
  flag(f, 'taggedInMls', query.taggedInMls);
  // Prasadi status. "Details Missing" is worked out from the registry's starred columns, never stored.
  if (query.status) {
    const and: Filter[] = [{ format: PRASADI_FORMAT }];
    const empty = (path: string): Filter => ({ [path]: { $in: [null, ''] } });
    const missing: Filter[] = requiredColumns(PRASADI_FORMAT).map((c) =>
      c.kind === 'photo' ? { imageCount: { $not: { $gt: 0 } } } : empty(c.attr ? `attrs.${c.id}` : c.field === 'itemName' ? 'name' : (c.field ?? c.id)),
    );
    if (query.status === 'inactive') and.push({ 'attrs.status': 'inactive' });
    else {
      and.push({ 'attrs.status': { $ne: 'inactive' } });
      and.push(query.status === 'details_missing' ? { $or: missing } : { $nor: missing });
    }
    f.$and = [...((f.$and as Filter[] | undefined) ?? []), ...and];
  }
  if (query.hasPhoto === 'yes') f.imageCount = { $gt: 0 };
  else if (query.hasPhoto === 'no' || query.hasPhoto === 'blank') f.imageCount = { $not: { $gt: 0 } };
  flag(f, 'logged', query.logged);
  if (query.disposition === 'blank') f['decision.disposition'] = null;
  else if (query.disposition) f['decision.disposition'] = query.disposition;

  const answered = { $in: [true, false] };
  // Decided = at least one of the three answered (Yes or No). Undecided = none answered.
  const notYes = { $ne: true };
  if (query.result === 'undecided') {
    Object.assign(f, {
      'decision.digital': { $nin: [true, false] },
      'decision.redigital': { $nin: [true, false] },
      'decision.discard': { $nin: [true, false] },
    });
  } else if (query.result === 'archive') {
    f.$or = [{ 'decision.digital': true }, { 'decision.redigital': true }];
  } else if (query.result === 'discard') {
    Object.assign(f, { 'decision.digital': notYes, 'decision.redigital': notYes, 'decision.discard': true });
  } else if (query.result === 'physical') {
    Object.assign(f, { 'decision.digital': notYes, 'decision.redigital': notYes, 'decision.discard': notYes });
    f.$and = [
      ...((f.$and as Filter[] | undefined) ?? []),
      { $or: [{ 'decision.digital': answered }, { 'decision.redigital': answered }, { 'decision.discard': answered }] },
    ];
  }

  // Filters on columns lots added to their own Excel (merged by name): each lot keeps the value under its own key.
  const lotFilterEntries = (() => {
    try {
      const o = JSON.parse(query.lotFilters ?? '{}') as Record<string, unknown>;
      return Object.entries(o).filter(([, v]) => typeof v === 'string' && v !== '').slice(0, 10) as [string, string][];
    } catch {
      return [];
    }
  })();
  for (const [label, value] of lotFilterEntries) {
    const lots = await ArchiveLot.find({ 'customColumns.label': new RegExp(`^${escapeRe(label.trim())}$`, 'i') }).select('customColumns').limit(MAX_LOT_IDS).lean();
    const ors: Filter[] = [];
    for (const l of lots) {
      const def = (l.customColumns ?? []).find((c) => c.label.trim().toLowerCase() === label.trim().toLowerCase());
      if (!def) continue;
      const path = `custom.${def.key}`;
      let cond: unknown;
      if (def.type === 'yesno') cond = value === 'yes' ? true : value === 'no' ? false : null;
      else if (def.type === 'number') cond = Number.isFinite(Number(value)) ? Number(value) : Number.NaN;
      else if (def.type === 'date') {
        const r = parseDateRange(value);
        cond = r.ok ? r.from : contains(value);
      } else cond = contains(value);
      ors.push({ lot: l._id, [path]: cond });
    }
    f.$and = [...((f.$and as Filter[] | undefined) ?? []), { $or: ors.length > 0 ? ors : [{ lot: { $in: [] } }] }];
  }

  const skip = (query.page - 1) * query.pageSize;
  const sortPath = query.sort ? SORT_PATHS[query.sort] : undefined;
  const lotOrder = { lot: 1, lineIndex: 1, sortOrder: 1, groupNo: 1, itemNo: 1 } as const;
  const [docs, total] = await Promise.all([
    (sortPath
      ? LotItem.find(f).sort({ [sortPath]: query.dir === 'desc' ? -1 : 1, ...lotOrder }).collation({ locale: 'en', strength: 2, numericOrdering: true })
      : LotItem.find(f).sort(lotOrder)
    ).skip(skip).limit(query.pageSize).lean(),
    LotItem.countDocuments(f),
  ]);
  const items = docs as ItemLean[];
  if (items.length === 0) return { rows: [], total, page: query.page, pageSize: query.pageSize };

  // ---- the page's lots, projects and duplicate back-links (one query each)
  const lotIds = [...new Set(items.map((i) => String(i.lot)))].map((id) => new Types.ObjectId(id));
  const lots = await ArchiveLot.find({ _id: { $in: lotIds } })
    .select('lotReference stage format dataType mediaSubtype mediaLines syncProjectId projectIds assigneeName owner pointsOfContact facilitator locationReceiver originSource dateReceived reasonForSending senderRemarks conditionNotes photoDate photoLocation photoEvent peopleInPhoto rights return customColumns')
    .lean();
  const lotById = new Map(lots.map((l) => [String(l._id), l]));
  const projectIds = [...new Set(lots.flatMap((l) => (l.syncProjectId ? [l.syncProjectId] : (l.projectIds ?? []).slice(0, 1))).map(String))];
  const projects = await Project.find({ _id: { $in: projectIds.map((id) => new Types.ObjectId(id)) } })
    .select('code name')
    .lean();
  const projectById = new Map(projects.map((p) => [String(p._id), p]));
  const dups = await LotItem.find({ duplicateCode: { $in: items.map((i) => i.code) } })
    .select('code duplicateCode')
    .lean();
  const dupOf = new Map<string, string[]>();
  for (const d of dups) dupOf.set(String(d.duplicateCode), [...(dupOf.get(String(d.duplicateCode)) ?? []), d.code]);

  // Sub-type labels, once per (format, sub-type).
  const labels = new Map<string, string>();
  const labelFor = async (format: string, subtype: string) => {
    const key = `${format}|${subtype}`;
    const hit = labels.get(key);
    if (hit !== undefined) return hit;
    const listKey = await mediaSubtypeListKeyAsync(format);
    const label = listKey ? ((await getReferenceList(listKey)).find((i) => i.value === subtype)?.label ?? subtype) : subtype;
    labels.set(key, label);
    return label;
  };

  // The Master Excel's own custom columns: typed text (on the item) or a detail fetched from the lot.
  const customCols = await MasterColumn.find().select('key kind source').lean();

  // Columns the lots added to their own Excel: by name, so each lot's own key for it is looked up per row.
  const wantedLotCols = (query.lotCols ?? '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 30);

  const rows: MasterResponse['rows'] = [];
  for (const it of items) {
    const lot = lotById.get(String(it.lot));
    if (!lot) continue;
    const lines = (lot.mediaLines ?? []) as { format: string; dataType: string; mediaSubtype: string }[];
    const labelByLine = await Promise.all(lines.map((l) => labelFor(l.format, l.mediaSubtype)));
    const row = toGridRow(it, {
      format: lot.format,
      dataType: lot.dataType,
      mediaSubtype: lot.mediaSubtype,
      lines,
      labelByLine,
      duplicatedBy: dupOf.get(it.code) ?? [],
    });
    const pid = lot.syncProjectId ? String(lot.syncProjectId) : lot.projectIds?.[0] ? String(lot.projectIds[0]) : '';
    const project = pid ? projectById.get(pid) : undefined;
    rows.push({
      ...row,
      lotId: String(lot._id),
      lotReference: lot.lotReference,
      lotStage: lot.stage,
      projectCode: project?.code ?? '',
      projectName: project?.name ?? '',
      assigneeName: lot.assigneeName ?? '',
      extra: {
        ...Object.fromEntries(wantedLotCols.map((label) => [lotColumnId(label), lotColumnText(lot as { customColumns?: { key: string; label: string; type: string }[] }, row.custom, label)])),
        ...Object.fromEntries(
        customCols.map((c) => [
          c.key,
          c.kind === 'lot' && c.source
            ? lotDetailText(lot as LotDetails, c.source as LotSource)
            : String(((it as { masterCustom?: Record<string, unknown> }).masterCustom ?? {})[c.key] ?? ''),
        ]),
        ),
      },
    });
  }
  return { rows, total, page: query.page, pageSize: query.pageSize };
}
