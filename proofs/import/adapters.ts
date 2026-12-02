import { parseCsv } from './csv.ts';
import type {
  AssetState,
  Criticality,
  EntityKind,
  ImportFileSet,
  MovementDirection,
  PmMode,
  PmTriggerKind,
  SourceFormat,
  WorkOrderStatus,
  WorkType,
} from './types.ts';

export interface StagedLocation {
  file: string;
  rowNumber: number;
  externalId: string;
  name: string;
  parentExternalId: string | null;
}

export interface StagedAsset {
  file: string;
  rowNumber: number;
  externalId: string;
  name: string;
  locationRef: { kind: 'external_id' | 'name'; value: string } | null;
  parentAssetRef: { kind: 'external_id' | 'name'; value: string } | null;
  assetType: string;
  stateRaw: string;
  criticalityRaw: string;
  barcode: string | null;
  serialNumber: string | null;
  description: string | null;
  customFields: Record<string, string>;
  thumbnailUrl: string | null;
}

export interface StagedPart {
  file: string;
  rowNumber: number;
  externalId: string;
  name: string;
  sku: string | null;
  preferredVendor: string | null;
  unitCostCentsRaw: string;
  minQtyRaw: string;
  maxQtyRaw: string;
  inlineBin: {
    storeroom: string;
    bin: string;
    onHandRaw: string;
  } | null;
}

export interface StagedStockBin {
  file: string;
  rowNumber: number;
  externalId: string;
  partExternalId: string;
  storeroom: string;
  bin: string;
  onHandRaw: string;
}

export interface StagedPm {
  file: string;
  rowNumber: number;
  externalId: string;
  name: string;
  assetExternalId: string | null;
  locationRef: { kind: 'external_id' | 'name'; value: string } | null;
  modeRaw: string;
  triggerKindRaw: string;
  timeIntervalDaysRaw: string;
  timeLeadDaysRaw: string;
  meterIntervalRaw: string;
  meterLeadShareRaw: string;
  timeZone: string;
  sourceNote: string | null;
}

export interface StagedWorkOrder {
  file: string;
  rowNumber: number;
  externalId: string;
  title: string;
  assetExternalId: string | null;
  locationRef: { kind: 'external_id' | 'name'; value: string } | null;
  parentWorkOrderExternalId: string | null;
  pmExternalId: string | null;
  workTypeRaw: string;
  statusRaw: string;
  priorityRaw: string;
  problem: string | null;
  cause: string | null;
  remedy: string | null;
  timeWorkedMinutesRaw: string;
  createdAt: string | null;
  completedAt: string | null;
  derivedPmHint: {
    recurrence: string | null;
    meterCondition: string | null;
  } | null;
}

export interface StagedPartMovement {
  file: string;
  rowNumber: number;
  externalId: string;
  partExternalId: string;
  workOrderExternalId: string | null;
  assetExternalId: string | null;
  directionRaw: string;
  quantityRaw: string;
  unitCostCentsRaw: string;
  occurredAt: string;
  reason: string | null;
}

export interface StagedPurchaseOrderRow {
  file: string;
  rowNumber: number;
  externalId: string;
  orderNumber: string;
  vendor: string;
  statusRaw: string;
  lineNumberRaw: string;
  partExternalId: string | null;
  description: string;
  quantityRaw: string;
  unitCostCentsRaw: string;
}

export interface StagedFileMeta {
  file: string;
  entityKind: EntityKind;
  sourceDataRows: number;
}

export interface NormalizedImportStage {
  format: SourceFormat;
  siteId: string;
  fileMeta: StagedFileMeta[];
  locations: StagedLocation[];
  assets: StagedAsset[];
  parts: StagedPart[];
  stockBins: StagedStockBin[];
  pms: StagedPm[];
  workOrders: StagedWorkOrder[];
  partMovements: StagedPartMovement[];
  purchaseOrderRows: StagedPurchaseOrderRow[];
  parseErrors: Array<{ file: string; message: string }>;
}

