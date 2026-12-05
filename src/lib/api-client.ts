import { z, type ZodType } from 'zod';
import {
  prasadiPreviewResponseSchema,
  prasadiStartResponseSchema,
  prasadiStatusResponseSchema,
  uploadFillResponseSchema,
  uploadItemsResponseSchema,
  uploadPrepareResponseSchema,
  type UploadFillBody,
  type UploadFillResponse,
  type UploadItemsResponse,
  type UploadPartBody,
  type UploadPrepareResponse,
  type UploadSource,
  type PrasadiImportBody,
  type PrasadiPreviewResponse,
  type PrasadiStartResponse,
  type PrasadiStatusResponse,
} from '@/types/import';
import {
  activityResponseSchema,
  alertsResponseSchema,
  blocksResponseSchema,
  summaryResponseSchema,
  type ActivityResponse,
  type AlertsResponse,
  type BlocksResponse,
  type SummaryResponse,
} from '@/types/dashboard';
import {
  listDeleteResponseSchema,
  listResponseSchema,
  listsResponseSchema,
  meResponseSchema,
  referenceLookupResponseSchema,
  roleResponseSchema,
  rolesListResponseSchema,
  settingsResponseSchema,
  folderBrowseResponseSchema,
  folderPickResponseSchema,
  folderTestResponseSchema,
  userResponseSchema,
  usersResponseSchema,
  type ListCreateBody,
  type ListDeleteResponse,
  type ListPatchBody,
  type ListResponse,
  type ListsResponse,
  type MeResponse,
  type ReferenceLookupResponse,
  type RoleCreateBody,
  type RolePatchBody,
  type RoleResponse,
  type RolesListResponse,
  type SettingsPatchBody,
  type FolderBrowseResponse,
  type FolderPickBody,
  type FolderPickResponse,
  type FolderTestResponse,
  type SettingsResponse,
  type UserCreateBody,
  type UserPatchBody,
  type UserPickerResponse,
  type UserResponse,
  type UsersResponse,
  userPickerResponseSchema,
} from '@/types/admin';
import {
  decisionResponseSchema,
  lotCreateResponseSchema,
  lotDetailResponseSchema,
  lotListResponseSchema,
  lotMediaLinesResponseSchema,
  lotPickupResponseSchema,
  lotPatchResponseSchema,
  overrideResponseSchema,
  submitResponseSchema,
  type DecisionBody,
  type DecisionResponse,
  type LotCreateBody,
  type LotDetailResponse,
  type LotListResponse,
  type LotMediaLinesBody,
  type LotPickupBody,
  type LotPickupResponse,
  type LotPatchBody,
  type OverrideDecideBody,
  type OverrideRequestBody,
  type OverrideResponse,
  type SubmitResponse,
} from '@/types/lot';
import {
  activityResponseSchema as lotActivityResponseSchema,
  discardResponseSchema,
  duplicateResponseSchema,
  itemsResponseSchema,
  mlsResponseSchema,
  reconcileResponseSchema,
  returnResponseSchema,
  scanResponseSchema,
  type ActivityResponse as LotActivityResponse,
  type DiscardBody,
  type DiscardResponse,
  type DuplicateBody,
  type DuplicateResponse,
  type ItemsResponse,
  type MlsBody,
  type MlsResponse,
  type ReconcileResponse,
  type ReturnBody,
  type ReturnResponse,
  type ScanBody,
  type ScanResponse,
} from '@/types/ops';
import {
  itemDispositionDoneResponseSchema,
  itemStatusResponseSchema,
  type ItemStatusBody,
  type ItemStatusResponse,
  itemDispositionListSchema,
  prasadiCheckListSchema,
  prasadiCheckDoneResponseSchema,
  itemsBulkResponseSchema,
  codeInfoResponseSchema,
  columnsResponseSchema,
  itemDuplicateResponseSchema,
  importResponseSchema,
  itemNumberResponseSchema,
  itemLetterBulkResponseSchema,
  letterCodesResponseSchema,
  itemOrderResponseSchema,
  sheetCodeResponseSchema,
  itemsGridResponseSchema,
  type ItemDispositionDoneBody,
  type ItemDispositionList,
  type PrasadiCheckList,
  type PrasadiCheckDoneBody,
  type ItemsBulkBody,
  type ItemsBulkResponse,
  type CodeInfoResponse,
  type ColumnsBody,
  type ColumnsResponse,
  type ItemDuplicateBody,
  type ItemDuplicateResponse,
  type ImportBody,
  type ImportResponse,
  type ItemNumberBody,
  type ItemLetterBulkBody,
  type LetterCodesBody,
  type LetterCodesResponse,
  type ItemLetterBulkResponse,
  type ItemOrderBody,
  type SheetCodeBody,
  type SheetCodeResponse,
  type ItemsGridResponse,
} from '@/types/items';
import {
  historyActionResponseSchema,
  historyChangeDetailSchema,
  historyItemResponseSchema,
  historyViewResponseSchema,
  historyListResponseSchema,
  historyPreviewSchema,
  type HistoryActionBody,
  type HistoryActionResponse,
  type HistoryChangeDetail,
  type HistoryItemResponse,
  type HistoryListResponse,
  type HistoryPreview,
  type HistoryViewQuery,
  type HistoryViewResponse,
} from '@/types/history';
import {
  masterColumnsResponseSchema,
  masterResponseSchema,
  type MasterColumnsBody,
  type MasterColumnsResponse,
  type MasterResponse,
} from '@/types/master';
import {
  searchResponseSchema,
  type SearchResponse,
} from '@/types/search';
import {
  itemCreateResponseSchema,
  lotProjectsResponseSchema,
  projectAssignResponseSchema,
  projectCreateResponseSchema,
  projectDetailResponseSchema,
  projectListResponseSchema,
  projectUpdateResponseSchema,
  type ItemCreateInput,
  type ItemCreateResponse,
  type LotProjectsResponse,
  type ProjectAssignResponse,
  type ProjectCreateInput,
  type ProjectCreateResponse,
  type ProjectDetailResponse,
  type ProjectListResponse,
  type ProjectUpdateBody,
  type ProjectUpdateResponse,
} from '@/types/project';
import {
  projectImageDeleteResponseSchema,
  projectImageResponseSchema,
  projectImagesResponseSchema,
  type ProjectImagePatchBody,
  type ProjectImageResponse,
  type ProjectImagesResponse,
} from '@/types/project-image';
import {
  todoDeleteResponseSchema,
  todoListResponseSchema,
  todoResponseSchema,
  type TodoCreateBody,
  type TodoListQueryInput,
  type TodoListResponse,
  type TodoPatchBody,
  type TodoResponse,
} from '@/types/todo';
import {
  machineDeleteResponseSchema,
  machineListResponseSchema,
  machineResponseSchema,
  type MachineCreateBody,
  type MachineEventBody,
  type MachineListResponse,
  type MachinePatchBody,
  type MachineResponse,
} from '@/types/machine';
import {
  itemImageResponseSchema,
  itemImagesResponseSchema,
  type ItemImageResponse,
  type ItemImagesResponse,
  lotImageDeleteResponseSchema,
  lotImageResponseSchema,
  lotImagesResponseSchema,
  type LotImageResponse,
  type LotImagesResponse,
} from '@/types/lot-image';
import {
  triageBulkResponseSchema,
  triageItemsResponseSchema,
  type TriageBulkBody,
  type TriageBulkResponse,
  type TriageItemsResponse,
} from '@/types/triage';

