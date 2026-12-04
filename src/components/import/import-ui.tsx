'use client';

import { useId, type ReactNode } from 'react';
import { IconAlertCircle, IconAlertTriangle, IconCheckCircle, IconInfoCircle } from '@/components/ui/icons';
import { Meter, Panel } from '@/components/ui/primitives';
import type { PrasadiPreviewResponse } from '@/types/import';

/** Building blocks shared by the two ways of importing PrasadiApp data (a server folder, or a folder chosen in the browser). */

export const num = (n: number) => n.toLocaleString('en-IN');

export const KIND_LABEL = { guru: 'Guru not in the list', category: 'Category has no match', room: 'Room has no match', photo: 'Photo file missing' } as const;

/** A note with an icon AND text (status is never colour alone). */
export function Notice({ tone, children }: { tone: 'info' | 'warn' | 'danger' | 'good'; children: ReactNode }) {
  const style = {
    info: 'border-info-line bg-info-bg text-info',
    warn: 'border-warn-line bg-warn-bg text-warn',
    danger: 'border-danger-line bg-danger-bg text-danger',
    good: 'border-good-line bg-good-bg text-good',
  }[tone];
  const Icon = tone === 'danger' ? IconAlertCircle : tone === 'warn' ? IconAlertTriangle : tone === 'good' ? IconCheckCircle : IconInfoCircle;
  return (
    <p role={tone === 'danger' ? 'alert' : 'note'} className={`m-0 flex items-start gap-2 rounded-[6px] border px-3 py-2.5 text-[12.5px] leading-relaxed ${style}`}>
      <Icon size={15} aria-hidden="true" className="mt-px flex-shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

export function Card({ step, title, children }: { step: number; title: string; children: ReactNode }) {
  const id = useId();
  return (
    <Panel>
      <section aria-labelledby={id} className="flex flex-col gap-4 p-4 md:p-5">
        <h2 id={id} className="m-0 flex items-center gap-2.5 text-[14px] font-semibold text-ink">
          <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent">
            {step}
          </span>
          {title}
        </h2>
        {children}
      </section>
    </Panel>
  );
}

export function ProgressRow({ label, done, total }: { label: string; done: number; total: number }) {
  const percent = total > 0 ? (done / total) * 100 : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="font-medium text-ink-2">{label}</span>
        <span className="tabular-nums text-ink">
          {num(done)} of {num(total)}
        </span>
      </div>
      <Meter percent={percent} severity={done >= total && total > 0 ? 'good' : 'info'} />
    </div>
  );
}

/** Step 2 of both modes: what the data holds and what an import would do (nothing has been written yet). */
export function PreviewCard({ p }: { p: PrasadiPreviewResponse }) {
  return (
    <Card step={2} title="Check the Result">
      <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Items', num(p.itemCount)],
          ['Photos Found', `${num(p.photosFound)} of ${num(p.photoRows)}`],
          ['Lots to Create', num(p.lotCount)],
          ['Categories in Data', num(p.categoryCount)],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 rounded-[8px] border border-line-soft bg-surface-subtle px-3 py-2.5">
            <dt className="text-[11.5px] font-medium text-ink-3">{k}</dt>
            <dd className="m-0 text-[17px] font-semibold tabular-nums text-ink">{v}</dd>
          </div>
        ))}
      </dl>

      {p.existingLots > 0 ? (
        <Notice tone="info">
          This data was imported before ({p.existingLots} lot{p.existingLots === 1 ? '' : 's'} already made). Importing again only adds what is missing, such as photos that
          failed. Use the same “Items per lot” as last time.
        </Notice>
      ) : null}

      {p.attention.length > 0 ? (
        <div className="flex flex-col gap-2">
          <Notice tone="warn">
            Some values have no match in the app’s lists, so those fields will be left blank on the items. Add them in Admin → Lists and check again, or import now and fill
            them in later.
          </Notice>
          <div className="overflow-x-auto rounded-[8px] border border-line-soft">
            <table className="w-full min-w-[520px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="bg-surface-subtle text-ink-3">
                  <th scope="col" className="px-3 py-2 font-medium">What</th>
                  <th scope="col" className="px-3 py-2 font-medium">Value</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Items</th>
                  <th scope="col" className="px-3 py-2 font-medium">Example</th>
                </tr>
              </thead>
              <tbody>
                {p.attention.map((a) => (
                  <tr key={`${a.kind}:${a.value}`} className="border-t border-line-soft text-ink-2">
                    <td className="px-3 py-2">{KIND_LABEL[a.kind]}</td>
                    <td className="max-w-[200px] truncate px-3 py-2 font-mono text-[12px]" title={a.value}>{a.value}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(a.count)}</td>
                    <td className="max-w-[220px] truncate px-3 py-2" title={a.example}>{a.example}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <Notice tone="good">Every value matched the app’s lists.</Notice>
      )}

      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 text-[12.5px] font-semibold text-ink-2">First items</h3>
        <div className="overflow-x-auto rounded-[8px] border border-line-soft">
          <table className="w-full min-w-[520px] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="bg-surface-subtle text-ink-3">
                <th scope="col" className="px-3 py-2 font-medium">Title</th>
                <th scope="col" className="px-3 py-2 font-medium">Category</th>
                <th scope="col" className="px-3 py-2 font-medium">Guru</th>
                <th scope="col" className="px-3 py-2 font-medium">Room</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Photos</th>
              </tr>
            </thead>
            <tbody>
              {p.sample.map((r, i) => (
                <tr key={i} className="border-t border-line-soft text-ink-2">
                  <td className="max-w-[260px] truncate px-3 py-2 text-ink" title={r.title}>{r.title}</td>
                  <td className="px-3 py-2">{r.category || '—'}</td>
                  <td className="px-3 py-2">{r.guru || '—'}</td>
                  <td className="px-3 py-2">{r.room || '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.photoCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}
