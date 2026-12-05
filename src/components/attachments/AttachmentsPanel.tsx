'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiRequestError, attachmentsApi } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { dateTime12, formatBytes } from '@/lib/format';
import { useMe } from '@/hooks/useCan';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TextInput, Select } from '@/components/ui/Form';
import { Pagination, totalPagesOf } from '@/components/ui/Pagination';
import { ErrorState, Panel, Skeleton } from '@/components/ui/primitives';
import { IconFileAudio, IconFileImage, IconFileVideo, IconPlus, IconTrash, IconX } from '@/components/ui/icons';
import { useToast } from '@/components/ui/Toast';
import { ATTACHMENT_TYPE_FILTERS, ATTACHMENT_TYPE_LABELS, type AttachmentDto, type AttachmentTypeFilter } from '@/types/attachment';

/**
 * Files kept with a lot or a project (an Excel kept as a backup, a Word note, photos, videos, audio — any file). Used three ways:
 * on a lot (`lotId`), on a project (`projectId`), and on the sidebar's Attachments page (neither: every file, with its lot and project).
 * Files are saved on the own server's disk, never in Cloudinary; on the online copy the panel says so and uploading is off.
 */

type Target = { lotId: string } | { projectId: string } | { all: true };

interface Pending {
  key: number;
  name: string;
  size: number;
  progress: number;
  error: string | null;
}

const isInline = (ct: string) => /^(image\/(jpeg|png|gif|webp|avif)|video\/|audio\/|application\/pdf)/.test(ct);

function TypeIcon({ contentType }: { contentType: string }) {
  const cls = 'shrink-0 text-ink-3';
  if (contentType.startsWith('image/')) return <IconFileImage size={18} className={cls} aria-hidden />;
  if (contentType.startsWith('video/')) return <IconFileVideo size={18} className={cls} aria-hidden />;
  if (contentType.startsWith('audio/')) return <IconFileAudio size={18} className={cls} aria-hidden />;
  return (
    <span aria-hidden className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[3px] border border-line text-[8px] font-bold uppercase text-ink-3">
      file
    </span>
  );
}

