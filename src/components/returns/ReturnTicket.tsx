'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { date, dateTime12, prettyEnum } from '@/lib/format';
import type { ReturnedRow } from '@/types/returns';

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">{label}</dt>
      <dd className="m-0 mt-0.5 break-words text-[13px] text-ink">{children}</dd>
    </div>
  );
}

/**
 * One finished handover, shown as a ticket over the page: who received what, when (with the time), how it was sent
 * and every item that went back. Closes with the ✕ button, a click outside, or Escape.
 */
export function ReturnTicket({ row, onClose }: { row: ReturnedRow; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const r = row.recipient;
  const when = row.returnedAt ? (row.timeKnown ? dateTime12(row.returnedAt) : `${date(row.returnedAt)} · time not recorded`) : '—';

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panel.current) return;
      // Keep Tab inside the ticket while it is open.
      const els = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (els.length === 0) return;
      const first = els[0]!;
      const last = els[els.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center overflow-hidden p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={`Return ticket for ${row.lotReference}`}>
      <button type="button" aria-label="Close ticket" onClick={onClose} className="absolute inset-0 cursor-default border-0 bg-black/50" />
      <div
        ref={panel}
        className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[14px] border border-line bg-surface shadow-panel sm:w-[520px] sm:rounded-[14px]"
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-dashed border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Return ticket</div>
            <Link href={`/register/${row.lotId}`} className="font-mono text-[18px] font-semibold text-ink no-underline hover:underline">
              {row.lotReference}
            </Link>
            <div className="truncate text-[12.5px] text-ink-3">{row.ownerName || '—'}</div>
          </div>
          <span className="shrink-0 rounded-full border border-line bg-surface-sunken px-2.5 py-0.5 text-[11.5px] font-semibold text-ink-2">Returned</span>
          <button
            ref={closeBtn}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1.5 -mt-1 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[20px] leading-none text-ink-3 hover:bg-surface-sunken hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span aria-hidden>×</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {/* When */}
          <div className="rounded-[8px] border border-line bg-surface-sunken px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">Handed over</div>
            <div className="mt-0.5 text-[16px] font-semibold tabular-nums text-ink">{when}</div>
            {row.byName ? <div className="text-[12px] text-ink-3">Recorded by {row.byName}</div> : null}
          </div>

          {/* Who */}
          <h3 className="m-0 mb-2 mt-5 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-3">Received by</h3>
          {r ? (
            <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
              <Field label="Name">
                <span className="font-semibold">{r.name}</span>
              </Field>
              <Field label="Phone">
                {r.phone ? (
                  <a href={`tel:${r.phone.replace(/[^0-9+]/g, '')}`} className="text-accent no-underline hover:underline">
                    {r.phone}
                  </a>
                ) : (
                  <span className="text-ink-4">—</span>
                )}
              </Field>
              <Field label="Email">
                {r.email ? (
                  <a href={`mailto:${r.email}`} className="text-accent no-underline hover:underline">
                    {r.email}
                  </a>
                ) : (
                  <span className="text-ink-4">—</span>
                )}
              </Field>
              <Field label="Place">{r.place || <span className="text-ink-4">—</span>}</Field>
            </dl>
          ) : (
            <p className="m-0 text-[13px] text-ink-4">Receiver not recorded.</p>
          )}

          {/* How */}
          <h3 className="m-0 mb-2 mt-5 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-3">How it was sent</h3>
          <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <Field label="Method">{row.method || <span className="text-ink-4">—</span>}</Field>
            <Field label="Reference / tracking">{row.trackingReference ? <span className="font-mono text-[12.5px]">{row.trackingReference}</span> : <span className="text-ink-4">—</span>}</Field>
            <div className="sm:col-span-2">
              <Field label="Notes">{row.notes ? <span className="whitespace-pre-wrap">{row.notes}</span> : <span className="text-ink-4">—</span>}</Field>
            </div>
          </dl>

          {row.intake.senderRemarks || row.intake.conditionNotes || row.intake.rightsType || row.requestedFormat ? (
            <>
              <h3 className="m-0 mb-2 mt-5 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-3">From the intake</h3>
              <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                {row.requestedFormat ? <Field label="Owner asked for">{prettyEnum(row.requestedFormat)}</Field> : null}
                {row.intake.rightsType ? <Field label="Rights">{prettyEnum(row.intake.rightsType)}{row.intake.rightsNotes ? ` · ${row.intake.rightsNotes}` : ''}</Field> : null}
                {row.intake.senderRemarks ? <div className="sm:col-span-2"><Field label="Sender remarks"><span className="whitespace-pre-wrap">{row.intake.senderRemarks}</span></Field></div> : null}
                {row.intake.conditionNotes ? <div className="sm:col-span-2"><Field label="Condition at intake"><span className="whitespace-pre-wrap">{row.intake.conditionNotes}</span></Field></div> : null}
              </dl>
            </>
          ) : null}

          {/* What */}
          <h3 className="m-0 mb-2 mt-5 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-3">
            {row.scope === 'lot' ? 'Whole lot' : 'Items returned'} · {row.count} {row.count === 1 ? 'item' : 'items'}
          </h3>
          {row.items.length > 0 ? (
            <ul className="m-0 list-none overflow-hidden rounded-[8px] border border-line p-0">
              {row.items.map((it) => (
                <li key={it.code} className="flex items-baseline gap-3 border-b border-line-soft px-3 py-1.5 last:border-b-0">
                  <span className="shrink-0 font-mono text-[12px] text-ink">{it.code}</span>
                  {it.name ? <span className="min-w-0 truncate text-[12.5px] text-ink-3">{it.name}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-[13px] text-ink-4">No item list was kept for this return.</p>
          )}
          {row.scope === 'lot' && row.count > row.items.length && row.items.length > 0 ? (
            <p className="m-0 mt-1.5 text-[11.5px] text-ink-3">Showing the first {row.items.length} items.</p>
          ) : null}
        </div>

        <div className="flex justify-end border-t border-dashed border-line px-5 py-3">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[6px] border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink-2 hover:bg-surface-sunken">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