import {
  returnRecordResponseSchema,
  returnsResponseSchema,
  type ReturnRecordBody,
  type ReturnRecordResponse,
  type ReturnsResponse,
} from '@/types/returns';
import {
  taskAttachmentResponseSchema,
  taskDetailResponseSchema,
  taskListResponseSchema,
  taskMutationResponseSchema,
  taskPanelResponseSchema,
  type TaskAttachment,
  type TaskChecklistBody,
  type TaskCommentBody,
  type TaskPersonalCreateInput,
  type TaskPersonalUpdateBody,
  type TaskCreateInput,
  type TaskDetailResponse,
  type TaskListResponse,
  type TaskPanelResponse,
  type TaskStatusBody,
  type TaskUpdateBody,
} from '@/types/task';
import {
  notificationListResponseSchema,
  notificationReadResponseSchema,
  type NotificationListResponse,
  type NotificationReadBody,
  type NotificationReadResponse,
} from '@/types/notification';

/**
 * Thrown when a route returns a non-2xx. Carries the server's own message so the UI
 * can show "Cannot reach MongoDB…" rather than a generic failure.
 */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly hint?: string;

  constructor(status: number, message: string, hint?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.hint = hint;
  }
}

async function getJson<T>(path: string, schema: ZodType<T>): Promise<T> {
  const res = await fetch(path, { headers: { accept: 'application/json' } });

  if (!res.ok) {
    let message = `Request failed with ${res.status}`;
    let hint: string | undefined;
    try {
      const body = (await res.json()) as { error?: string; hint?: string };
      if (body.error) message = body.error;
      hint = body.hint;
    } catch {
      /* the body was not JSON — keep the status message */
    }
    throw new ApiRequestError(res.status, message, hint);
  }

  // Parsing on the client too is cheap and turns a backend contract change into a
  // clear error here rather than an undefined deep inside a component.
  return schema.parse(await res.json());
}

/** `?format=x` for format-scoped dashboard reads; '' keeps the global URL. */
function formatQuery(format?: string): string {
  return format ? `?format=${encodeURIComponent(format)}` : '';
}

export const dashboardApi = {
  blocks: () => getJson<BlocksResponse>('/api/dashboard/blocks', blocksResponseSchema),
  summary: (format?: string) =>
    getJson<SummaryResponse>(`/api/dashboard/summary${formatQuery(format)}`, summaryResponseSchema),
  alerts: (format?: string) =>
    getJson<AlertsResponse>(`/api/dashboard/alerts${formatQuery(format)}`, alertsResponseSchema),
  activity: (limit = 8, format?: string) =>
    getJson<ActivityResponse>(
      `/api/dashboard/activity?limit=${limit}${format ? `&format=${encodeURIComponent(format)}` : ''}`,
      activityResponseSchema,
    ),
};

