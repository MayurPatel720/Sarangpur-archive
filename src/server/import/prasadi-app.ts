/**
 * Reading the old PrasadiApp database export (a MariaDB / MySQL dump) and turning it into a plan for the Prasadi sheet.
 * Pure: no database, no files. Used by the import screen (src/server/import/prasadi-job.ts) and scripts/import-prasadi-sample.ts.
 *
 * Mapping (old item -> Prasadi column): item_name -> Title, item_description -> Item details, item_for -> Guru,
 * start day/month/year -> Date used by Guru, item_use_place -> Area used by Guru, room / cupboard / cell -> Room /
 * Cabinet / Shelf, category -> Category + Subcategory, item_date_added -> Date received. The old code and the
 * "used by / for Swami" note go into Item history. Values the app has no match for are left blank and reported.
 */

export type SqlRow = Record<string, string | number | null>;

/** Reads every row of `INSERT INTO `table` (cols) VALUES (...), (...);` — handles quotes, '' and \' inside text. */
export function readInserts(sql: string, table: string): SqlRow[] {
  const rows: SqlRow[] = [];
  const head = new RegExp('INSERT INTO `' + table + '` \\(([^)]*)\\) VALUES', 'g');
  let m: RegExpExecArray | null;
  while ((m = head.exec(sql))) {
    const cols = m[1]!.split(',').map((c) => c.trim().replace(/`/g, ''));
    let values: (string | number | null)[] | null = null;
    let cur = '';
    let inStr = false;
    let wasStr = false;
    const push = () => {
      const t = cur.trim();
      values!.push(wasStr ? cur : t.toUpperCase() === 'NULL' ? null : t === '' ? null : Number.isNaN(Number(t)) ? t : Number(t));
      cur = '';
      wasStr = false;
    };
    for (let i = head.lastIndex; i < sql.length; i += 1) {
      const ch = sql[i]!;
      if (inStr) {
        if (ch === '\\') {
          cur += sql[++i] ?? '';
        } else if (ch === "'") {
          if (sql[i + 1] === "'") {
            cur += "'";
            i += 1;
          } else inStr = false;
        } else cur += ch;
        continue;
      }
      if (ch === "'") {
        inStr = true;
        wasStr = true;
      } else if (ch === '(' && !values) {
        values = [];
        cur = '';
      } else if (ch === ',' && values) push();
      else if (ch === ')' && values) {
        push();
        rows.push(Object.fromEntries(cols.map((c, k) => [c, values![k] ?? null])));
        values = null;
      } else if (ch === ';' && !values) break;
      else if (values) cur += ch;
    }
  }
  return rows;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

const GURUS = ['Shastriji Maharaj', 'Yogiji Maharaj', 'Pramukh Swami Maharaj', 'Mahant Swami Maharaj'];
const ROOMS: Record<string, string> = {
  '1': 'Room 1 (Chiku Vadi)',
  '2': 'Room 2 (MSM Sarvasva)',
  '3': 'Room 3 (Dhotiya Chok)',
  '4': 'Room 4 Rang Mandap',
  '5': 'Room 5 Shastriji Maharaj Ordo',
  '6': 'Room 6 Yogi Maharaj Ordo',
  '7': 'Room 7 PSM Ordo',
  '8': 'Room 8 PSM Sarvasva',
  '9': 'Room 9 PSM Gali',
  '10': 'Room 10 Murti Mandap',
  '11': 'Room 11 Pramukh Mandiram',
};

/** "Wear" was the old parent of Pagh / Dhotiya-Gatariya / Haar etc.; the app has its own category list. */
function mapCategory(itemName: string, names: string[]): { category: string; subcategory: string } {
  const name = itemName.toLowerCase();
  if (names.includes('Sarangpur 100')) return { category: 'Utsav', subcategory: 'Sarangpur Shatabdi' };
  if (names.includes('Wear')) {
    if (name.includes(' har') || name.startsWith('har')) return { category: 'Personal Wear', subcategory: 'Haars' };
    if (name.includes('pagh')) return { category: 'Personal Wear', subcategory: 'Pagh' };
    if (name.includes('gatariy')) return { category: 'Personal Wear', subcategory: 'Gatariya' };
    if (name.includes('dhoti')) return { category: 'Personal Wear', subcategory: 'Dhotyia' };
    return { category: 'Personal Wear', subcategory: '' };
  }
  return { category: '', subcategory: '' }; // Misc. etc.: no match, left for the team to choose
}

function roomOf(raw: string): string {
  const n = /^0*(\d{1,2})$/.exec(raw)?.[1];
  return n ? (ROOMS[n] ?? '') : '';
}

function usedOn(it: SqlRow): string {
  const d = Number(it.item_start_day);
  const m = Number(it.item_start_month);
  const y = Number(it.item_start_year);
  if (y && m && d) return `${pad2(d)}/${pad2(m)}/${y}`;
  if (y && m) return `${pad2(m)}/${y}`;
  return y ? String(y) : '';
}

export const DETAILS = 'Details|';

export interface PlanItem {
  oldId: number;
  oldCode: string;
  title: string;
  /** Cells for the Excel-import path of the app: "<department>|<column>" -> text. */
  cells: Record<string, string>;
  /** Photos found in the images folder; the first is the cover. */
  photos: { file: string; kind: string }[];
  /** Values in the data that the app's lists do not have, so those cells are left blank. */
  unmatched: { guru?: string; category?: string; room?: string };
}

export interface Attention {
  /** What could not be matched. */
  kind: 'guru' | 'category' | 'room' | 'photo';
  value: string;
  /** How many items are affected, and one example title. */
  count: number;
  example: string;
}

export interface PrasadiPlan {
  items: PlanItem[];
  categoryCount: number;
  photoRows: number;
  photoFiles: number;
  attention: Attention[];
}

/** Builds the plan from the SQL text and the names of the files in the images folder. */
export function buildPlan(sql: string, imageFiles: ReadonlySet<string>): PrasadiPlan {
  const items = readInserts(sql, 'item').sort((a, b) => Number(a.item_id) - Number(b.item_id));
  const cats = new Map(readInserts(sql, 'category').map((c) => [Number(c.cat_id), str(c.cat_name)]));
  const links = readInserts(sql, 'category2item');
  const images = readInserts(sql, 'item_images');

  const linksByItem = new Map<number, string[]>();
  for (const l of links) {
    const id = Number(l.item_id);
    linksByItem.set(id, [...(linksByItem.get(id) ?? []), cats.get(Number(l.cat_id)) ?? '']);
  }
  const imagesByItem = new Map<number, SqlRow[]>();
  for (const im of images) {
    const id = Number(im.im_item_id);
    imagesByItem.set(id, [...(imagesByItem.get(id) ?? []), im]);
  }

  const attention = new Map<string, Attention>();
  const note = (kind: Attention['kind'], value: string, example: string) => {
    const key = `${kind}:${value}`;
    const hit = attention.get(key);
    if (hit) hit.count += 1;
    else attention.set(key, { kind, value, count: 1, example });
  };

  const plan: PlanItem[] = items.map((it) => {
    const id = Number(it.item_id);
    const title = str(it.item_name);
    const catNames = linksByItem.get(id) ?? [];
    const { category, subcategory } = mapCategory(title, catNames);
    const guruRaw = str(it.item_for);
    const guru = GURUS.includes(guruRaw) ? guruRaw : '';
    const roomRaw = str(it.item_sl_room);
    const room = roomOf(roomRaw);
    const unmatched: PlanItem['unmatched'] = {};
    if (guruRaw && !guru) {
      note('guru', guruRaw, title);
      unmatched.guru = guruRaw;
    }
    if (!category) {
      note('category', catNames.join(' + ') || 'none', title);
      if (catNames.length > 0) unmatched.category = catNames.join(' + ');
    }
    if (roomRaw && !room) {
      note('room', roomRaw, title);
      unmatched.room = roomRaw;
    }

    const added = str(it.item_date_added).slice(0, 10).split('-');
    const history = [str(it.item_used) ? `${str(it.item_used)}.` : '', str(it.item_remark), `Imported from PrasadiApp (old code ${str(it.item_code)}).`]
      .filter(Boolean)
      .join(' ');
    const cells: Record<string, string> = {
      [`${DETAILS}Title`]: title,
      [`${DETAILS}Item details`]: str(it.item_description),
      [`${DETAILS}Quantity`]: '1',
      [`${DETAILS}Item history`]: history,
      ...(category ? { [`${DETAILS}Category`]: category } : {}),
      ...(subcategory ? { [`${DETAILS}Subcategory`]: subcategory } : {}),
      ...(guru ? { [`${DETAILS}Guru`]: guru } : {}),
      ...(usedOn(it) ? { [`${DETAILS}Date used by Guru`]: usedOn(it) } : {}),
      ...(str(it.item_use_place) ? { [`${DETAILS}Area used by Guru`]: str(it.item_use_place) } : {}),
      ...(room ? { [`${DETAILS}Room`]: room } : {}),
      ...(str(it.item_sl_cupboard) ? { [`${DETAILS}Cabinet`]: str(it.item_sl_cupboard) } : {}),
      ...(str(it.item_sl_cell) ? { [`${DETAILS}Shelf`]: str(it.item_sl_cell) } : {}),
      ...(added.length === 3 && added[0] ? { [`${DETAILS}Date received`]: `${added[2]}/${added[1]}/${added[0]}` } : {}),
    };

    // Photos: the thumb is the cover (first), the gallery ones follow. Files are named {item}_{image}_thumb.ext, but some are
    // {image}_{item}_thumb.ext, so whichever exists is taken.
    const photos: PlanItem['photos'] = [];
    const rows = [...(imagesByItem.get(id) ?? [])].sort((a, b) => (a.im_type === 'thumb' ? -1 : 1) - (b.im_type === 'thumb' ? -1 : 1));
    for (const im of rows) {
      const ext = `${str(im.im_extension).startsWith('.') ? '' : '.'}${str(im.im_extension)}`;
      const names = [`${id}_${im.im_id}_thumb${ext}`, `${im.im_id}_${id}_thumb${ext}`];
      const file = names.find((n) => imageFiles.has(n));
      if (file) photos.push({ file, kind: str(im.im_type) });
      else note('photo', names[0]!, title);
    }
    return { oldId: id, oldCode: str(it.item_code), title, cells, photos, unmatched };
  });

  return {
    items: plan,
    categoryCount: cats.size,
    photoRows: images.length,
    photoFiles: plan.reduce((n, p) => n + p.photos.length, 0),
    attention: [...attention.values()].sort((a, b) => b.count - a.count),
  };
}

/** The old code kept in Item history, used to find an item again when only photos are still missing. */
export const oldCodeOf = (history: string): string | undefined => /old code (\w+)\)/.exec(history)?.[1];
