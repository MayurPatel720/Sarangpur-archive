'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiRequestError, importApi } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { packSql, readChosenFolder, uploadItemPhoto, type ChosenFolder } from '@/lib/import-upload';
import { GhostButton, PrimaryButton, TextInput } from '@/components/ui/Form';
import { IconAlertCircle } from '@/components/ui/icons';
import type { PrasadiPreviewResponse, UploadSource } from '@/types/import';
import { Card, Notice, PreviewCard, ProgressRow, num } from './import-ui';

/**
 * Import PrasadiApp data from a folder chosen in the browser. The browser reads the folder on THIS computer (the chooser gives
 * the files, not a path), so it works on the online site too. The page drives the import one small step at a time (create a
 * lot, fill a batch of items, upload photos a few at a time), so nothing depends on the server remembering anything: close the
 * tab and run it again, and it continues with what is missing.
 */

const FILL_BATCH = 100;
const PHOTO_WORKERS = 4;
const MAX_NOTES = 25;

interface RunState {
  phase: 'running' | 'done' | 'stopped' | 'failed';
  message: string;
  lotsDone: number;
  lotsTotal: number;
  itemsDone: number;
  itemsTotal: number;
  photosDone: number;
  photosFailed: number;
  photosTotal: number;
  notes: string[];
  lots: { id: string; lotReference: string; items: number }[];
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A step that fails on a hiccup (network, a busy server) is tried again before it counts as failed. */
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i += 1) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      // A refusal (permission, bad data) will not change by trying again.
      if (e instanceof ApiRequestError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) throw e;
      await wait(700 * (i + 1));
    }
  }
  throw last;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

