'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { GhostButton, TextInput } from '@/components/ui/Form';
import { IconAlertTriangle, IconChevronLeft, IconChevronRight } from '@/components/ui/icons';
import type { PreviewRow } from '@/types/import';
import { num } from './import-ui';

/**
 * A preview of the Prasadi sheet as the import will fill it: every item in the sheet's own columns, with its photos as thumbnails
 * (click one to see it larger). Values the app's lists do not have are shown in amber, because those cells will be left blank.
 * `photoSrc` gives a picture's address: for a folder chosen in the browser it points at the file on this computer, for a server folder
 * at the server's preview route. Nothing here changes any data.
 */

export type PhotoSrc = (file: string, size: 'thumb' | 'large') => string | null;

const PAGE_SIZE = 25;
const MAX_THUMBS = 3;
type Filter = 'all' | 'photos' | 'attention';

const needsAttention = (r: PreviewRow) => Boolean(r.unmatched.guru || r.unmatched.category || r.unmatched.room);

/** A cell whose value the app's lists did not match: what the data says, in amber, with the reason for screen readers. */
function Unmatched({ value, what }: { value: string; what: string }) {
  return (
    <span className="inline-flex max-w-[190px] items-start gap-1 text-warn" title={`${what}: “${value}” is not in the app’s lists, so this cell will be blank`}>
      <IconAlertTriangle size={13} aria-hidden="true" className="mt-[2px] flex-shrink-0" />
      <span className="min-w-0 break-words">{value}</span>
      <span className="sr-only"> (not in the list, will be blank)</span>
    </span>
  );
}

const dash = <span className="text-ink-4">—</span>;

