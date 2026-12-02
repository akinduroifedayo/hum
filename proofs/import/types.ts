export type SourceFormat = 'hum_csv' | 'maintainx' | 'upkeep';

export type AssetState = 'In service' | 'Out of service' | 'In storage' | 'Retired';
export type Criticality = 'A' | 'B' | 'C' | 'D';

export type WorkType =
  | 'Breakdown'
  | 'Corrective'
  | 'Preventive'
  | 'Inspection'
  | 'Safety'
  | 'Improvement';

export type WorkOrderStatus =
  | 'Requested'
  | 'Approved'
  | 'Planned'
  | 'Scheduled'
  | 'In progress'
  | 'On hold'
  | 'Complete'
  | 'Closed'
  | 'Cancelled';

export type PmMode = 'fixed' | 'floating';
export type PmTriggerKind = 'time' | 'meter' | 'whichever_first';
export type PmImportStatus = 'active' | 'paused_for_review';

export type MovementDirection =
  | 'receipt'
  | 'issue'
  | 'return'
  | 'adjustment'
  | 'opening_balance';

export type EntityKind =
  | 'site'
  | 'location'
  | 'asset'
  | 'part'
  | 'stock_bin'
  | 'pm'
  | 'work_order'
  | 'part_movement'
  | 'purchase_order'
  | 'photo'
  | 'recording';

export interface Site {
  id: string;
  name: string;
  timeZone: string;
  currency: string;
}