export function BrowserImport() {
  const queryClient = useQueryClient();
  const perLotId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const stop = useRef(false);

  const [chosen, setChosen] = useState<ChosenFolder | null>(null);
  const [packed, setPacked] = useState<{ sql: string; gz: boolean } | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [perLot, setPerLot] = useState('500');
  const [run, setRun] = useState<RunState | null>(null);

  const perLotNumber = /^\d+$/.test(perLot.trim()) ? Number(perLot) : NaN;
  const perLotError = Number.isInteger(perLotNumber) && perLotNumber <= 5000 ? null : 'Enter a whole number from 0 to 5000 (0 puts everything in one lot).';
  const running = run?.phase === 'running';

  const source = (): UploadSource => ({
    sql: packed!.sql,
    gz: packed!.gz,
    sqlName: chosen!.sqlName,
    imageFiles: [...chosen!.images.keys()],
    perLot: perLotNumber,
  });

  const preview = useMutation({ mutationFn: () => importApi.uploadAnalyze(source()) });

  // Leaving the page while photos are going up would stop the import (what was done is kept).
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  const onChosen = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setReading(true);
    setReadError(null);
    setChosen(null);
    setPacked(null);
    setRun(null);
    preview.reset();
    try {
      const folder = await readChosenFolder(list);
      setPacked(await packSql(folder.sqlText));
      setChosen(folder);
    } catch (e) {
      setReadError(messageOf(e));
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const patch = (p: Partial<RunState>) => setRun((r) => (r ? { ...r, ...p } : r));
  const add = (fn: (r: RunState) => Partial<RunState>) => setRun((r) => (r ? { ...r, ...fn(r) } : r));
  const note = (text: string) => add((r) => (r.notes.length < MAX_NOTES ? { notes: [...r.notes, text] } : {}));

  const startImport = async (p: PrasadiPreviewResponse) => {
    if (!chosen || !packed) return;
    stop.current = false;
    const src = source();
    setRun({
      phase: 'running',
      message: 'Starting…',
      lotsDone: 0,
      lotsTotal: p.lotCount,
      itemsDone: 0,
      itemsTotal: p.itemCount,
      photosDone: 0,
      photosFailed: 0,
      photosTotal: p.photosFound,
      notes: [],
      lots: [],
    });
    try {
      for (let part = 0; part < p.lotCount; part += 1) {
        if (stop.current) break;
        patch({ message: `Lot ${part + 1} of ${p.lotCount}: setting up…` });
        const prep = await withRetry(() => importApi.uploadPrepare({ ...src, part }));

        for (let i = 0; i < prep.unfilled.length; i += FILL_BATCH) {
          if (stop.current) break;
          patch({ message: `Lot ${part + 1} of ${p.lotCount}: filling in details (${num(Math.min(i + FILL_BATCH, prep.unfilled.length))} of ${num(prep.unfilled.length)})…` });
          const r = await withRetry(() => importApi.uploadFill({ ...src, part, indexes: prep.unfilled.slice(i, i + FILL_BATCH) }));
          for (const n of r.notes) note(n);
        }
        if (stop.current) break;
        add((r) => ({ lotsDone: r.lotsDone + 1, itemsDone: r.itemsDone + prep.itemCount, lots: [...r.lots, { id: prep.lotId, lotReference: prep.lotReference, items: prep.itemCount }] }));

        // Photos of this lot: only for items that have none yet, a few at a time. One item's photos go up in order (the first is the cover).
        const { items } = await withRetry(() => importApi.uploadItems({ ...src, part }));
        const todo = items.filter((it) => it.imageCount === 0);
        add((r) => ({ photosDone: r.photosDone + items.filter((it) => it.imageCount > 0).reduce((n, it) => n + it.photos.length, 0) }));
        let next = 0;
        const worker = async () => {
          while (next < todo.length && !stop.current) {
            const it = todo[next++]!;
            for (const ph of it.photos) {
              patch({ message: `Lot ${part + 1} of ${p.lotCount}: adding photos…` });
              const file = chosen.images.get(ph.file);
              if (!file) {
                add((r) => ({ photosFailed: r.photosFailed + 1 }));
                note(`Photo ${ph.file} (${it.title}): not found in the chosen folder`);
                continue;
              }
              try {
                await withRetry(() => uploadItemPhoto(prep.lotId, it.id, file, ph.kind === 'thumb' ? 'Cover' : 'Gallery'), 2);
                add((r) => ({ photosDone: r.photosDone + 1 }));
              } catch (e) {
                add((r) => ({ photosFailed: r.photosFailed + 1 }));
                note(`Photo ${ph.file} (${it.title}): ${messageOf(e)}`);
              }
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(PHOTO_WORKERS, todo.length) }, worker));
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.lots.all });
      setRun((r) => {
        if (!r) return r;
        const stopped = stop.current;
        const failed = r.photosFailed > 0;
        return {
          ...r,
          phase: stopped ? 'stopped' : 'done',
          message: stopped
            ? 'Stopped. What was done is kept: run it again to continue.'
            : failed
              ? `Imported ${num(r.itemsTotal)} items in ${r.lotsTotal} lot${r.lotsTotal === 1 ? '' : 's'}. ${num(r.photosFailed)} photo${r.photosFailed === 1 ? '' : 's'} failed: run it again to add them.`
              : `Imported ${num(r.itemsTotal)} items in ${r.lotsTotal} lot${r.lotsTotal === 1 ? '' : 's'}, with ${num(r.photosDone)} photo${r.photosDone === 1 ? '' : 's'}.`,
        };
      });
    } catch (e) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.lots.all });
      patch({ phase: 'failed', message: `${messageOf(e)} What was done is kept: run it again to continue.` });
    }
  };

  const p = preview.data;

  return (
    <>
      <Card step={1} title="Choose the Folder">
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-ink">Data Folder</span>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInput}
              type="file"
              hidden
              multiple
              onChange={(e) => void onChosen(e.target.files)}
              {...({ webkitdirectory: '' } as Record<string, string>)}
            />
            <GhostButton type="button" className="!h-11" disabled={running || reading} onClick={() => fileInput.current?.click()}>
              {reading ? 'Reading the folder…' : chosen ? 'Choose a Different Folder…' : 'Choose Folder…'}
            </GhostButton>
            {chosen ? (
              <span className="min-w-0 break-words text-[12.5px] text-ink-2">
                <span className="font-semibold text-ink">{chosen.name}</span> · <span className="font-mono">{chosen.sqlName}</span> · {num(chosen.images.size)} photo
                {chosen.images.size === 1 ? '' : 's'}
              </span>
            ) : null}
          </div>
          {readError ? <Notice tone="danger">{readError}</Notice> : null}
          <p className="m-0 text-[12px] leading-relaxed text-ink-3">
            Pick the extracted PrasadiApp folder (it holds the <span className="font-mono">.sql</span> file and an <span className="font-mono">images</span> folder). The browser
            reads it on this computer, so this works on the online site too. Your browser may ask to allow access: press Upload or Allow.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={perLotId} className="text-[13px] font-semibold text-ink">
            Items per Lot
          </label>
          <div className="relative w-full max-w-[200px]">
            <TextInput
              id={perLotId}
              name="itemsPerLot"
              inputMode="numeric"
              autoComplete="off"
              value={perLot}
              onChange={(e) => {
                setPerLot(e.target.value);
                preview.reset();
              }}
              aria-invalid={Boolean(perLotError)}
              className="!h-11 pr-14 text-right tabular-nums"
              disabled={running}
            />
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[12px] text-ink-3">
              items
            </span>
          </div>
          {perLotError ? (
            <p role="alert" className="m-0 flex items-start gap-1.5 text-[12px] font-medium text-danger">
              <IconAlertCircle size={14} aria-hidden="true" className="mt-px flex-shrink-0" />
              {perLotError}
            </p>
          ) : (
            <p className="m-0 text-[12px] text-ink-3">Big imports are easier to work with split into several lots. 0 puts everything in one lot.</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <PrimaryButton type="button" className="!h-11" disabled={!chosen || !packed || Boolean(perLotError) || preview.isPending || running} onClick={() => preview.mutate()}>
            {preview.isPending ? 'Checking…' : 'Check Folder'}
          </PrimaryButton>
          {preview.isError ? (
            <span role="alert" className="text-[12.5px] font-medium text-danger">
              {preview.error instanceof ApiRequestError ? preview.error.message : 'Could not check that folder.'}
            </span>
          ) : null}
        </div>
      </Card>

      {p ? <PreviewCard p={p} /> : null}

      {p ? (
        <Card step={3} title="Import">
          {!run ? (
            <div className="flex flex-col gap-3">
              <p className="m-0 text-[12.5px] leading-relaxed text-ink-3">
                This creates {num(p.lotCount)} lot{p.lotCount === 1 ? '' : 's'} with {num(p.itemCount)} items and uploads {num(p.photosFound)} photos from this computer. Keep this
                browser tab open until it finishes. If you close it, what is done is kept and you can run it again to continue.
              </p>
              <div>
                <PrimaryButton type="button" className="!h-11" onClick={() => void startImport(p)}>
                  {p.existingLots > 0 ? 'Add What’s Missing' : 'Start Import'}
                </PrimaryButton>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p aria-live="polite" className="m-0 text-[13px] font-medium text-ink">
                {run.message}
              </p>
              <ProgressRow label="Lots created" done={run.lotsDone} total={run.lotsTotal} />
              <ProgressRow label="Items filled in" done={run.itemsDone} total={run.itemsTotal} />
              <ProgressRow label="Photos added" done={run.photosDone} total={run.photosTotal} />

              {run.phase === 'running' ? (
                <div>
                  <GhostButton
                    type="button"
                    className="!h-11"
                    onClick={() => {
                      stop.current = true;
                      patch({ message: 'Stopping after the current step…' });
                    }}
                  >
                    Stop
                  </GhostButton>
                </div>
              ) : (
                <>
                  <Notice tone={run.phase === 'failed' ? 'danger' : run.phase === 'stopped' || run.photosFailed > 0 ? 'warn' : 'good'}>{run.message}</Notice>
                  {run.lots.length > 0 ? (
                    <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                      {run.lots.map((l) => (
                        <li key={l.id}>
                          <Link
                            href={`/register/${l.id}`}
                            className="inline-flex h-9 items-center gap-2 rounded-[6px] border border-line bg-surface px-3 text-[12.5px] font-semibold text-accent no-underline hover:bg-accent-soft"
                          >
                            {l.lotReference}
                            <span className="font-normal text-ink-3">{num(l.items)} items</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {run.notes.length > 0 ? (
                    <details className="rounded-[8px] border border-line-soft bg-surface-subtle px-3 py-2 text-[12.5px] text-ink-2">
                      <summary className="cursor-pointer font-medium">
                        Details ({run.notes.length}
                        {run.notes.length >= MAX_NOTES ? '+' : ''})
                      </summary>
                      <ul className="mb-1 mt-2 flex list-disc flex-col gap-1 pl-5">
                        {run.notes.map((n, i) => (
                          <li key={i} className="break-words">
                            {n}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {run.phase !== 'done' || run.photosFailed > 0 ? (
                      <PrimaryButton type="button" className="!h-11" onClick={() => void startImport(p)}>
                        Run Again to Add What’s Missing
                      </PrimaryButton>
                    ) : null}
                    <GhostButton
                      type="button"
                      className="!h-11"
                      onClick={() => {
                        setRun(null);
                        setChosen(null);
                        setPacked(null);
                        preview.reset();
                      }}
                    >
                      Import Another Folder
                    </GhostButton>
                  </div>
                </>
              )}
            </div>
          )}
        </Card>
      ) : null}
    </>
  );
}