/** Opens a file over the page: image, video, audio or PDF. Closes with ✕, a click outside, or Esc. */
function Preview({ a, onClose }: { a: AttachmentDto; onClose: () => void }) {
  const url = attachmentsApi.fileUrl(a.id);
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeBtn.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Preview of ${a.fileName}`}>
      <button type="button" aria-label="Close preview" onClick={onClose} className="absolute inset-0 cursor-default border-0 bg-black/70" />
      <div className="relative flex max-h-full w-full max-w-[1000px] flex-col overflow-hidden rounded-[12px] border border-line bg-surface shadow-panel">
        <div className="flex items-center gap-3 border-b border-line-soft px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-semibold text-ink">{a.fileName}</div>
            <div className="text-[11.5px] text-ink-3">{formatBytes(a.sizeBytes)}</div>
          </div>
          <a href={attachmentsApi.fileUrl(a.id, true)} className="text-[12.5px] font-semibold text-accent no-underline hover:underline">
            Download
          </a>
          <button ref={closeBtn} type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-ink-3 hover:bg-surface-sunken hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <IconX size={18} aria-hidden />
          </button>
        </div>
        <div className="flex min-h-[200px] flex-1 items-center justify-center overflow-auto bg-black/20 p-2">
          {a.contentType.startsWith('image/') ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={a.fileName} className="max-h-[78dvh] max-w-full object-contain" />
          ) : a.contentType.startsWith('video/') ? (
            <video src={url} controls autoPlay className="max-h-[78dvh] max-w-full" />
          ) : a.contentType.startsWith('audio/') ? (
            <audio src={url} controls autoPlay className="w-full max-w-[600px]" />
          ) : (
            <iframe src={url} title={a.fileName} className="h-[78dvh] w-full border-0 bg-white" />
          )}
        </div>
      </div>
    </div>
  );
}

export function AttachmentsPanel({ target }: { target: Target }) {
  const me = useMe();
  const toast = useToast();
  const queryClient = useQueryClient();
  const all = 'all' in target;
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [type, setType] = useState<AttachmentTypeFilter | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<AttachmentDto | null>(null);
  const [removing, setRemoving] = useState<AttachmentDto | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const counter = useRef(0);
  // "Show in folder" opens a window on the server's screen, so it is offered only when this browser is on that same computer.
  const [onThisPc, setOnThisPc] = useState(false);
  useEffect(() => {
    const h = window.location.hostname;
    setOnThisPc(h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost'));
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [text]);

  const params: Record<string, string> = {
    page: String(page),
    pageSize: String(pageSize),
    ...('lotId' in target ? { lot: target.lotId } : {}),
    ...('projectId' in target ? { project: target.projectId } : {}),
    ...(q ? { q } : {}),
    ...(type ? { type } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.attachments.list(JSON.stringify(params)),
    queryFn: () => attachmentsApi.list(params),
    enabled: me.data !== undefined,
    placeholderData: (prev) => prev,
  });

  const remove = useMutation({
    mutationFn: (id: string) => attachmentsApi.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.attachments.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.lots.all });
      toast.success('Attachment deleted', removing?.fileName);
      setRemoving(null);
    },
    onError: (e) => setRemoveError(e instanceof ApiRequestError ? e.message : 'Could not delete the attachment.'),
  });

  const upload = async (files: File[]) => {
    if (files.length === 0 || all) return;
    const base = 'lotId' in target ? { lot: target.lotId } : { project: (target as { projectId: string }).projectId };
    for (const file of files) {
      const key = ++counter.current;
      setPending((p) => [...p, { key, name: file.name, size: file.size, progress: 0, error: null }]);
      try {
        await attachmentsApi.upload(base, file, {
          note,
          onProgress: (f) => setPending((p) => p.map((x) => (x.key === key ? { ...x, progress: f } : x))),
        });
        setPending((p) => p.filter((x) => x.key !== key));
        void queryClient.invalidateQueries({ queryKey: queryKeys.attachments.all });
        void queryClient.invalidateQueries({ queryKey: queryKeys.lots.all });
        toast.success('Attachment added', file.name);
      } catch (e) {
        const message = e instanceof ApiRequestError ? e.message : 'The upload failed.';
        setPending((p) => p.map((x) => (x.key === key ? { ...x, error: message } : x)));
      }
    }
    setNote('');
  };

  const data = list.data;
  const available = data?.storage.available ?? true;
  const canUpload = Boolean(data?.canUpload);
  const owner = (a: AttachmentDto) =>
    a.lotId ? (
      <Link href={`/register/${a.lotId}`} className="font-mono text-[12.5px] font-semibold text-ink no-underline hover:underline">
        {a.lotReference}
      </Link>
    ) : a.projectId ? (
      <Link href={`/projects/${a.projectId}`} className="text-[12.5px] font-semibold text-ink no-underline hover:underline">
        Project files
      </Link>
    ) : null;

  return (
    <div className="flex flex-col gap-3.5">
      {data && !available ? (
        <div role="status" className="rounded-[8px] border border-line bg-surface-sunken px-4 py-3 text-[13px] text-ink-2">
          {data.storage.reason}
        </div>
      ) : null}

      {!all && canUpload ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void upload([...e.dataTransfer.files]);
          }}
          className={`flex flex-col items-center gap-2 rounded-[10px] border-2 border-dashed px-4 py-6 text-center transition-colors ${dragging ? 'border-accent bg-accent-soft' : 'border-line bg-surface'}`}
        >
          <p className="m-0 text-[13.5px] font-semibold text-ink">Drop files here</p>
          <p className="m-0 text-[12px] text-ink-3">Any type: Excel, Word, PDF, photos, videos, audio. Saved in the Attachments folder on the own server.</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <input ref={input} type="file" multiple className="sr-only" aria-label="Choose files to attach" onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[6px] border border-accent bg-accent px-3.5 text-[13px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <IconPlus size={14} aria-hidden /> Choose files
            </button>
            <TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for these files (optional)" name="attachmentNote" autoComplete="off" aria-label="Note for these files" className="!h-9 !w-[260px]" maxLength={500} />
          </div>
        </div>
      ) : null}

      {pending.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Uploads">
          {pending.map((p) => (
            <li key={p.key} className="rounded-[8px] border border-line bg-surface px-3 py-2">
              <div className="flex items-center gap-2 text-[12.5px]">
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{p.name}</span>
                <span className="shrink-0 tabular-nums text-ink-3">{formatBytes(p.size)}</span>
                {p.error ? (
                  <button type="button" aria-label={`Dismiss ${p.name}`} onClick={() => setPending((x) => x.filter((y) => y.key !== p.key))} className="cursor-pointer border-0 bg-transparent p-0 text-ink-3 hover:text-ink">
                    <IconX size={14} aria-hidden />
                  </button>
                ) : (
                  <span className="w-10 shrink-0 text-right tabular-nums text-ink-2">{Math.round(p.progress * 100)}%</span>
                )}
              </div>
              {p.error ? (
                <p role="alert" className="m-0 mt-1 text-[12px] text-danger">{p.error}</p>
              ) : (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-sunken" role="progressbar" aria-label={`Uploading ${p.name}`} aria-valuenow={Math.round(p.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(p.progress * 100)}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="text-[12.5px] text-ink-3">
          {data ? (
            <>
              <span className="font-semibold tabular-nums text-ink">{data.total}</span> {data.total === 1 ? 'file' : 'files'} · {formatBytes(data.totalBytes)}
            </>
          ) : (
            'Loading…'
          )}
        </div>
        <div className="flex gap-2 sm:ml-auto">
          <Select value={type} onChange={(e) => { setType(e.target.value as AttachmentTypeFilter | ''); setPage(1); }} aria-label="File type" className="!w-[190px]">
            <option value="">All types</option>
            {ATTACHMENT_TYPE_FILTERS.map((t) => (
              <option key={t} value={t}>
                {ATTACHMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
          <div className="w-[240px] max-w-full">
            <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder={all ? 'Search file, lot, project, person…' : 'Search files…'} name="attachmentSearch" autoComplete="off" aria-label="Search attachments" />
          </div>
        </div>
      </div>

      {list.isError ? (
        <ErrorState message="Couldn't load attachments." onRetry={() => void list.refetch()} />
      ) : !data ? (
        <Skeleton className="h-40 w-full" />
      ) : data.items.length === 0 ? (
        <Panel>
          <p className="m-0 p-8 text-center text-[13px] text-ink-3">{q || type ? 'Nothing matches that.' : all ? 'No attachments yet. Open a lot or a project and add files there.' : 'No attachments yet.'}</p>
        </Panel>
      ) : (
        <Panel>
          <div className={`hidden gap-x-4 border-b border-line-soft px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3 md:grid ${all ? 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_90px_minmax(0,1fr)_150px]' : 'md:grid-cols-[minmax(0,1.8fr)_90px_minmax(0,1fr)_minmax(0,1.3fr)_150px]'}`}>
            <span>File</span>
            {all ? <span>Lot</span> : null}
            {all ? <span>Project</span> : null}
            <span>Size</span>
            <span>Added</span>
            <span className="sr-only">Actions</span>
          </div>
          <ul className="m-0 list-none p-0">
            {data.items.map((a) => (
              <li key={a.id} className={`grid grid-cols-1 items-center gap-x-4 gap-y-1 border-b border-line-row px-3.5 py-2.5 last:border-b-0 hover:bg-surface-sunken md:px-4 ${all ? 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_90px_minmax(0,1fr)_150px]' : 'md:grid-cols-[minmax(0,1.8fr)_90px_minmax(0,1fr)_minmax(0,1.3fr)_150px]'}`}>
                <div className="flex min-w-0 items-start gap-2.5">
                  <TypeIcon contentType={a.contentType} />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-ink" title={a.fileName}>{a.fileName}</div>
                    {a.note ? <div className="line-clamp-2 text-[12px] text-ink-3">{a.note}</div> : null}
                    {!all ? <div className="truncate font-mono text-[10.5px] text-ink-4" title={a.storagePath}>{a.storagePath}</div> : null}
                  </div>
                </div>
                {all ? <div className="min-w-0">{owner(a) ?? <span className="text-ink-4">—</span>}</div> : null}
                {all ? (
                  <div className="min-w-0 truncate text-[12.5px] text-ink-2" title={a.projectName ?? undefined}>
                    {a.projectCode ? `${a.projectCode} · ${a.projectName ?? ''}` : <span className="text-ink-4">No project</span>}
                  </div>
                ) : null}
                <div className="text-[12.5px] tabular-nums text-ink-2">{formatBytes(a.sizeBytes)}</div>
                <div className="min-w-0 text-[12px] text-ink-2">
                  <div className="tabular-nums">{dateTime12(a.uploadedAt)}</div>
                  {a.uploadedByName ? <div className="truncate text-ink-3">by {a.uploadedByName}</div> : null}
                </div>
                <div className="flex items-center gap-1.5 md:justify-end">
                  {isInline(a.contentType) ? (
                    <button type="button" onClick={() => setPreview(a)} className="h-8 cursor-pointer rounded-[6px] border border-line-strong bg-surface px-2.5 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      Open
                    </button>
                  ) : null}
                  {onThisPc ? (
                    <button
                      type="button"
                      onClick={() =>
                        attachmentsApi.reveal(a.id).catch((e) => toast.error('Could not open the folder', e instanceof ApiRequestError ? e.message : undefined))
                      }
                      className="h-8 cursor-pointer rounded-[6px] border border-line-strong bg-surface px-2.5 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      Show in folder
                    </button>
                  ) : null}
                  <a href={attachmentsApi.fileUrl(a.id, true)} className="inline-flex h-8 items-center rounded-[6px] border border-line-strong bg-surface px-2.5 text-[12.5px] font-semibold text-ink-2 no-underline hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                    Download
                  </a>
                  {a.canDelete ? (
                    <button type="button" aria-label={`Delete ${a.fileName}`} title="Delete" onClick={() => { setRemoveError(null); setRemoving(a); }} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[6px] border border-line-strong bg-surface text-ink-3 hover:bg-surface-sunken hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      <IconTrash size={15} aria-hidden />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {data && data.total > pageSize ? (
        <Pagination
          page={page}
          totalPages={totalPagesOf(data.total, pageSize)}
          total={data.total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          label="files"
        />
      ) : null}

      {preview ? <Preview a={preview} onClose={() => setPreview(null)} /> : null}
      {removing ? (
        <ConfirmDialog
          title="Delete this attachment?"
          body={`“${removing.fileName}” will be removed from the Attachments folder and from this ${removing.lotId ? 'lot' : 'project'}. This cannot be undone.`}
          confirmLabel="Delete"
          pending={remove.isPending}
          error={removeError}
          onConfirm={() => remove.mutate(removing.id)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </div>
  );
}
