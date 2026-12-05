/**
 * Domain vocabulary for the Sarangpur Archive Program.
 *
 * Every string literal here comes from the developer brief. Keep this file as the
 * single source of truth — the Mongoose schemas, the Zod response contracts and the
 * UI all derive their unions from these arrays, so adding a stage or a discard reason
 * is a one-line change that the type checker then propagates.
 */

/** The eight stages a lot moves through, in pipeline order. */
export const STAGES = [
  'intake',
  'metadata', // shown as "Data entry"
  'decision',
  'scanning', // shown as "Digitalization"
  'mls_tag',
  'storage',
  'returned',
  'discarded',
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  intake: 'Intake',
  metadata: 'Data entry',
  decision: 'Decision',
  scanning: 'Digitalization',
  mls_tag: 'MLS tag',
  storage: 'Storage',
  returned: 'Returned',
  discarded: 'Discarded',
};

/**
 * The stages of a Documents (letters) lot. They replace the usual pipeline for that format: a letters lot starts at
 * "Scan & storage" and moves one step at a time to "Final edit". Their labels come from the Stages list like the others.
 */
export const DOC_STAGES = ['doc_scan', 'doc_rewrite', 'doc_type', 'doc_recheck', 'doc_topics', 'doc_final'] as const;
export type DocStage = (typeof DOC_STAGES)[number];

export const DOC_STAGE_LABELS: Record<DocStage, string> = {
  doc_scan: 'Scan & storage',
  doc_rewrite: 'Rewrite',
  doc_type: 'Type',
  doc_recheck: 'Recheck',
  doc_topics: 'Topics',
  doc_final: 'Final edit',
};

export const isDocStage = (s: string): s is DocStage => (DOC_STAGES as readonly string[]).includes(s);

/** The stage after / before this one in the letters cycle (null at either end). */
export function stepDocStage(stage: string, direction: 'next' | 'back'): DocStage | null {
  const i = (DOC_STAGES as readonly string[]).indexOf(stage);
  if (i < 0) return null;
  return DOC_STAGES[direction === 'next' ? i + 1 : i - 1] ?? null;
}

/** The stage one letter is at (kept in the item's `attrs.docStage`; a letter without one is at "Scan & storage"). */
export function docStageOf(attrs: Record<string, unknown> | null | undefined): DocStage {
  const s = attrs?.docStage;
  return typeof s === 'string' && isDocStage(s) ? s : 'doc_scan';
}

/** A lot's stage = its least advanced letter (an empty lot sits at "Scan & storage"). */
export function lotDocStage(stages: readonly DocStage[]): DocStage {
  if (stages.length === 0) return 'doc_scan';
  return DOC_STAGES[Math.min(...stages.map((s) => DOC_STAGES.indexOf(s)))]!;
}

/** A letter that has no code yet is stored under a placeholder; the real code is the scanned file's name. */
export const PENDING_CODE_PREFIX = 'PENDING-';
export const isPendingCode = (code: string): boolean => code.startsWith(PENDING_CODE_PREFIX);

/**
 * Stages where the lot is still being worked on. A lot sitting in one of these is
 * occupying somebody's queue right now, so the board counts current occupancy.
 */
export const IN_FLIGHT_STAGES: Stage[] = [
  'intake',
  'metadata',
  'decision',
  'scanning',
  'mls_tag',
];

/**
 * Terminal stages. A lot that reaches one of these is finished, so counting current
 * occupancy would be meaningless — after a few years `storage` would hold almost every
 * lot in the archive. The board instead counts how many *entered* the stage inside the
 * reporting window, which is what an operations board is actually asking.
 */
export const TERMINAL_STAGES: Stage[] = ['storage', 'returned', 'discarded'];

/** The eight columns drawn on the pipeline board, in order. */
export const BOARD_STAGES: Stage[] = [...IN_FLIGHT_STAGES, ...TERMINAL_STAGES];

export const DECISIONS = ['pending', 'archive', 'return', 'discard'] as const;
export type Decision = (typeof DECISIONS)[number];

export const DECISION_LABELS: Record<Decision, string> = {
  pending: 'Pending',
  archive: 'Archive',
  return: 'Return',
  discard: 'Discard',
};