function emptyToNull(s: string | undefined): string | null {
  if (s === undefined) return null;
  const trimmed = s.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function dollarsToCentsString(raw: string | undefined): string {
  const s = (raw ?? '').trim().replace(/^\$/, '');
  if (s === '') return '';
  const num = Number(s);
  if (!Number.isFinite(num)) return s; // let validator report invalid number
  return String(Math.round(num * 100));
}

export function normalizeAssetState(raw: string): AssetState | null {
  const key = raw.trim().toLowerCase();
  if (key === '' || key === 'in service' || key === 'online' || key === 'operational' || key === 'active') {
    return 'In service';
  }
  if (key === 'out of service' || key === 'offline' || key === 'down' || key === 'do not track') {
    return 'Out of service';
  }
  if (key === 'in storage' || key === 'storage' || key === 'spare') {
    return 'In storage';
  }
  if (key === 'retired' || key === 'decommissioned' || key === 'archived') {
    return 'Retired';
  }
  return null;
}

export function normalizeCriticality(raw: string): Criticality | null | 'invalid' {
  const key = raw.trim().toUpperCase();
  if (key === '') return null;
  if (key === 'A' || key === 'B' || key === 'C' || key === 'D') return key;
  if (key === 'HIGH' || key === 'CRITICAL') return 'A';
  if (key === 'MEDIUM') return 'B';
  if (key === 'LOW') return 'C';
  return 'invalid';
}

export function normalizeWorkType(raw: string): WorkType | null {
  const key = raw.trim().toLowerCase();
  switch (key) {
    case 'breakdown':
    case 'reactive':
    case 'emergency':
      return 'Breakdown';
    case 'corrective':
    case 'repair':
    case 'general':
      return 'Corrective';
    case 'preventive':
    case 'pm':
    case 'recurring':
      return 'Preventive';
    case 'inspection':
      return 'Inspection';
    case 'safety':
      return 'Safety';
    case 'improvement':
    case 'project':
      return 'Improvement';
    default:
      return null;
  }
}

export function normalizeWorkOrderStatus(raw: string, format: SourceFormat): WorkOrderStatus | null {
  const key = raw.trim().toLowerCase();
  switch (key) {
    case 'requested':
    case 'open':
      return 'Requested';
    case 'approved':
      return 'Approved';
    case 'planned':
      return 'Planned';
    case 'scheduled':
      return 'Scheduled';
    case 'in progress':
    case 'in_progress':
      return 'In progress';
    case 'on hold':
    case 'on_hold':
    case 'paused':
      return 'On hold';
    case 'complete':
      return 'Complete';
    case 'completed':
    case 'done':
      // Import rule 6: work orders already closed in the old system (MaintainX Done / UpKeep Completed)
      // come in as Closed and marked imported.
      return format === 'hum_csv' ? 'Complete' : 'Closed';
    case 'closed':
      return 'Closed';
    case 'cancelled':
    case 'canceled':
      return 'Cancelled';
    default:
      return null;
  }
}

export function normalizePmMode(raw: string): PmMode | null {
  const key = raw.trim().toLowerCase();
  if (key === '' || key === 'fixed' || key === 'false' || key === 'calendar') return 'fixed';
  if (key === 'floating' || key === 'true' || key === 'completion_based') return 'floating';
  return null;
}

export function normalizePmTriggerKind(raw: string): PmTriggerKind | null {
  const key = raw.trim().toLowerCase();
  if (key === 'time' || key === 'calendar') return 'time';
  if (key === 'meter' || key === 'reading') return 'meter';
  if (key === 'whichever_first' || key === 'combined' || key === 'both') return 'whichever_first';
  return null;
}

export function normalizeMovementDirection(raw: string): MovementDirection | null {
  const key = raw.trim().toLowerCase();
  switch (key) {
    case 'receipt':
    case 'in':
    case 'restock':
      return 'receipt';
    case 'issue':
    case 'out':
    case 'consume':
      return 'issue';
    case 'return':
      return 'return';
    case 'adjustment':
    case 'adjust':
    case 'count':
      return 'adjustment';
    case 'opening_balance':
      return 'opening_balance';
    default:
      return null;
  }
}

export function stageImportFiles(fileSet: ImportFileSet): NormalizedImportStage {
  const stage: NormalizedImportStage = {
    format: fileSet.format,
    siteId: fileSet.siteId,
    fileMeta: [],
    locations: [],
    assets: [],
    parts: [],
    stockBins: [],
    pms: [],
    workOrders: [],
    partMovements: [],
    purchaseOrderRows: [],
    parseErrors: [],
  };

  const tryParse = (fileName: string, content: string | undefined, entityKind: EntityKind) => {
    if (content === undefined) return null;
    try {
      const parsed = parseCsv(content);
      stage.fileMeta.push({
        file: fileName,
        entityKind,
        sourceDataRows: parsed.rows.length,
      });
      return parsed;
    } catch (err) {
      stage.parseErrors.push({
        file: fileName,
        message: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  };

  if (fileSet.format === 'hum_csv') {
    const locs = tryParse('locations.csv', fileSet.files['locations.csv'], 'location');
    if (locs) {
      for (const r of locs.rows) {
        stage.locations.push({
          file: 'locations.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['external_id'] ?? '',
          name: r.values['name'] ?? '',
          parentExternalId: emptyToNull(r.values['parent_external_id']),
        });
      }
    }

    const assets = tryParse('assets.csv', fileSet.files['assets.csv'], 'asset');
    if (assets) {
      for (const r of assets.rows) {
        const locExt = emptyToNull(r.values['location_external_id']);
        const parentExt = emptyToNull(r.values['parent_external_id']);
        stage.assets.push({
          file: 'assets.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['external_id'] ?? '',
          name: r.values['name'] ?? '',
          locationRef: locExt ? { kind: 'external_id', value: locExt } : null,
          parentAssetRef: parentExt ? { kind: 'external_id', value: parentExt } : null,
          assetType: r.values['asset_type'] || 'General',
          stateRaw: r.values['state'] ?? 'In service',
          criticalityRaw: r.values['criticality'] ?? '',
          barcode: emptyToNull(r.values['barcode']),
          serialNumber: emptyToNull(r.values['serial_number']),
          description: emptyToNull(r.values['description']),
          customFields: {},
          thumbnailUrl: null,
        });
      }
    }

    const parts = tryParse('parts.csv', fileSet.files['parts.csv'], 'part');
    if (parts) {
      for (const r of parts.rows) {
        const storeroom = emptyToNull(r.values['storeroom']);
        const bin = emptyToNull(r.values['bin']);
        stage.parts.push({
          file: 'parts.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['external_id'] ?? '',
          name: r.values['name'] ?? '',
          sku: emptyToNull(r.values['sku']),
          preferredVendor: emptyToNull(r.values['preferred_vendor']),
          unitCostCentsRaw: r.values['unit_cost_cents'] ?? '0',
          minQtyRaw: r.values['min_qty'] ?? '0',
          maxQtyRaw: r.values['max_qty'] ?? '0',
          inlineBin:
            storeroom && bin
              ? {
                  storeroom,
                  bin,
                  onHandRaw: r.values['on_hand'] ?? '0',
                }
              : null,
        });
      }
    }

    const pms = tryParse('pms.csv', fileSet.files['pms.csv'], 'pm');
    if (pms) {
      for (const r of pms.rows) {
        const locExt = emptyToNull(r.values['location_external_id']);
        stage.pms.push({
          file: 'pms.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['external_id'] ?? '',
          name: r.values['name'] ?? '',
          assetExternalId: emptyToNull(r.values['asset_external_id']),
          locationRef: locExt ? { kind: 'external_id', value: locExt } : null,
          modeRaw: r.values['mode'] ?? 'fixed',
          triggerKindRaw: r.values['trigger_kind'] ?? 'time',
          timeIntervalDaysRaw: r.values['time_interval_days'] ?? '',
          timeLeadDaysRaw: r.values['time_lead_days'] ?? '',
          meterIntervalRaw: r.values['meter_interval'] ?? '',
          meterLeadShareRaw: r.values['meter_lead_share'] ?? '',
          timeZone: r.values['time_zone'] || 'UTC',
          sourceNote: null,
        });
      }
    }

    const wos = tryParse('work_orders.csv', fileSet.files['work_orders.csv'], 'work_order');
    if (wos) {
      for (const r of wos.rows) {
        const locExt = emptyToNull(r.values['location_external_id']);
        stage.workOrders.push({
          file: 'work_orders.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['external_id'] ?? '',
          title: r.values['title'] ?? '',
          assetExternalId: emptyToNull(r.values['asset_external_id']),
          locationRef: locExt ? { kind: 'external_id', value: locExt } : null,
          parentWorkOrderExternalId: emptyToNull(r.values['parent_wo_external_id']),
          pmExternalId: emptyToNull(r.values['pm_external_id']),
          workTypeRaw: r.values['work_type'] ?? '',
          statusRaw: r.values['status'] ?? '',
          priorityRaw: r.values['priority'] ?? '3',
          problem: emptyToNull(r.values['problem']),
          cause: emptyToNull(r.values['cause']),
          remedy: emptyToNull(r.values['remedy']),
          timeWorkedMinutesRaw: r.values['time_worked_minutes'] ?? '',
          createdAt: emptyToNull(r.values['created_at']),
          completedAt: emptyToNull(r.values['completed_at']),
          derivedPmHint: null,
        });
      }
    }

    const moves = tryParse('part_movements.csv', fileSet.files['part_movements.csv'], 'part_movement');
    if (moves) {
      for (const r of moves.rows) {
        stage.partMovements.push({
          file: 'part_movements.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['external_id'] ?? '',
          partExternalId: r.values['part_external_id'] ?? '',
          workOrderExternalId: emptyToNull(r.values['work_order_external_id']),
          assetExternalId: emptyToNull(r.values['asset_external_id']),
          directionRaw: r.values['direction'] ?? '',
          quantityRaw: r.values['quantity'] ?? '',
          unitCostCentsRaw: r.values['unit_cost_cents'] ?? '0',
          occurredAt: r.values['occurred_at'] ?? '',
          reason: emptyToNull(r.values['reason']),
        });
      }
    }

    return stage;
  }

  if (fileSet.format === 'maintainx') {
    const locs = tryParse('locations.csv', fileSet.files['locations.csv'], 'location');
    if (locs) {
      for (const r of locs.rows) {
        stage.locations.push({
          file: 'locations.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['Location ID'] ?? '',
          name: r.values['Name'] ?? '',
          parentExternalId: emptyToNull(r.values['Parent Location ID']),
        });
      }
    }

    const assets = tryParse('assets.csv', fileSet.files['assets.csv'], 'asset');
    if (assets) {
      for (const r of assets.rows) {
        const locName = emptyToNull(r.values['Location']);
        // MaintainX Asset Export exposes Parent by name (not Parent Asset ID)
        const parentName = emptyToNull(r.values['Parent']);
        stage.assets.push({
          file: 'assets.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['Asset ID'] ?? '',
          name: r.values['Name'] ?? '',
          locationRef: locName ? { kind: 'name', value: locName } : null,
          parentAssetRef: parentName ? { kind: 'name', value: parentName } : null,
          assetType: r.values['Asset Type'] || 'General',
          stateRaw: r.values['Status'] ?? 'Online',
          criticalityRaw: r.values['Criticality'] ?? '',
          barcode: emptyToNull(r.values['Barcode']),
          serialNumber: emptyToNull(r.values['Serial Number']),
          description: emptyToNull(r.values['Description']),
          customFields: {},
          thumbnailUrl: emptyToNull(r.values['Thumbnail URL']),
        });
      }
    }

    const parts = tryParse('parts.csv', fileSet.files['parts.csv'], 'part');
    if (parts) {
      for (const r of parts.rows) {
        const storeroom = emptyToNull(r.values['Location']) ?? 'Main Storeroom';
        const bin = emptyToNull(r.values['Bin']) ?? 'DEFAULT';
        stage.parts.push({
          file: 'parts.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['Part ID'] ?? '',
          name: r.values['Name'] ?? '',
          sku: emptyToNull(r.values['Part Number']),
          preferredVendor: emptyToNull(r.values['Vendor']),
          unitCostCentsRaw: dollarsToCentsString(r.values['Unit Cost']),
          minQtyRaw: r.values['Min Quantity'] ?? '0',
          maxQtyRaw: r.values['Max Quantity'] ?? '0',
          inlineBin: {
            storeroom,
            bin,
            onHandRaw: r.values['Quantity'] ?? '0',
          },
        });
      }
    }

    const txns = tryParse('part_transactions.csv', fileSet.files['part_transactions.csv'], 'part_movement');
    if (txns) {
      for (const r of txns.rows) {
        stage.partMovements.push({
          file: 'part_transactions.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['Transaction ID'] ?? '',
          partExternalId: r.values['Part ID'] ?? '',
          workOrderExternalId: emptyToNull(r.values['Work Order ID']),
          assetExternalId: emptyToNull(r.values['Asset ID']),
          directionRaw: r.values['Direction'] ?? '',
          quantityRaw: r.values['Quantity'] ?? '',
          unitCostCentsRaw: dollarsToCentsString(r.values['Unit Cost']),
          occurredAt: r.values['Date'] ?? '',
          reason: emptyToNull(r.values['Reason']),
        });
      }
    }

    const pos = tryParse('purchase_orders.csv', fileSet.files['purchase_orders.csv'], 'purchase_order');
    if (pos) {
      for (const r of pos.rows) {
        stage.purchaseOrderRows.push({
          file: 'purchase_orders.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['PO ID'] ?? '',
          orderNumber: r.values['PO Number'] ?? '',
          vendor: r.values['Vendor'] ?? '',
          statusRaw: r.values['Status'] ?? 'Ordered',
          lineNumberRaw: r.values['Line Number'] ?? '1',
          partExternalId: emptyToNull(r.values['Part ID']),
          description: r.values['Description'] ?? '',
          quantityRaw: r.values['Quantity'] ?? '',
          unitCostCentsRaw: dollarsToCentsString(r.values['Unit Cost']),
        });
      }
    }

    const wos = tryParse('work_orders.csv', fileSet.files['work_orders.csv'], 'work_order');
    if (wos) {
      for (const r of wos.rows) {
        const locName = emptyToNull(r.values['Location']);
        const recurrence = emptyToNull(r.values['Recurrence']);
        const meterCond = emptyToNull(r.values['Meter Condition']);
        stage.workOrders.push({
          file: 'work_orders.csv',
          rowNumber: r.rowNumber,
          externalId: r.values['Work Order ID'] ?? '',
          title: r.values['Title'] ?? '',
          assetExternalId: emptyToNull(r.values['Asset ID']),
          locationRef: locName ? { kind: 'name', value: locName } : null,
          parentWorkOrderExternalId: emptyToNull(r.values['Parent Work Order ID']),
          pmExternalId: null,
          workTypeRaw: r.values['Work Type'] ?? 'Corrective',
          statusRaw: r.values['Status'] ?? '',
          priorityRaw: r.values['Priority'] ?? '3',
          problem: emptyToNull(r.values['Problem']),
          cause: emptyToNull(r.values['Cause']),
          remedy: emptyToNull(r.values['Remedy']),
          timeWorkedMinutesRaw: r.values['Time Worked (min)'] ?? '',
          createdAt: emptyToNull(r.values['Created At']),
          completedAt: emptyToNull(r.values['Completed At']),
          derivedPmHint:
            recurrence || meterCond
              ? { recurrence, meterCondition: meterCond }
              : null,
        });
      }
    }

    return stage;
  }

  // UpKeep format
  const locs = tryParse('locations.csv', fileSet.files['locations.csv'], 'location');
  if (locs) {
    for (const r of locs.rows) {
      stage.locations.push({
        file: 'locations.csv',
        rowNumber: r.rowNumber,
        externalId: r.values['Location ID'] ?? '',
        name: r.values['Name'] ?? '',
        parentExternalId: emptyToNull(r.values['Parent Location ID']),
      });
    }
  }

  const assets = tryParse('assets.csv', fileSet.files['assets.csv'], 'asset');
  if (assets) {
    for (const r of assets.rows) {
      const locName = emptyToNull(r.values['Location']);
      const parentId = emptyToNull(r.values['Parent Asset ID']);
      const customFields: Record<string, string> = {};
      for (const [k, v] of Object.entries(r.values)) {
        if (k.startsWith('Custom:') && v.trim() !== '') {
          customFields[k.slice('Custom:'.length).trim()] = v.trim();
        }
      }
      stage.assets.push({
        file: 'assets.csv',
        rowNumber: r.rowNumber,
        externalId: r.values['Asset ID'] ?? '',
        name: r.values['Name'] ?? '',
        locationRef: locName ? { kind: 'name', value: locName } : null,
        parentAssetRef: parentId ? { kind: 'external_id', value: parentId } : null,
        assetType: r.values['Category'] || 'General',
        stateRaw: r.values['Status'] ?? 'Operational',
        criticalityRaw: r.values['Criticality'] ?? '',
        barcode: emptyToNull(r.values['Barcode']),
        serialNumber: emptyToNull(r.values['Serial Number']),
        description: emptyToNull(r.values['Description']),
        customFields,
        thumbnailUrl: null,
      });
    }
  }

  const parts = tryParse('parts.csv', fileSet.files['parts.csv'], 'part');
  if (parts) {
    for (const r of parts.rows) {
      stage.parts.push({
        file: 'parts.csv',
        rowNumber: r.rowNumber,
        externalId: r.values['Part ID'] ?? '',
        name: r.values['Name'] ?? '',
        sku: emptyToNull(r.values['Part Number']),
        preferredVendor: emptyToNull(r.values['Vendor']),
        unitCostCentsRaw: dollarsToCentsString(r.values['Unit Cost']),
        minQtyRaw: r.values['Min Quantity'] ?? '0',
        maxQtyRaw: r.values['Max Quantity'] ?? '0',
        inlineBin: null, // UpKeep keeps multi-line stock in inventory_lines.csv
      });
    }
  }

  const invLines = tryParse('inventory_lines.csv', fileSet.files['inventory_lines.csv'], 'stock_bin');
  if (invLines) {
    for (const r of invLines.rows) {
      stage.stockBins.push({
        file: 'inventory_lines.csv',
        rowNumber: r.rowNumber,
        externalId: r.values['Inventory Line ID'] ?? '',
        partExternalId: r.values['Part ID'] ?? '',
        storeroom: r.values['Storeroom'] ?? '',
        bin: r.values['Bin'] ?? '',
        onHandRaw: r.values['Quantity'] ?? '',
      });
    }
  }

  const pms = tryParse('pm_schedules.csv', fileSet.files['pm_schedules.csv'], 'pm');
  if (pms) {
    for (const r of pms.rows) {
      const locName = emptyToNull(r.values['Location']);
      const freqDays = emptyToNull(r.values['Frequency Days']);
      const meterInt = emptyToNull(r.values['Meter Interval']);
      const triggerKind =
        freqDays && meterInt ? 'whichever_first' : meterInt ? 'meter' : 'time';
      stage.pms.push({
        file: 'pm_schedules.csv',
        rowNumber: r.rowNumber,
        externalId: r.values['PM ID'] ?? '',
        name: r.values['Name'] ?? '',
        assetExternalId: emptyToNull(r.values['Asset ID']),
        locationRef: locName ? { kind: 'name', value: locName } : null,
        modeRaw: r.values['Completion Based'] ?? 'false',
        triggerKindRaw: triggerKind,
        timeIntervalDaysRaw: freqDays ?? '',
        timeLeadDaysRaw: r.values['Lead Days'] ?? '',
        meterIntervalRaw: meterInt ?? '',
        meterLeadShareRaw: r.values['Meter Lead Share'] ?? '',
        timeZone: r.values['Time Zone'] || 'UTC',
        sourceNote: r.values['Paused'] === 'true' ? 'paused_in_source' : null,
      });
    }
  }

  const wos = tryParse('work_orders.csv', fileSet.files['work_orders.csv'], 'work_order');
  if (wos) {
    for (const r of wos.rows) {
      const locName = emptyToNull(r.values['Location']);
      stage.workOrders.push({
        file: 'work_orders.csv',
        rowNumber: r.rowNumber,
        externalId: r.values['Work Order ID'] ?? '',
        title: r.values['Title'] ?? '',
        assetExternalId: emptyToNull(r.values['Asset ID']),
        locationRef: locName ? { kind: 'name', value: locName } : null,
        parentWorkOrderExternalId: emptyToNull(r.values['Parent Work Order ID']),
        pmExternalId: emptyToNull(r.values['PM ID']),
        workTypeRaw: r.values['Work Type'] ?? 'Corrective',
        statusRaw: r.values['Status'] ?? '',
        priorityRaw: r.values['Priority'] ?? '3',
        problem: emptyToNull(r.values['Problem']),
        cause: emptyToNull(r.values['Cause']),
        remedy: emptyToNull(r.values['Remedy']),
        timeWorkedMinutesRaw: r.values['Time Worked (min)'] ?? '',
        createdAt: emptyToNull(r.values['Created At']),
        completedAt: emptyToNull(r.values['Completed At']),
        derivedPmHint: null,
      });
    }
  }

  return stage;
}
