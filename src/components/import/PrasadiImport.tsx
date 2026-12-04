'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiRequestError, importApi } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { useMe } from '@/hooks/useCan';
import { FolderPicker } from '@/components/admin/FolderPicker';
import { GhostButton, PrimaryButton, TextInput } from '@/components/ui/Form';
import { IconAlertCircle } from '@/components/ui/icons';
import { ErrorState, Panel, Skeleton } from '@/components/ui/primitives';
import { BrowserImport } from './BrowserImport';
import { Card, Notice, PreviewCard, ProgressRow, num } from './import-ui';
import type { PrasadiPreviewResponse, PrasadiStatusResponse } from '@/types/import';

/**
 * Import PrasadiApp data: choose a folder on the server (the .sql export and its images/ folder), check what would happen,
 * then import. The work runs on the server in the background; this screen shows progress. Same result as the
 * `npm run db:import-prasadi-sample` command, without a terminal.
 */

export function PrasadiImport() {
  const me = useMe();
  const queryClient = useQueryClient();
  const folderId = useId();
  const perLotId = useId();
  const [mode, setMode] = useState<'computer' | 'server'>('computer');
  const [folder, setFolder] = useState('');
  const [perLot, setPerLot] = useState('500');
  const [browsing, setBrowsing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [onCloudHost, setOnCloudHost] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const perLotNumber = /^\d+$/.test(perLot.trim()) ? Number(perLot) : NaN;
  const perLotError = Number.isInteger(perLotNumber) && perLotNumber <= 5000 ? null : 'Enter a whole number from 0 to 5000 (0 puts everything in one lot).';
  const canRun = Boolean(me.data?.grants.includes('lot:create') && me.data?.grants.includes('lot:edit'));

  /** Browse: the Windows folder window when this is your own PC; otherwise the in-app folder list (not on the online copy). */
  const browse = async () => {
    setPicking(true);
    try {
      const r = await importApi.pickFolder({ title: 'Choose the data folder', start: folder });
      if (r.status === 'picked') {
        setFolder(r.path);
        preview.reset();
      } else if (r.status === 'unavailable') {
        if (r.reason === 'hosted') setOnCloudHost(true);
        else setBrowsing(true);
      }
    } catch {
      setBrowsing(true);
    } finally {
      setPicking(false);
    }
  };

  const preview = useMutation({ mutationFn: () => importApi.previewPrasadi({ folder: folder.trim(), perLot: perLotNumber }) });
  const start = useMutation({
    mutationFn: () => importApi.startPrasadi({ folder: folder.trim(), perLot: perLotNumber }),
    onSuccess: (r) => {
      setStartError(null);
      setJobId(r.jobId);
    },
    onError: (e) => setStartError(e instanceof ApiRequestError ? e.message : 'Could not start the import.'),
  });

  const status = useQuery({
    queryKey: queryKeys.import.prasadiStatus(jobId ?? ''),
    queryFn: async () => {
      const s = await importApi.prasadiStatus(jobId!);
      if (s.finished) void queryClient.invalidateQueries({ queryKey: queryKeys.lots.all });
      return s;
    },
    enabled: Boolean(jobId),
    refetchInterval: (q) => (q.state.data?.finished ? false : 1000),
    retry: 2,
  });

  if (me.isLoading) return <Skeleton className="h-48 w-full max-w-[860px]" />;
  if (!canRun) {
    return (
      <Panel>
        <ErrorState message="You can’t import data." hint="Importing needs permission to create and edit lots. Ask an administrator." />
      </Panel>
    );
  }

  const p: PrasadiPreviewResponse | undefined = preview.data;
  const s: PrasadiStatusResponse | undefined = status.data;
  const running = Boolean(jobId) && !s?.finished;
  // The preview is cleared whenever the folder or the items-per-lot value changes, so a result on screen is always current.
  const checked = Boolean(p);

  return (
    <div className="flex max-w-[860px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-[18px] font-semibold tracking-[-0.022em] text-ink sm:text-[22px]">Import PrasadiApp Data</h1>
        <p className="m-0 max-w-[68ch] text-[12.5px] leading-relaxed text-ink-3">
          Brings the old PrasadiApp items and photos into the Prasadi sheet. Choose the folder, check what will happen, then import. From This Computer works on the online site too; From a Server Folder reads a folder that is already on the server.
        </p>
      </header>

      <div role="group" aria-label="Where the data is" className="inline-flex w-fit overflow-hidden rounded-[8px] border border-line-strong bg-surface shadow-control">
        {([
          ['computer', 'From This Computer'],
          ['server', 'From a Server Folder'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            disabled={running}
            onClick={() => setMode(id)}
            className={`h-10 cursor-pointer border-0 px-4 text-[13px] font-semibold disabled:opacity-60 ${mode === id ? 'bg-accent text-white' : 'bg-transparent text-ink-2 hover:bg-surface-sunken'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'computer' ? (
        <BrowserImport />
      ) : (
        <>
          <Card step={1} title="Choose the Folder">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={folderId} className="text-[13px] font-semibold text-ink">
                Data Folder
              </label>
              <div className="flex flex-wrap gap-2">
                <div className="min-w-[240px] flex-1">
                  <TextInput
                    id={folderId}
                    name="dataFolder"
                    value={folder}
                    onChange={(e) => {
                      setFolder(e.target.value);
                      preview.reset();
                    }}
                    placeholder="Choose or type a folder…"
                    spellCheck={false}
                    autoComplete="off"
                    className="!h-11 font-mono !text-[12.5px]"
                    disabled={running}
                  />
                </div>
                <GhostButton type="button" className="!h-11" disabled={running || picking} onClick={() => void browse()}>
                  {picking ? 'Opening Windows…' : 'Browse…'}
                </GhostButton>
              </div>
              {onCloudHost ? (
                <Notice tone="danger">
                  You are using the online copy of the app, which runs on a cloud host. It cannot see folders on your PC, so it cannot import from one. Open this page on the app
                  running on your own server or PC (for example <span className="font-mono">http://localhost:3000/register/import</span>).
                </Notice>
              ) : null}
              <p className="m-0 text-[12px] leading-relaxed text-ink-3">
                A folder on the server that holds the <span className="font-mono">.sql</span> export and an <span className="font-mono">images</span> folder. Copy the extracted
                data onto the server first. On your own PC, Browse opens the Windows folder window.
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
              <PrimaryButton type="button" className="!h-11" disabled={!folder.trim() || Boolean(perLotError) || preview.isPending || running} onClick={() => preview.mutate()}>
                {preview.isPending ? 'Checking…' : 'Check Folder'}
              </PrimaryButton>
              {preview.isError ? (
                <span role="alert" className="text-[12.5px] font-medium text-danger">
                  {preview.error instanceof ApiRequestError ? preview.error.message : 'Could not read that folder.'}
                </span>
              ) : null}
            </div>
          </Card>

          {checked && p ? <PreviewCard p={p} /> : null}

          {checked && p ? (
            <Card step={3} title="Import">
              {!jobId ? (
                <div className="flex flex-col gap-3">
                  <p className="m-0 text-[12.5px] leading-relaxed text-ink-3">
                    This creates {num(p.lotCount)} lot{p.lotCount === 1 ? '' : 's'} with {num(p.itemCount)} items and adds {num(p.photosFound)} photos. It runs on the server, so you can
                    keep this page open and watch. Photos are saved where Admin → Settings → Photo Storage says.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <PrimaryButton type="button" className="!h-11" disabled={start.isPending} onClick={() => start.mutate()}>
                      {start.isPending ? 'Starting…' : p.existingLots > 0 ? 'Add What’s Missing' : 'Start Import'}
                    </PrimaryButton>
                    {startError ? (
                      <span role="alert" className="text-[12.5px] font-medium text-danger">
                        {startError}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : status.isError && !s ? (
                <Notice tone="danger">
                  {status.error instanceof ApiRequestError ? status.error.message : 'Lost track of the import.'} Lots already made are kept: check again and press the button to add what is missing.
                </Notice>
              ) : !s ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <div className="flex flex-col gap-4">
                  <p aria-live="polite" className="m-0 text-[13px] font-medium text-ink">
                    {s.message}
                  </p>
                  <ProgressRow label="Lots created" done={s.lotsDone} total={s.lotsTotal} />
                  <ProgressRow label="Items filled in" done={s.itemsDone} total={s.itemsTotal} />
                  <ProgressRow label="Photos added" done={s.photosDone} total={s.photosTotal} />

                  {s.finished ? (
                    <>
                      <Notice tone={s.phase === 'failed' ? 'danger' : s.photosFailed > 0 ? 'warn' : 'good'}>{s.message}</Notice>
                      {s.lots.length > 0 ? (
                        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                          {s.lots.map((l) => (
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
                      {s.notes.length > 0 ? (
                        <details className="rounded-[8px] border border-line-soft bg-surface-subtle px-3 py-2 text-[12.5px] text-ink-2">
                          <summary className="cursor-pointer font-medium">Details ({s.notes.length}{s.notes.length >= 25 ? '+' : ''})</summary>
                          <ul className="mb-1 mt-2 flex list-disc flex-col gap-1 pl-5">
                            {s.notes.map((n, i) => (
                              <li key={i} className="break-words">{n}</li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        {s.photosFailed > 0 || s.phase === 'failed' ? (
                          <PrimaryButton
                            type="button"
                            className="!h-11"
                            onClick={() => {
                              setJobId(null);
                              start.mutate();
                            }}
                          >
                            Run Again to Add What’s Missing
                          </PrimaryButton>
                        ) : null}
                        <GhostButton
                          type="button"
                          className="!h-11"
                          onClick={() => {
                            setJobId(null);
                            preview.reset();
                          }}
                        >
                          Import Another Folder
                        </GhostButton>
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </Card>
          ) : null}

          {browsing ? (
            <FolderPicker
              start={folder}
              title="Choose the data folder"
              scope="import"
              browse={importApi.browseFolder}
              onPick={(path) => {
                setFolder(path);
                preview.reset();
                setBrowsing(false);
              }}
              onClose={() => setBrowsing(false)}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