export const FORMATS = ['photo', 'video', 'audio', 'documents', 'prasadi'] as const;
export type Format = (typeof FORMATS)[number];

export const FORMAT_LABELS: Record<Format, string> = {
  photo: 'Photo',
  video: 'Video',
  audio: 'Audio',
  documents: 'Documents',
  prasadi: 'Prasadi',
};

/** `both` = the media exists as a physical item AND as a digital copy ("Physical + Digital"). */
export const DATA_TYPES = ['physical', 'digital', 'both'] as const;
export type DataType = (typeof DATA_TYPES)[number];

export const DATA_TYPE_LABELS: Record<DataType, string> = {
  physical: 'Physical',
  digital: 'Digital',
  both: 'Physical + Digital',
};

export const dataTypeLabel = (value: string): string => DATA_TYPE_LABELS[value as DataType] ?? value;

/**
 * Data types a filter on `value` should match. "Physical" also matches "Physical + Digital"
 * (it IS physical), and likewise "Digital"; "both" matches only itself.
 */
export function dataTypesMatching(value: string): string[] {
  return value === 'physical' || value === 'digital' ? [value, 'both'] : [value];
}

export const SCAN_STATUSES = ['pending', 'in_progress', 'scanned', 'cannot_scan'] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];

export const RETURN_FORMATS = ['physical', 'digital', 'both', 'none'] as const;
export type ReturnFormat = (typeof RETURN_FORMATS)[number];

export const RETURN_STATUSES = ['not_requested', 'pending', 'in_progress', 'returned'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const ROLES = ['volunteer', 'reviewer', 'lead_reviewer', 'admin', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  volunteer: 'Volunteer',
  reviewer: 'Reviewer',
  lead_reviewer: 'Lead Reviewer',
  admin: 'Admin',
  viewer: 'Viewer',
};

export const OVERRIDE_STATUSES = ['none', 'requested', 'approved', 'rejected'] as const;
export type OverrideStatus = (typeof OVERRIDE_STATUSES)[number];

export const DISCARD_REASONS = [
  'duplicate',
  'not_scannable',
  'not_significant',
  'condition_too_poor',
  'other',
] as const;
export type DiscardReason = (typeof DISCARD_REASONS)[number];

export const NOT_DIGITIZED_REASONS = [
  'duplicate_in_mls',
  'condition_too_poor',
  'not_significant',
  'other',
] as const;
export type NotDigitizedReason = (typeof NOT_DIGITIZED_REASONS)[number];

export const NOT_DIGITIZED_REASON_LABELS: Record<NotDigitizedReason, string> = {
  duplicate_in_mls: 'Duplicate of an item already in MLS',
  condition_too_poor: 'Condition too poor to scan',
  not_significant: 'Not historically significant',
  other: 'Other, recorded at intake',
};

/** Activity log event kinds. `severity` decides the dot colour in the feed. */
export const ACTIVITY_KINDS = [
  'intake_created',
  'intake_updated',
  'submitted_for_decision',
  'decision_recorded',
  'override_requested',
  'override_approved',
  'override_rejected',
  'code_issued',
  'scan_started',
  'scan_completed',
  'folder_path_recorded',
  'mls_duplicate_flagged',
  'mls_tagged',
  'return_recorded',
  'return_completed',
  'reconciliation_mismatch',
  'duplicate_resolved',
  'discard_confirmed',
  'discard_reversed',
  'project_created',
  'project_updated',
  'project_lot_added',
  'project_lot_removed',
  'item_created',
  'lot_assigned',
  'items_updated',
  'item_code_changed',
  'item_duplicate_marked',
  'items_reordered',
  'items_imported',
  'prasadi_checked',
  'columns_changed',
  'task_created',
  'task_updated',
  'task_reassigned',
  'task_status_changed',
  'task_comment_added',
  'task_checklist_updated',
  'project_image_added',
  'project_image_updated',
  'project_image_replaced',
  'project_image_deleted',
  'lot_image_added',
  'lot_image_deleted',
  'item_status_changed',
  'document_stage_changed',
  'attachment_added',
  'attachment_removed',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type Severity = 'neutral' | 'info' | 'good' | 'warning' | 'critical';

export const ACTIVITY_SEVERITY: Record<ActivityKind, Severity> = {
  intake_created: 'neutral',
  intake_updated: 'neutral',
  submitted_for_decision: 'info',
  decision_recorded: 'good',
  override_requested: 'warning',
  override_approved: 'good',
  override_rejected: 'neutral',
  code_issued: 'info',
  scan_started: 'neutral',
  scan_completed: 'good',
  folder_path_recorded: 'info',
  mls_duplicate_flagged: 'critical',
  mls_tagged: 'good',
  return_recorded: 'neutral',
  return_completed: 'good',
  reconciliation_mismatch: 'warning',
  duplicate_resolved: 'info',
  discard_confirmed: 'critical',
  discard_reversed: 'warning',
  project_created: 'info',
  project_updated: 'neutral',
  project_lot_added: 'info',
  project_lot_removed: 'warning',
  item_created: 'neutral',
  lot_assigned: 'info',
  items_updated: 'neutral',
  item_code_changed: 'info',
  item_duplicate_marked: 'warning',
  items_reordered: 'neutral',
  items_imported: 'info',
  prasadi_checked: 'info',
  columns_changed: 'neutral',
  task_created: 'info',
  task_updated: 'neutral',
  task_reassigned: 'info',
  task_status_changed: 'neutral',
  task_comment_added: 'neutral',
  task_checklist_updated: 'neutral',
  project_image_added: 'info',
  project_image_updated: 'neutral',
  project_image_replaced: 'neutral',
  project_image_deleted: 'warning',
  lot_image_added: 'info',
  lot_image_deleted: 'warning',
  item_status_changed: 'warning',
  document_stage_changed: 'info',
  attachment_added: 'info',
  attachment_removed: 'warning',
};

/**
 * Naming-code origin sources. Per the brief, Print format with no Mandir origin uses OTH.
 */
export const ORIGIN_SOURCES = ['MUM', 'AHM', 'SAR', 'OTH'] as const;
export type OriginSource = (typeof ORIGIN_SOURCES)[number];

export const ORIGIN_LABELS: Record<OriginSource, string> = {
  MUM: 'Mumbai Mandir',
  AHM: 'Ahmedabad Mandir',
  SAR: 'Sarangpur Mandir',
  OTH: 'No Mandir origin',
};

/** Format prefixes used in the naming code, e.g. NEG-MUM-014. */
export const CODE_PREFIXES = ['NEG', 'PRT', 'SLD', 'VHS', 'AUD', 'DIG'] as const;
export type CodePrefix = (typeof CODE_PREFIXES)[number];

/* -------------------------------------------------------------------- tasks */

/** Daily-work task lifecycle. `cancelled` is admin-only; everything else the assignee drives. */
export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
  cancelled: 'Cancelled',
};

/** Statuses that still count as work to do (overdue / due-today / upcoming buckets). */
export const TASK_OPEN_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'blocked'];