function Viewer({ row, index, photoSrc, onIndex, onClose }: { row: PreviewRow; index: number; photoSrc: PhotoSrc; onIndex: (i: number) => void; onClose: () => void }) {
  const photo = row.photos[index];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      if (e.key === 'ArrowRight' && index < row.photos.length - 1) onIndex(index + 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index, row.photos.length, onIndex]);
  if (!photo) return null;
  const src = photoSrc(photo.file, 'large');
  return (
    <Dialog wide title={row.title} subtitle={`${photo.kind === 'thumb' ? 'Cover photo' : 'Gallery photo'} · ${index + 1} of ${row.photos.length}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={`${row.title}, photo ${index + 1} of ${row.photos.length}`} className="mx-auto max-h-[68dvh] w-auto max-w-full rounded-[6px] bg-surface-sunken object-contain" />
        ) : (
          <p className="m-0 py-10 text-center text-[13px] text-ink-3">This photo cannot be shown.</p>
        )}
        <div className="flex items-center justify-between gap-3">
          <GhostButton type="button" disabled={index === 0} onClick={() => onIndex(index - 1)}>
            <span className="inline-flex items-center gap-1">
              <IconChevronLeft size={14} aria-hidden="true" />
              Previous
            </span>
          </GhostButton>
          <span className="truncate font-mono text-[12px] text-ink-3" title={photo.file}>
            {photo.file}
          </span>
          <GhostButton type="button" disabled={index >= row.photos.length - 1} onClick={() => onIndex(index + 1)}>
            <span className="inline-flex items-center gap-1">
              Next
              <IconChevronRight size={14} aria-hidden="true" />
            </span>
          </GhostButton>
        </div>
      </div>
    </Dialog>
  );
}

export function SheetPreview({ rows, truncated, photoSrc }: { rows: PreviewRow[]; truncated: boolean; photoSrc: PhotoSrc }) {
  const searchId = useId();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<{ row: PreviewRow; index: number } | null>(null);

  const counts = useMemo(
    () => ({ all: rows.length, photos: rows.filter((r) => r.photos.length > 0).length, attention: rows.filter(needsAttention).length }),
    [rows],
  );
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'photos' && r.photos.length === 0) return false;
      if (filter === 'attention' && !needsAttention(r)) return false;
      return !term || r.title.toLowerCase().includes(term) || r.details.toLowerCase().includes(term);
    });
  }, [rows, filter, q]);

  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const slice = shown.slice(at * PAGE_SIZE, at * PAGE_SIZE + PAGE_SIZE);
  const from = shown.length === 0 ? 0 : at * PAGE_SIZE + 1;
  const to = at * PAGE_SIZE + slice.length;

  const chip = (id: Filter, label: string, n: number) => (
    <button
      key={id}
      type="button"
      aria-pressed={filter === id}
      onClick={() => {
        setFilter(id);
        setPage(0);
      }}
      className={`h-9 cursor-pointer rounded-full border px-3.5 text-[12.5px] font-semibold ${
        filter === id ? 'border-accent bg-accent text-white' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-sunken'
      }`}
    >
      {label} <span className="tabular-nums opacity-80">({num(n)})</span>
    </button>
  );

  const th = 'whitespace-nowrap border-b border-line-soft bg-surface-subtle px-3 py-2 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-ink-3';
  const td = 'border-b border-line-soft px-3 py-2 align-top text-[12.5px] text-ink-2';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="m-0 text-[13.5px] font-semibold text-ink">Preview of the Prasadi Sheet</h3>
        <p className="m-0 text-[12.5px] leading-relaxed text-ink-3">
          This is how the items will look in the sheet. Click a photo to see it larger. <span className="text-warn">Amber</span> values are not in the app’s lists, so those cells will be
          blank.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Show items" className="flex flex-wrap gap-2">
          {chip('all', 'All Items', counts.all)}
          {chip('photos', 'With Photos', counts.photos)}
          {chip('attention', 'Needs Attention', counts.attention)}
        </div>
        <div className="ml-auto w-full sm:w-[240px]">
          <label htmlFor={searchId} className="sr-only">
            Search the items by title or details
          </label>
          <TextInput
            id={searchId}
            name="sheetSearch"
            type="search"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search titles…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            className="!h-9"
          />
        </div>
      </div>

      <div className="overflow-x-auto overscroll-x-contain rounded-[8px] border border-line-soft">
        <table className="w-full min-w-[1000px] border-collapse">
          <thead>
            <tr>
              <th colSpan={14} scope="colgroup" className="border-b border-line-soft bg-surface-sunken px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                Details
              </th>
            </tr>
            <tr>
              <th scope="col" className={`${th} text-right`}>#</th>
              <th scope="col" className={th}>Photo</th>
              <th scope="col" className={th}>Title</th>
              <th scope="col" className={th}>Category</th>
              <th scope="col" className={th}>Subcategory</th>
              <th scope="col" className={th}>Guru</th>
              <th scope="col" className={th}>Date Used by Guru</th>
              <th scope="col" className={th}>Area Used by Guru</th>
              <th scope="col" className={th}>Item Details</th>
              <th scope="col" className={th}>Item History</th>
              <th scope="col" className={th}>Room</th>
              <th scope="col" className={th}>Cabinet</th>
              <th scope="col" className={th}>Shelf</th>
              <th scope="col" className={th}>Date Received</th>
            </tr>
          </thead>
          <tbody>
            {slice.length === 0 ? (
              <tr>
                <td colSpan={14} className="px-3 py-8 text-center text-[12.5px] text-ink-3">
                  No items match. Clear the search or choose All Items.
                </td>
              </tr>
            ) : (
              slice.map((r) => (
                <tr key={r.n} className="hover:bg-surface-subtle">
                  <td className={`${td} text-right tabular-nums text-ink-3`}>{r.n}</td>
                  <td className={td}>
                    {r.photos.length === 0 ? (
                      <span className="text-ink-4">No photo</span>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {r.photos.slice(0, MAX_THUMBS).map((ph, i) => {
                          const src = photoSrc(ph.file, 'thumb');
                          return (
                            <button
                              key={ph.file}
                              type="button"
                              onClick={() => setOpen({ row: r, index: i })}
                              aria-label={`See photo ${i + 1} of ${r.photos.length} for ${r.title}`}
                              className="h-11 w-11 flex-shrink-0 cursor-zoom-in overflow-hidden rounded-[6px] border border-line bg-surface-sunken p-0 hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                            >
                              {src ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={src} alt="" width={44} height={44} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                              ) : null}
                            </button>
                          );
                        })}
                        {r.photos.length > MAX_THUMBS ? (
                          <button
                            type="button"
                            onClick={() => setOpen({ row: r, index: MAX_THUMBS })}
                            aria-label={`See the other ${r.photos.length - MAX_THUMBS} photos for ${r.title}`}
                            className="h-11 cursor-pointer rounded-[6px] border border-line bg-surface px-2 text-[12px] font-semibold tabular-nums text-ink-2 hover:bg-surface-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                          >
                            +{r.photos.length - MAX_THUMBS}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </td>
                  <td className={`${td} min-w-[200px] font-medium text-ink`}>{r.title}</td>
                  <td className={td}>{r.category ? r.category : r.unmatched.category ? <Unmatched value={r.unmatched.category} what="Category" /> : dash}</td>
                  <td className={td}>{r.subcategory || dash}</td>
                  <td className={td}>{r.guru ? r.guru : r.unmatched.guru ? <Unmatched value={r.unmatched.guru} what="Guru" /> : dash}</td>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>{r.usedOn || dash}</td>
                  <td className={td}>{r.area || dash}</td>
                  <td className={`${td} min-w-[220px]`}>
                    <span className="line-clamp-2 break-words" title={r.details}>{r.details || dash}</span>
                  </td>
                  <td className={`${td} min-w-[220px]`}>
                    <span className="line-clamp-2 break-words" title={r.history}>{r.history || dash}</span>
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{r.room ? r.room : r.unmatched.room ? <Unmatched value={r.unmatched.room} what="Room" /> : dash}</td>
                  <td className={`${td} tabular-nums`}>{r.cabinet || dash}</td>
                  <td className={`${td} tabular-nums`}>{r.shelf || dash}</td>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>{r.received || dash}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="m-0 text-[12.5px] tabular-nums text-ink-3">
          {shown.length === 0 ? 'No items' : `Showing ${num(from)}–${num(to)} of ${num(shown.length)} items`}
        </p>
        {pages > 1 ? (
          <div className="flex items-center gap-2">
            <GhostButton type="button" className="!h-9" disabled={at === 0} onClick={() => setPage(at - 1)}>
              Previous
            </GhostButton>
            <span className="text-[12.5px] tabular-nums text-ink-2">
              Page {num(at + 1)} of {num(pages)}
            </span>
            <GhostButton type="button" className="!h-9" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
              Next
            </GhostButton>
          </div>
        ) : null}
      </div>
      {truncated ? <p className="m-0 text-[12px] text-ink-3">Only the first {num(rows.length)} items are shown here. The import still includes all of them.</p> : null}

      {open ? <Viewer row={open.row} index={open.index} photoSrc={photoSrc} onIndex={(i) => setOpen({ row: open.row, index: i })} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