async function sendJson<T>(
  path: string,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  body: unknown,
  schema: ZodType<T>,
): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let message = `Request failed with ${res.status}`;
    try {
      const parsed = (await res.json()) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      /* the body was not JSON — keep the status message */
    }
    throw new ApiRequestError(res.status, message);
  }

  return schema.parse(await res.json());
}

export const adminApi = {
  roles: () => getJson<RolesListResponse>('/api/admin/roles', rolesListResponseSchema),
  createRole: (body: RoleCreateBody) =>
    sendJson<RoleResponse>('/api/admin/roles', 'POST', body, roleResponseSchema),
  patchRole: (key: string, body: RolePatchBody) =>
    sendJson<RoleResponse>(
      `/api/admin/roles/${encodeURIComponent(key)}`,
      'PATCH',
      body,
      roleResponseSchema,
    ),

  lists: () => getJson<ListsResponse>('/api/admin/lists', listsResponseSchema),
  createList: (body: ListCreateBody) =>
    sendJson<ListResponse>('/api/admin/lists', 'POST', body, listResponseSchema),
  patchList: (key: string, body: ListPatchBody) =>
    sendJson<ListResponse>(
      `/api/admin/lists/${encodeURIComponent(key)}`,
      'PATCH',
      body,
      listResponseSchema,
    ),
  deleteList: (key: string) =>
    sendJson<ListDeleteResponse>(
      `/api/admin/lists/${encodeURIComponent(key)}`,
      'DELETE',
      {},
      listDeleteResponseSchema,
    ),

  users: () => getJson<UsersResponse>('/api/users', usersResponseSchema),
  createUser: (body: UserCreateBody) =>
    sendJson<UserResponse>('/api/users', 'POST', body, userResponseSchema),
  patchUser: (id: string, body: UserPatchBody) =>
    sendJson<UserResponse>(`/api/users/${encodeURIComponent(id)}`, 'PATCH', body, userResponseSchema),

  settings: () => getJson<SettingsResponse>('/api/admin/settings', settingsResponseSchema),
  patchSettings: (body: SettingsPatchBody) =>
    sendJson<SettingsResponse>('/api/admin/settings', 'PATCH', body, settingsResponseSchema),
  browseFolder: (path: string) =>
    getJson<FolderBrowseResponse>('/api/admin/storage/browse?path=' + encodeURIComponent(path), folderBrowseResponseSchema),
  pickFolder: (body: FolderPickBody) =>
    sendJson<FolderPickResponse>('/api/admin/storage/pick', 'POST', body, folderPickResponseSchema),
  testPhotoFolder: (path: string) =>
    sendJson<FolderTestResponse>('/api/admin/storage/test', 'POST', { path }, folderTestResponseSchema),
};

export const importApi = {
  pickFolder: (body: FolderPickBody) =>
    sendJson<FolderPickResponse>('/api/import/pick', 'POST', body, folderPickResponseSchema),
  browseFolder: (path: string) =>
    getJson<FolderBrowseResponse>('/api/import/browse?path=' + encodeURIComponent(path), folderBrowseResponseSchema),
  previewPrasadi: (body: PrasadiImportBody) =>
    sendJson<PrasadiPreviewResponse>('/api/import/prasadi/preview', 'POST', body, prasadiPreviewResponseSchema),
  startPrasadi: (body: PrasadiImportBody) =>
    sendJson<PrasadiStartResponse>('/api/import/prasadi/start', 'POST', body, prasadiStartResponseSchema),
  uploadAnalyze: (body: UploadSource) =>
    sendJson<PrasadiPreviewResponse>('/api/import/prasadi/upload/analyze', 'POST', body, prasadiPreviewResponseSchema),
  uploadPrepare: (body: UploadPartBody) =>
    sendJson<UploadPrepareResponse>('/api/import/prasadi/upload/prepare', 'POST', body, uploadPrepareResponseSchema),
  uploadFill: (body: UploadFillBody) =>
    sendJson<UploadFillResponse>('/api/import/prasadi/upload/fill', 'POST', body, uploadFillResponseSchema),
  uploadItems: (body: UploadPartBody) =>
    sendJson<UploadItemsResponse>('/api/import/prasadi/upload/items', 'POST', body, uploadItemsResponseSchema),
  prasadiStatus: (jobId: string) =>
    getJson<PrasadiStatusResponse>('/api/import/prasadi/status?jobId=' + encodeURIComponent(jobId), prasadiStatusResponseSchema),
};

export const referenceApi = {
  lookup: (key: string) =>
    getJson<ReferenceLookupResponse>(
      `/api/reference/${encodeURIComponent(key)}`,
      referenceLookupResponseSchema,
    ),
};

export const usersApi = {
  me: () => getJson<MeResponse>('/api/users/me', meResponseSchema),
  picker: () =>
    getJson<UserPickerResponse>('/api/users/picker', userPickerResponseSchema),
};