/** Dot colour for the status Badge — never the only signal, the label always renders. */
export const TASK_STATUS_SEVERITY: Record<TaskStatus, Severity> = {
  todo: 'neutral',
  in_progress: 'info',
  blocked: 'critical',
  done: 'good',
  cancelled: 'neutral',
};

export const TASK_PRIORITIES = ['urgent', 'normal', 'low'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: 'Urgent',
  normal: 'Normal',
  low: 'Low',
};

export const TASK_PRIORITY_SEVERITY: Record<TaskPriority, Severity> = {
  urgent: 'critical',
  normal: 'neutral',
  low: 'neutral',
};

/** Notification kinds raised by task events (see models/Notification.ts). */
export const NOTIFICATION_KINDS = [
  'task_assigned',
  'task_reassigned',
  'task_removed',
  'task_comment',
  'task_blocked',
  'task_done',
  'task_status',
  'task_cancelled',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/**
 * The verb a lot assigned to someone asks of them at each in-flight stage. Used for the
 * read-only derived rows in Today's tasks. Stages are an open vocabulary (admin list),
 * so callers fall back to `WORK_ON_LOT_VERB` for a key not listed here.
 */
export const STAGE_ACTION_LABELS: Record<string, string> = {
  intake: 'Finish intake',
  metadata: 'Do data entry',
  decision: 'Decide',
  scanning: 'Digitalize',
  mls_tag: 'Tag',
};
export const WORK_ON_LOT_VERB = 'Work on';