export interface LocationRecord {
  id: string;
  siteId: string;
  parentLocationId: string | null;
  name: string;
  markedUndone: boolean;
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface AssetRecord {
  id: string;
  siteId: string;
  locationId: string | null;
  parentAssetId: string | null;
  name: string;
  assetType: string;
  state: AssetState;
  criticality: Criticality | null;
  barcode: string | null;
  serialNumber: string | null;
  description: string | null;
  customFields: Record<string, string>;
  markedUndone: boolean;
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface PartRecord {
  id: string;
  siteId: string;
  name: string;
  sku: string | null;
  preferredVendor: string | null;
  unitCostCents: number;
  minQty: number;
  maxQty: number;
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface StockBinRecord {
  id: string;
  siteId: string;
  partId: string;
  storeroom: string;
  bin: string;
  onHand: number;
  reserved: number;
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface PmScheduleRecord {
  id: string;
  siteId: string;
  assetId: string | null;
  locationId: string | null;
  name: string;
  mode: PmMode;
  triggerKind: PmTriggerKind;
  timeIntervalDays: number | null;
  timeLeadDays: number | null;
  meterInterval: number | null;
  meterLeadShare: number | null;
  status: PmImportStatus;
  timeZone: string;
  markedUndone: boolean;
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface WorkOrderRecord {
  id: string;
  siteId: string;
  assetId: string | null;
  locationId: string | null;
  parentWorkOrderId: string | null;
  pmId: string | null;
  title: string;
  workType: WorkType;
  status: WorkOrderStatus;
  priority: 1 | 2 | 3 | 4;
  problem: string | null;
  cause: string | null;
  remedy: string | null;
  timeWorkedMinutes: number | null;
  statusDates: Partial<Record<WorkOrderStatus, string>>;
  isHistoricalImport: boolean;
  markedUndone: boolean;
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface PartMovementRecord {
  id: string;
  siteId: string;
  partId: string;
  stockBinId: string | null;
  workOrderId: string | null;
  assetId: string | null;
  direction: MovementDirection;
  quantity: number;
  unitCostCents: number;
  occurredAt: string;
  reason: string | null;
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface PurchaseOrderLine {
  lineNumber: number;
  partId: string | null;
  description: string;
  quantity: number;
  unitCostCents: number;
}

export interface PurchaseOrderRecord {
  id: string;
  siteId: string;
  orderNumber: string;
  vendor: string;
  status: 'Draft' | 'Approved' | 'Ordered' | 'Partially received' | 'Received' | 'Cancelled';
  lines: PurchaseOrderLine[];
  externalSource: SourceFormat | null;
  externalId: string | null;
}

export interface PhotoAttachmentRecord {
  id: string;
  siteId: string;
  workOrderId: string | null;
  assetId: string | null;
  fileName: string;
  contentSha256: string;
  contentBase64: string;
}

export interface VoiceRecordingRecord {
  id: string;
  siteId: string;
  workOrderId: string;
  speakerName: string;
  transcript: string;
  language: string;
  retentionDays: number;
  deletedAt: string | null;
  contentSha256: string | null;
  contentBase64: string | null;
}

export interface AuditEntry {
  id: string;
  siteId: string;
  entityKind: EntityKind | 'import_batch' | 'system';
  entityId: string;
  action: string;
  actor: string;
  occurredAt: string;
  before: unknown;
  after: unknown;
}

export interface ImportBatchRecord {
  id: string;
  siteId: string;
  format: SourceFormat;
  committedAt: string;
  actor: string;
  undoneAt: string | null;
  createdIds: Record<EntityKind, string[]>;
  retainedUndoneIds: Array<{
    entityKind: EntityKind;
    id: string;
    reason: string;
  }>;
}

export interface ImportError {
  file: string;
  rowNumber: number;
  externalId: string | null;
  code: string;
  field: string | null;
  message: string;
}

export interface ImportWarning {
  file: string;
  rowNumber: number;
  externalId: string | null;
  code: string;
  message: string;
}

/**
 * Per-file record-level reconciliation (Import rule 1:
 * "Reconciliation is by record, not by file line: several lines that describe
 * one purchase order count as one.")
 */
export interface FileRecordAccounting {
  file: string;
  entityKind: EntityKind;
  sourceFileLines: number;
  sourceRecords: number;
  created: number;
  restoredFromUndone: number;
  skippedDuplicate: number;
  errored: number;
  reconciles: boolean;
}

export interface ImportReconciliation {
  totalSourceFileLines: number;
  totalSourceRecords: number;
  totalCreated: number;
  totalRestoredFromUndone: number;
  totalSkippedDuplicate: number;
  totalErrored: number;
  /** True iff for every file: sourceRecords === created + restoredFromUndone + skippedDuplicate + errored */
  allFilesReconcile: boolean;
  files: FileRecordAccounting[];
  derivedCounts: {
    openingBalanceMovementsCreated: number;
    stockBinsCreatedFromInlineParts: number;
  };
}

export interface ImportFileSet {
  format: SourceFormat;
  siteId: string;
  files: Partial<Record<string, string>>;
}

export interface PlannedOperation {
  file: string;
  rowNumber: number;
  entityKind: EntityKind;
  action: 'create' | 'restore_undone';
  record: unknown;
}

export interface ImportPreview {
  previewId: string;
  format: SourceFormat;
  siteId: string;
  canCommit: boolean;
  blockReason: string | null;
  errors: ImportError[];
  warnings: ImportWarning[];
  reconciliation: ImportReconciliation;
  plannedOperations: PlannedOperation[];
}

export interface ImportCommitResult {
  committed: boolean;
  batchId: string | null;
  reason: string | null;
  reconciliation: ImportReconciliation;
  errors: ImportError[];
  warnings: ImportWarning[];
}

export interface UndoBlocker {
  importedEntityKind: EntityKind;
  importedEntityId: string;
  dependentEntityKind: EntityKind;
  dependentEntityId: string;
  reason: string;
}

export interface UndoResult {
  undone: boolean;
  batchId: string;
  reason: string | null;
  removedCount: number;
  retainedUndoneCount: number;
  blockers: UndoBlocker[];
}

export interface FullExportManifest {
  formatVersion: 'hum-full-export/v1';
  exportedAt: string;
  exportedBy: string;
  counts: Record<EntityKind | 'audit_trail' | 'import_batches', number>;
  payloadSha256: string;
}

export interface FullExportPayload {
  sites: Site[];
  locations: LocationRecord[];
  assets: AssetRecord[];
  parts: PartRecord[];
  stockBins: StockBinRecord[];
  pms: PmScheduleRecord[];
  workOrders: WorkOrderRecord[];
  partMovements: PartMovementRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  photos: PhotoAttachmentRecord[];
  recordings: VoiceRecordingRecord[];
  auditTrail: AuditEntry[];
  importBatches: ImportBatchRecord[];
}

export interface FullExportBundle {
  manifest: FullExportManifest;
  payload: FullExportPayload;
}

export interface RestoreResult {
  restored: boolean;
  reason: string | null;
  manifestVerified: boolean;
  photoChecksumsVerified: number;
  photoChecksumsFailed: number;
  recordingChecksumsVerified: number;
  recordingChecksumsFailed: number;
  deletedRecordingsRestoredAsDeleted: number;
  restoredCounts: Record<EntityKind | 'audit_trail' | 'import_batches', number>;
}

export interface ParityMismatch {
  collection: string;
  id: string;
  detail: string;
}

export interface ParityReport {
  exactMatch: boolean;
  checkedRecords: number;
  checkedLinks: number;
  brokenLinks: number;
  mismatches: ParityMismatch[];
}