export const lotsApi = {
  moveDocStage: (id: string, body: DocStageBody) =>
    sendJson<DocStageResponse>(`/api/lots/${encodeURIComponent(id)}/stage`, 'POST', body, docStageResponseSchema),
  list: (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return getJson<LotListResponse>(`/api/lots${qs ? `?${qs}` : ''}`, lotListResponseSchema);
  },
  create: (body: LotCreateBody) =>
    sendJson<z.output<typeof lotCreateResponseSchema>>(
      '/api/lots',
      'POST',
      body,
      lotCreateResponseSchema,
    ),
  detail: (id: string) =>
    getJson<LotDetailResponse>(
      `/api/lots/${encodeURIComponent(id)}`,
      lotDetailResponseSchema,
    ),
  /** Private Newly arrived / Lots flag for one of the caller's own lots. */
  setPickup: (body: LotPickupBody) =>
    sendJson<LotPickupResponse>('/api/lots/pickup', 'POST', body, lotPickupResponseSchema),
  replaceMediaLines: (id: string, body: LotMediaLinesBody) =>
    sendJson<{ id: string; lotReference: string; quantity: number; version: number }>(
      `/api/lots/${encodeURIComponent(id)}/media-lines`,
      'PUT',
      body,
      lotMediaLinesResponseSchema,
    ),
  patch: (id: string, body: LotPatchBody) =>
    sendJson<{ id: string; lotReference: string; version: number }>(
      `/api/lots/${encodeURIComponent(id)}`,
      'PATCH',
      body,
      lotPatchResponseSchema,
    ),
  submit: (id: string) =>
    sendJson<SubmitResponse>(`/api/lots/${encodeURIComponent(id)}/submit`, 'POST', {}, submitResponseSchema),
  recordDecision: (id: string, body: DecisionBody) =>
    sendJson<DecisionResponse>(
      `/api/lots/${encodeURIComponent(id)}/decision`,
      'POST',
      body,
      decisionResponseSchema,
    ),
  triageItems: (id: string) =>
    getJson<TriageItemsResponse>(
      `/api/lots/${encodeURIComponent(id)}/triage`,
      triageItemsResponseSchema,
    ),
  recordTriage: (id: string, body: TriageBulkBody) =>
    sendJson<TriageBulkResponse>(
      `/api/lots/${encodeURIComponent(id)}/decision/triage`,
      'POST',
      body,
      triageBulkResponseSchema,
    ),  requestOverride: (id: string, body: OverrideRequestBody) =>
    sendJson<OverrideResponse>(
      `/api/lots/${encodeURIComponent(id)}/override`,
      'POST',
      body,
      overrideResponseSchema,
    ),
  decideOverride: (id: string, body: OverrideDecideBody) =>
    sendJson<OverrideResponse>(
      `/api/lots/${encodeURIComponent(id)}/override`,
      'PATCH',
      body,
      overrideResponseSchema,
    ),
  scan: (id: string, body: ScanBody) =>
    sendJson<ScanResponse>(
      `/api/lots/${encodeURIComponent(id)}/scan`,
      'PATCH',
      body,
      scanResponseSchema,
    ),
  reconcile: (id: string) =>
    sendJson<ReconcileResponse>(
      `/api/lots/${encodeURIComponent(id)}/reconcile`,
      'POST',
      {},
      reconcileResponseSchema,
    ),
  tagMls: (id: string, body: MlsBody) =>
    sendJson<MlsResponse>(
      `/api/lots/${encodeURIComponent(id)}/mls`,
      'PATCH',
      body,
      mlsResponseSchema,
    ),
  resolveDuplicate: (id: string, body: DuplicateBody) =>
    sendJson<DuplicateResponse>(
      `/api/lots/${encodeURIComponent(id)}/mls/duplicate`,
      'PATCH',
      body,
      duplicateResponseSchema,
    ),
  manageReturn: (id: string, body: ReturnBody) =>
    sendJson<ReturnResponse>(
      `/api/lots/${encodeURIComponent(id)}/return`,
      'PATCH',
      body,
      returnResponseSchema,
    ),
  confirmDiscard: (id: string, body: DiscardBody) =>
    sendJson<DiscardResponse>(
      `/api/lots/${encodeURIComponent(id)}/discard`,
      'POST',
      body,
      discardResponseSchema,
    ),
  reverseDiscard: (id: string, version: number) =>
    sendJson<DiscardResponse>(
      `/api/lots/${encodeURIComponent(id)}/discard`,
      'DELETE',
      { version },
      discardResponseSchema,
    ),
  items: (id: string, params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return getJson<ItemsResponse>(
      `/api/lots/${encodeURIComponent(id)}/items${qs ? `?${qs}` : ''}`,
      itemsResponseSchema,
    );
  },
  activity: (id: string, page: number, pageSize: number) =>
    getJson<LotActivityResponse>(
      `/api/lots/${encodeURIComponent(id)}/activity?page=${page}&pageSize=${pageSize}`,
      lotActivityResponseSchema,
    ),
  projects: (id: string) =>
    getJson<LotProjectsResponse>(
      `/api/lots/${encodeURIComponent(id)}/projects`,
      lotProjectsResponseSchema,
    ),
  createItem: (id: string, body: ItemCreateInput) =>
    sendJson<ItemCreateResponse>(
      `/api/lots/${encodeURIComponent(id)}/items`,
      'POST',
      body,
      itemCreateResponseSchema,
    ),
};

