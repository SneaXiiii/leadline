// Domain services, permissions, the activity service, the outbox and provider interfaces.
// Imports only @leadline/db: never Next.js, React or a module (enforced by dependency-cruiser).
export { checkEnv, loadServerEnv, serverEnvSchema, type EnvCheck, type ServerEnv } from "./env.ts";
export {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  toErrorResponse,
  ValidationError,
  type AppErrorCode,
  type ErrorResponse,
  type ValidationIssue,
} from "./errors.ts";
export { createLogger, type Logger, type LogLevel } from "./logger.ts";
export { scrubText } from "./redact.ts";
export { findMember, type Member } from "./workspaces/membership.ts";
export { listAllMembers, type DirectoryEntry } from "./workspaces/directory.ts";
export { recordAudit, type AuditEntry } from "./audit/record.ts";
export type { AuthAdmin } from "./providers/auth-admin.ts";
export { isFirstRun, setUpFirstWorkspace } from "./workspaces/setup.ts";
export {
  acceptInvitation,
  listInvitationsForUser,
  type InvitationForUser,
} from "./members/accept.ts";
export {
  changeRole,
  setManager,
  INVITATION_DAYS,
  inviteMember,
  listInvitations,
  listTeam,
  revokeInvitation,
  type OpenInvitation,
  type TeamMember,
} from "./members/team.ts";
export { ACTIONS, assertCan, can, type Action } from "./permissions/permissions.ts";
export {
  cleanEmail,
  cleanPhone,
  countryOptions,
  parseCountry,
  type Cleaned,
  type PhoneContext,
} from "./normalize/contact-points.ts";
export {
  emailFields,
  phoneFields,
  type EmailFields,
  type PhoneFields,
} from "./normalize/record-fields.ts";
export * from "./records/index.ts";
export {
  listFilterOptions,
  listRecords,
  type ListFilterOptions,
  type ListPage,
  type ListRow,
} from "./lists/list.ts";
export {
  cleanViewQuery,
  deleteView,
  listSavedViews,
  saveView,
  type SavedView,
} from "./views/saved-views.ts";
export {
  archiveFieldDefinition,
  checkCustomFields,
  createFieldDefinition,
  fieldDefinitionsFor,
  listFieldDefinitions,
  updateFieldDefinition,
  type FieldDefinitionView,
} from "./custom-fields/definitions.ts";
export {
  addSetting,
  archivePipeline,
  archiveSetting,
  createPipeline,
  getWorkflowSettings,
  moveSetting,
  renamePipeline,
  updateSetting,
  type SettingItem,
  type WorkflowSettings,
} from "./settings/workflow.ts";
export { FakeClock, systemClock, type Clock } from "./providers/clock.ts";
export {
  linksFor,
  logActivity,
  writeOutboxEvent,
  type ActivityDeps,
  type OutboxEvent,
  type RecordLinks,
} from "./timeline/log-activity.ts";
export { listTimeline, type TimelineEntry, type TimelinePage } from "./timeline/timeline.ts";
export { MemoryFileStore, type FileStore } from "./providers/file-store.ts";
export {
  addAttachment,
  attachmentUpload,
  attachmentUrl,
  MAX_ATTACHMENT_BYTES,
  SIGNED_URL_SECONDS,
  type AttachmentView,
} from "./timeline/attachments.ts";
export {
  ACCEPTED_EXTENSIONS,
  detectFileType,
  extensionOf,
  type DetectedType,
} from "./timeline/file-type.ts";
export {
  addTranscript,
  getTranscript,
  MAX_TRANSCRIPT_BYTES,
  transcriptUpload,
  type TranscriptView,
} from "./timeline/transcripts.ts";
export { transcriptText, TRANSCRIPT_FORMATS } from "./timeline/transcript-text.ts";
export {
  cancelTask,
  completeTask,
  createTask,
  listRecordTasks,
  listTasks,
  reopenTask,
  rescheduleTask,
  type TaskDeps,
  type TaskItem,
} from "./tasks/tasks.ts";
export { dayBounds, instantToZoned, isTimeZone, zonedToInstant } from "./tasks/zoned-time.ts";
export {
  searchEverything,
  type RecordHit,
  type SearchResults,
  type TextHit,
} from "./search/search.ts";
export { getDashboard, type Dashboard } from "./home/dashboard.ts";
export {
  getReports,
  weekSoFar,
  type DealStageCount,
  type PersonActivity,
  type PipelineReport,
  type Reports,
} from "./reports/reports.ts";
export { listRecentlyViewed, noteRecordView, type RecentRecord } from "./home/recent.ts";
export {
  HISTORY_LIMIT,
  recordHistory,
  undoChange,
  type HistoryChange,
  type HistoryEntry,
  type RecordHistory,
} from "./history/history.ts";
export {
  claimFor,
  CLAIM_IDLE_MS,
  nextLead,
  releaseClaim,
  type Claim,
  type QueueDeps,
} from "./queue/claims.ts";
export {
  listTabs,
  parseCsv,
  parseSheet,
  parseXlsx,
  type SheetRow,
  type SheetTab,
  type SheetTable,
} from "./import/parse.ts";
export {
  fetchGoogleSheet,
  parseSheetLink,
  sheetCsvUrl,
  type SheetLink,
} from "./import/google-sheets.ts";
export {
  fetchHttpClient,
  ReplayHttpClient,
  type HttpClient,
  type RecordedResponse,
} from "./providers/http.ts";
export {
  chooseImportTab,
  getImport,
  importGoogleSheet,
  sheetFileType,
  uploadImport,
  type ImportSummary,
} from "./import/imports.ts";
export {
  importMappingSuggestion,
  saveImportMapping,
  type MappingSuggestion,
} from "./import/mapping.ts";
export { checkImport, queueImport, runImport, runQueuedImport } from "./import/run.ts";
export { undoImport, type UndoResult } from "./import/undo.ts";
export { assignRecords } from "./records/assign.ts";
export { exportList, neutralizeCell, type ExportFile } from "./export/export.ts";
export {
  findDuplicates,
  mergeRecords,
  type DuplicateGroup,
  type DuplicateRecord,
  type MergeResult,
} from "./duplicates/duplicates.ts";
export { IMPORT_JOB, MemoryJobQueue, type ImportJobData, type JobQueue } from "./providers/jobs.ts";
export { listImportRows, type ImportRowView, type ImportRowsPage } from "./import/review.ts";
export type { ImportValues, RowProblem } from "./import/rows.ts";
export {
  checkMapping,
  guessMapping,
  headersKey,
  importFields,
  type ImportField,
} from "./import/columns.ts";
export { MAX_IMPORT_BYTES } from "./schemas/imports.ts";