export const searchApi = {
  global: (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return getJson<SearchResponse>(`/api/search${qs ? `?${qs}` : ''}`, searchResponseSchema);
  },
};

/** `?format=x` keeps a queue read inside its format block; absent = global queue. */
function queueUrl(queue: string, page: number, pageSize: number, format?: string): string {
  return `/api/queues/${queue}?page=${page}&pageSize=${pageSize}${
    format ? `&format=${encodeURIComponent(format)}` : ''
  }`;
}

export const queuesApi = {
  returns: (page: number, pageSize: number, format?: string) =>
    getJson<LotListResponse>(queueUrl('returns', page, pageSize, format), lotListResponseSchema),
  discards: (page: number, pageSize: number, format?: string) =>
    getJson<LotListResponse>(queueUrl('discards', page, pageSize, format), lotListResponseSchema),
};

export const historyApi = {
  list: (lotId: string) =>
    getJson<HistoryListResponse>(`/api/lots/${encodeURIComponent(lotId)}/history`, historyListResponseSchema),
  change: (lotId: string, changeSetId: string) =>
    getJson<HistoryChangeDetail>(
      `/api/lots/${encodeURIComponent(lotId)}/history/changes/${encodeURIComponent(changeSetId)}`,
      historyChangeDetailSchema,
    ),
  preview: (lotId: string, target: { seq?: number; versionId?: string }) => {
    const qs = new URLSearchParams();
    if (target.seq !== undefined) qs.set('seq', String(target.seq));
    if (target.versionId) qs.set('versionId', target.versionId);
    return getJson<HistoryPreview>(`/api/lots/${encodeURIComponent(lotId)}/history/preview?${qs}`, historyPreviewSchema);
  },
  view: (lotId: string, q: HistoryViewQuery) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) qs.set(k, String(v));
    return getJson<HistoryViewResponse>(`/api/lots/${encodeURIComponent(lotId)}/history/view?${qs}`, historyViewResponseSchema);
  },
  item: (lotId: string, q: { itemId?: string; code?: string; path?: string }) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) qs.set(k, v);
    return getJson<HistoryItemResponse>(`/api/lots/${encodeURIComponent(lotId)}/history/item?${qs}`, historyItemResponseSchema);
  },
  act: (lotId: string, body: HistoryActionBody) =>
    sendJson<HistoryActionResponse>(`/api/lots/${encodeURIComponent(lotId)}/history`, 'POST', body, historyActionResponseSchema),
};

export const itemsGridApi = {
  get: (lotId: string) =>
    getJson<ItemsGridResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/grid`, itemsGridResponseSchema),
  update: (lotId: string, body: ItemsBulkBody) =>
    sendJson<ItemsBulkResponse>(
      `/api/lots/${encodeURIComponent(lotId)}/items/grid`,
      'PATCH',
      body,
      itemsBulkResponseSchema,
    ),
  codeInfo: (lotId: string, abbr1: string, abbr2: string) =>
    getJson<CodeInfoResponse>(
      `/api/lots/${encodeURIComponent(lotId)}/items/codes?${new URLSearchParams({ abbr1, abbr2 })}`,
      codeInfoResponseSchema,
    ),
  recodeSheet: (lotId: string, body: SheetCodeBody) =>
    sendJson<SheetCodeResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/codes`, 'PATCH', body, sheetCodeResponseSchema),
  changeStatus: (lotId: string, body: ItemStatusBody) =>
    sendJson<ItemStatusResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/status`, 'POST', body, itemStatusResponseSchema),
  setNumber: (lotId: string, body: ItemNumberBody) =>
    sendJson<{ code: string }>(`/api/lots/${encodeURIComponent(lotId)}/items/code`, 'PATCH', body, itemNumberResponseSchema),
  setLetterCodes: (lotId: string, body: LetterCodesBody) =>
    sendJson<LetterCodesResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/letter-codes`, 'PATCH', body, letterCodesResponseSchema),
  setLetters: (lotId: string, body: ItemLetterBulkBody) =>
    sendJson<ItemLetterBulkResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/code/letter`, 'PATCH', body, itemLetterBulkResponseSchema),
  markDuplicate: (lotId: string, body: ItemDuplicateBody) =>
    sendJson<ItemDuplicateResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/duplicate`, 'POST', body, itemDuplicateResponseSchema),
  reorder: (lotId: string, body: ItemOrderBody) =>
    sendJson<{ updated: number }>(`/api/lots/${encodeURIComponent(lotId)}/items/order`, 'PATCH', body, itemOrderResponseSchema),
  columns: (lotId: string, body: ColumnsBody) =>
    sendJson<ColumnsResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/columns`, 'PATCH', body, columnsResponseSchema),
  importRows: (lotId: string, body: ImportBody) =>
    sendJson<ImportResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/import`, 'POST', body, importResponseSchema),
  dispositions: (kind: 'return' | 'discard', status: 'pending' | 'done', page: number, pageSize: number) =>
    getJson<ItemDispositionList>(
      `/api/queues/item-dispositions?${new URLSearchParams({ kind, status, page: String(page), pageSize: String(pageSize) })}`,
      itemDispositionListSchema,
    ),
  markDone: (body: ItemDispositionDoneBody) =>
    sendJson<{ updated: number }>('/api/items/dispositions', 'POST', body, itemDispositionDoneResponseSchema),
};

export const prasadiChecksApi = {
  due: (page: number, pageSize: number) =>
    getJson<PrasadiCheckList>(
      `/api/queues/prasadi-checks?${new URLSearchParams({ page: String(page), pageSize: String(pageSize) })}`,
      prasadiCheckListSchema,
    ),
  markChecked: (body: PrasadiCheckDoneBody) =>
    sendJson<{ updated: number }>('/api/items/prasadi-checks', 'POST', body, prasadiCheckDoneResponseSchema),
};

import { docStageResponseSchema, type DocStageBody, type DocStageResponse } from '@/types/lot';
import {
  attachmentDeleteResponseSchema,
  attachmentListResponseSchema,
  attachmentUploadResponseSchema,
  type AttachmentDto,
  type AttachmentListResponse,
} from '@/types/attachment';
import { layoutResponseSchema, type LayoutResponse, type LayoutSaveBody } from '@/types/layout';

/** The caller's own saved sheet layouts (column order, pins, widths …), kept on their account. */
export const layoutsApi = {
  get: (scope: string) => getJson<LayoutResponse>(`/api/me/layouts?scope=${encodeURIComponent(scope)}`, layoutResponseSchema),
  save: (body: LayoutSaveBody) => sendJson<LayoutResponse>('/api/me/layouts', 'PUT', body, layoutResponseSchema),
};

export const masterApi = {
  list: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return getJson<MasterResponse>(`/api/items/master?${qs}`, masterResponseSchema);
  },
  columns: () => getJson<MasterColumnsResponse>('/api/items/master/columns', masterColumnsResponseSchema),
  updateColumns: (body: MasterColumnsBody) =>
    sendJson<MasterColumnsResponse>('/api/items/master/columns', 'PATCH', body, masterColumnsResponseSchema),
};

export const projectsApi = {
  list: (page: number, pageSize: number, search?: string, assignee?: string, extra: Record<string, string> = {}) => {
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      ...(search ? { search } : {}),
      ...(assignee ? { assignee } : {}),
      ...extra,
    }).toString();
    return getJson<ProjectListResponse>(`/api/projects?${qs}`, projectListResponseSchema);
  },
  create: (body: ProjectCreateInput) =>
    sendJson<ProjectCreateResponse>('/api/projects', 'POST', body, projectCreateResponseSchema),
  detail: (id: string, lotPage: number, lotPageSize: number) =>
    getJson<ProjectDetailResponse>(
      `/api/projects/${encodeURIComponent(id)}?lotPage=${lotPage}&lotPageSize=${lotPageSize}`,
      projectDetailResponseSchema,
    ),
  update: (id: string, body: ProjectUpdateBody) =>
    sendJson<ProjectUpdateResponse>(
      `/api/projects/${encodeURIComponent(id)}`,
      'PATCH',
      body,
      projectUpdateResponseSchema,
    ),
  assignLot: (projectId: string, lotId: string) =>
    sendJson<ProjectAssignResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/lots`,
      'POST',
      { lotId },
      projectAssignResponseSchema,
    ),
  setAssignee: (lotId: string, assigneeId: string | null) =>
    sendJson<{ lotId: string; assigneeId: string | null; assigneeName: string | null }>(
      `/api/lots/${encodeURIComponent(lotId)}/assignee`,
      'PUT',
      { assigneeId },
      z.object({ lotId: z.string(), assigneeId: z.string().nullable(), assigneeName: z.string().nullable() }),
    ),
  unassignLot: (projectId: string, lotId: string) =>
    sendJson<ProjectAssignResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/lots/${encodeURIComponent(lotId)}`,
      'DELETE',
      {},
      projectAssignResponseSchema,
    ),
};

/** Multipart send (photo upload / replace). The browser sets the boundary header itself. */
async function sendForm<T>(
  path: string,
  method: 'POST' | 'PUT',
  form: FormData,
  schema: ZodType<T>,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method, headers: { accept: 'application/json' }, body: form });
  } catch {
    throw new ApiRequestError(0, 'Network error — check your connection and retry.');
  }
  if (!res.ok) {
    let message = res.status === 413 ? 'That photo is too large to upload.' : `Request failed with ${res.status}`;
    try {
      const parsed = (await res.json()) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      /* the body was not JSON — keep the status message */
    }
    throw new ApiRequestError(res.status, message);
  }
  return schema.parse(await res.json());
}

export const projectImagesApi = {
  list: (projectId: string) =>
    getJson<ProjectImagesResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/images`,
      projectImagesResponseSchema,
    ),
  upload: (projectId: string, form: FormData) =>
    sendForm<ProjectImageResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/images`,
      'POST',
      form,
      projectImageResponseSchema,
    ),
  update: (projectId: string, imageId: string, body: ProjectImagePatchBody) =>
    sendJson<ProjectImageResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/images/${encodeURIComponent(imageId)}`,
      'PATCH',
      body,
      projectImageResponseSchema,
    ),
  replace: (projectId: string, imageId: string, form: FormData) =>
    sendForm<ProjectImageResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/images/${encodeURIComponent(imageId)}`,
      'PUT',
      form,
      projectImageResponseSchema,
    ),
  remove: (projectId: string, imageId: string) =>
    sendJson<{ ok: true }>(
      `/api/projects/${encodeURIComponent(projectId)}/images/${encodeURIComponent(imageId)}`,
      'DELETE',
      {},
      projectImageDeleteResponseSchema,
    ),
};

export const lotImagesApi = {
  list: (lotId: string) =>
    getJson<LotImagesResponse>(`/api/lots/${encodeURIComponent(lotId)}/images`, lotImagesResponseSchema),
  upload: (lotId: string, form: FormData) =>
    sendForm<LotImageResponse>(`/api/lots/${encodeURIComponent(lotId)}/images`, 'POST', form, lotImageResponseSchema),
  remove: (lotId: string, imageId: string) =>
    sendJson<{ ok: true }>(
      `/api/lots/${encodeURIComponent(lotId)}/images/${encodeURIComponent(imageId)}`,
      'DELETE',
      {},
      lotImageDeleteResponseSchema,
    ),
};

export const itemImagesApi = {
  list: (lotId: string, itemId: string) =>
    getJson<ItemImagesResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/${encodeURIComponent(itemId)}/images`, itemImagesResponseSchema),
  upload: (lotId: string, itemId: string, form: FormData) =>
    sendForm<ItemImageResponse>(`/api/lots/${encodeURIComponent(lotId)}/items/${encodeURIComponent(itemId)}/images`, 'POST', form, itemImageResponseSchema),
  makeCover: (lotId: string, itemId: string, imageId: string) =>
    sendJson<ItemImageResponse>(
      `/api/lots/${encodeURIComponent(lotId)}/items/${encodeURIComponent(itemId)}/images/${encodeURIComponent(imageId)}`,
      'PATCH',
      { cover: true },
      itemImageResponseSchema,
    ),
  remove: (lotId: string, itemId: string, imageId: string) =>
    sendJson<{ ok: true }>(
      `/api/lots/${encodeURIComponent(lotId)}/items/${encodeURIComponent(itemId)}/images/${encodeURIComponent(imageId)}`,
      'DELETE',
      {},
      lotImageDeleteResponseSchema,
    ),
};

const qs = (params: Record<string, string>) => {
  const q = new URLSearchParams(params).toString();
  return q ? `?${q}` : '';
};

export const todosApi = {
  list: (query: TodoListQueryInput) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined) q.set(k, String(v));
    return getJson<TodoListResponse>(`/api/todos?${q}`, todoListResponseSchema);
  },
  create: (body: TodoCreateBody) => sendJson<TodoResponse>('/api/todos', 'POST', body, todoResponseSchema),
  update: (id: string, body: TodoPatchBody) =>
    sendJson<TodoResponse>(`/api/todos/${encodeURIComponent(id)}`, 'PATCH', body, todoResponseSchema),
  remove: (id: string) =>
    sendJson<{ ok: true }>(`/api/todos/${encodeURIComponent(id)}`, 'DELETE', {}, todoDeleteResponseSchema),
};

export const machinesApi = {
  list: (params: Record<string, string>) =>
    getJson<MachineListResponse>(`/api/machines${qs(params)}`, machineListResponseSchema),
  detail: (id: string) => getJson<MachineResponse>(`/api/machines/${encodeURIComponent(id)}`, machineResponseSchema),
  create: (body: MachineCreateBody) => sendJson<MachineResponse>('/api/machines', 'POST', body, machineResponseSchema),
  update: (id: string, body: MachinePatchBody) =>
    sendJson<MachineResponse>(`/api/machines/${encodeURIComponent(id)}`, 'PATCH', body, machineResponseSchema),
  event: (id: string, body: MachineEventBody) =>
    sendJson<MachineResponse>(`/api/machines/${encodeURIComponent(id)}/events`, 'POST', body, machineResponseSchema),
  remove: (id: string) =>
    sendJson<{ ok: true }>(`/api/machines/${encodeURIComponent(id)}`, 'DELETE', {}, machineDeleteResponseSchema),
};

export const returnsApi = {
  list: (params: Record<string, string>) =>
    getJson<ReturnsResponse>(`/api/returns${qs(params)}`, returnsResponseSchema),
  record: (body: ReturnRecordBody) =>
    sendJson<ReturnRecordResponse>('/api/returns/record', 'POST', body, returnRecordResponseSchema),
};

export const tasksApi = {
  list: (params: Record<string, string>) =>
    getJson<TaskListResponse>(`/api/tasks${qs(params)}`, taskListResponseSchema),
  panel: (params: Record<string, string>) =>
    getJson<TaskPanelResponse>(`/api/tasks/panel${qs(params)}`, taskPanelResponseSchema),
  detail: (id: string, today: string) =>
    getJson<TaskDetailResponse>(
      `/api/tasks/${encodeURIComponent(id)}${qs({ today })}`,
      taskDetailResponseSchema,
    ),
  create: (body: TaskCreateInput) =>
    sendJson<TaskDetailResponse>('/api/tasks', 'POST', body, taskMutationResponseSchema),
  update: (id: string, body: TaskUpdateBody) =>
    sendJson<TaskDetailResponse>(
      `/api/tasks/${encodeURIComponent(id)}`,
      'PATCH',
      body,
      taskMutationResponseSchema,
    ),
  setStatus: (id: string, body: TaskStatusBody) =>
    sendJson<TaskDetailResponse>(
      `/api/tasks/${encodeURIComponent(id)}/status`,
      'POST',
      body,
      taskMutationResponseSchema,
    ),
  comment: (id: string, body: TaskCommentBody) =>
    sendJson<TaskDetailResponse>(
      `/api/tasks/${encodeURIComponent(id)}/comments`,
      'POST',
      body,
      taskMutationResponseSchema,
    ),
  /** My to-do: private to-dos for the signed-in user. */
  createMine: (body: TaskPersonalCreateInput) =>
    sendJson<TaskDetailResponse>('/api/tasks/mine', 'POST', body, taskMutationResponseSchema),
  updateMine: (id: string, body: TaskPersonalUpdateBody) =>
    sendJson<TaskDetailResponse>(
      `/api/tasks/mine/${encodeURIComponent(id)}`,
      'PATCH',
      body,
      taskMutationResponseSchema,
    ),
  deleteMine: (id: string) =>
    sendJson<{ ok: true }>(`/api/tasks/mine/${encodeURIComponent(id)}`, 'DELETE', {}, z.object({ ok: z.literal(true) })),
  /** Comment images: upload one (multipart), or drop one that was never posted. */
  uploadImage: (id: string, form: FormData) =>
    sendForm<TaskAttachment>(
      `/api/tasks/${encodeURIComponent(id)}/attachments`,
      'POST',
      form,
      taskAttachmentResponseSchema,
    ),
  discardImage: (id: string, publicId: string) =>
    sendJson<{ ok: true }>(
      `/api/tasks/${encodeURIComponent(id)}/attachments`,
      'DELETE',
      { publicId },
      z.object({ ok: z.literal(true) }),
    ),
  setChecklist: (id: string, body: TaskChecklistBody) =>
    sendJson<TaskDetailResponse>(
      `/api/tasks/${encodeURIComponent(id)}/checklist`,
      'PUT',
      body,
      taskMutationResponseSchema,
    ),
};

export const notificationsApi = {
  list: (page = 1, pageSize = 15) =>
    getJson<NotificationListResponse>(
      `/api/notifications${qs({ page: String(page), pageSize: String(pageSize) })}`,
      notificationListResponseSchema,
    ),
  markRead: (body: NotificationReadBody) =>
    sendJson<NotificationReadResponse>(
      '/api/notifications/read',
      'POST',
      body,
      notificationReadResponseSchema,
    ),
};

export const attachmentsApi = {
  list: (params: Record<string, string>) =>
    getJson<AttachmentListResponse>(`/api/attachments${qsOf(params)}`, attachmentListResponseSchema),
  remove: (id: string) =>
    sendJson<{ ok: true }>(`/api/attachments/${encodeURIComponent(id)}`, 'DELETE', {}, attachmentDeleteResponseSchema),
  /** Opens the file's folder on the server's own computer (only works when the app is used on that computer). */
  reveal: (id: string) =>
    sendJson<{ ok: true }>(`/api/attachments/${encodeURIComponent(id)}/reveal`, 'POST', {}, attachmentDeleteResponseSchema),
  /** The file itself, for opening or downloading. */
  fileUrl: (id: string, download = false) => `/api/attachments/${encodeURIComponent(id)}${download ? '?download=1' : ''}`,
  /**
   * Uploads ONE file: the request body is the file (streamed to the server's disk), so a big video works.
   * XMLHttpRequest, not fetch, because only it reports upload progress.
   */
  upload: (
    target: { lot: string } | { project: string },
    file: File,
    opts: { note?: string; onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
  ) =>
    new Promise<AttachmentDto>((resolve, reject) => {
      const params = new URLSearchParams('lot' in target ? { lot: target.lot } : { project: target.project });
      if (opts.note?.trim()) params.set('note', opts.note.trim());
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/attachments?${params.toString()}`);
      xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
      if (file.type) xhr.setRequestHeader('x-file-type', file.type);
      xhr.setRequestHeader('content-type', 'application/octet-stream');
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
      };
      xhr.onerror = () => reject(new ApiRequestError(0, 'The upload could not reach the server. Check your connection and try again.'));
      xhr.onabort = () => reject(new ApiRequestError(0, 'Upload cancelled.'));
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* not JSON */
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          const parsed = attachmentUploadResponseSchema.safeParse(body);
          if (parsed.success) return resolve(parsed.data.attachment);
          return reject(new ApiRequestError(500, 'The server answered in an unexpected way.'));
        }
        reject(new ApiRequestError(xhr.status, (body as { error?: string } | null)?.error ?? `Upload failed with ${xhr.status}`));
      };
      opts.signal?.addEventListener('abort', () => xhr.abort());
      xhr.send(file);
    }),
};

function qsOf(params: Record<string, string>): string {
  const s = new URLSearchParams(params).toString();
  return s ? `?${s}` : '';
}
