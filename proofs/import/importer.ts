import {
  normalizeAssetState,
  normalizeCriticality,
  normalizeMovementDirection,
  normalizePmMode,
  normalizePmTriggerKind,
  normalizeWorkOrderStatus,
  normalizeWorkType,
  stageImportFiles,
} from './adapters.ts';
import type { HumStore } from './store.ts';
import type {
  AssetRecord,
  EntityKind,
  FileRecordAccounting,
  ImportBatchRecord,
  ImportCommitResult,
  ImportError,
  ImportFileSet,
  ImportPreview,
  ImportReconciliation,
  ImportWarning,
  LocationRecord,
  PartMovementRecord,
  PartRecord,
  PlannedOperation,
  PmScheduleRecord,
  PurchaseOrderLine,
  PurchaseOrderRecord,
  StockBinRecord,
  UndoBlocker,
  UndoResult,
  WorkOrderRecord,
} from './types.ts';

function parseStrictInt(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  if (!Number.isInteger(n)) return null;
  return n;
}

function parseStrictFloat(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n;
}

function parsePriority(raw: string): 1 | 2 | 3 | 4 | null {
  const key = raw.trim().toLowerCase();
  if (key === '1' || key === 'urgent' || key === 'emergency') return 1;
  if (key === '2' || key === 'high') return 2;
  if (key === '3' || key === 'medium' || key === 'normal' || key === '') return 3;
  if (key === '4' || key === 'low' || key === 'none') return 4;
  return null;
}

function normalizePoStatus(raw: string): PurchaseOrderRecord['status'] | null {
  const key = raw.trim().toLowerCase();
  switch (key) {
    case 'draft':
      return 'Draft';
    case 'approved':
      return 'Approved';
    case 'ordered':
    case 'sent':
    case 'open':
      return 'Ordered';
    case 'partially received':
    case 'partial':
      return 'Partially received';
    case 'received':
    case 'fulfilled':
    case 'completed':
      return 'Received';
    case 'cancelled':
    case 'canceled':
      return 'Cancelled';
    default:
      return null;
  }
}

/**
 * Preview an import without mutating the store.
 * Implements specs/hum-v1.md "Import, export and restore rules" 1-7 (including PR #46).
 */
export function previewImport(
  store: HumStore,
  fileSet: ImportFileSet,
  nowIso = '2026-12-02T12:00:00Z',
): ImportPreview {
  const stage = stageImportFiles(fileSet);
  const errors: ImportError[] = [];
  const warnings: ImportWarning[] = [];
  const plannedOperations: PlannedOperation[] = [];

  for (const pe of stage.parseErrors) {
    errors.push({
      file: pe.file,
      rowNumber: 0,
      externalId: null,
      code: 'CSV_PARSE_ERROR',
      field: null,
      message: pe.message,
    });
  }

  if (!store.sites.has(fileSet.siteId)) {
    errors.push({
      file: '(batch)',
      rowNumber: 0,
      externalId: null,
      code: 'UNKNOWN_SITE',
      field: 'siteId',
      message: `Target site "${fileSet.siteId}" does not exist`,
    });
  }

  const accountingByFile = new Map<string, FileRecordAccounting>();
  for (const meta of stage.fileMeta) {
    accountingByFile.set(meta.file, {
      file: meta.file,
      entityKind: meta.entityKind,
      sourceFileLines: meta.sourceDataRows,
      sourceRecords: meta.entityKind === 'purchase_order' ? 0 : meta.sourceDataRows,
      created: 0,
      restoredFromUndone: 0,
      skippedDuplicate: 0,
      errored: 0,
      reconciles: false,
    });
  }

  const bump = (
    file: string,
    field: 'created' | 'restoredFromUndone' | 'skippedDuplicate' | 'errored',
  ) => {
    const acc = accountingByFile.get(file);
    if (acc) acc[field]++;
  };

  const existingIds = new Set<string>([
    ...store.locations.keys(),
    ...store.assets.keys(),
    ...store.parts.keys(),
    ...store.stockBins.keys(),
    ...store.pms.keys(),
    ...store.workOrders.keys(),
    ...store.partMovements.keys(),
    ...store.purchaseOrders.keys(),
  ]);
  let previewSeq = 0;
  const tempId = (prefix: string) => {
    let candidate: string;
    do {
      candidate = `${prefix}-imp-${String(++previewSeq).padStart(5, '0')}`;
    } while (existingIds.has(candidate));
    existingIds.add(candidate);
    return candidate;
  };

  // Active vs undone-kept registries (Rule 3: active records skip; undone-kept records are brought back)
  const locationExtToId = new Map<string, string>();
  const undoneLocationExtToId = new Map<string, string>();
  const locationNameToIds = new Map<string, string[]>();
  for (const loc of store.locations.values()) {
    if (loc.siteId !== fileSet.siteId) continue;
    if (loc.markedUndone) {
      if (loc.externalSource === fileSet.format && loc.externalId) {
        undoneLocationExtToId.set(loc.externalId, loc.id);
      }
      continue;
    }
    if (loc.externalSource === fileSet.format && loc.externalId) {
      locationExtToId.set(loc.externalId, loc.id);
    }
    const list = locationNameToIds.get(loc.name.toLowerCase()) ?? [];
    list.push(loc.id);
    locationNameToIds.set(loc.name.toLowerCase(), list);
  }

  const assetExtToId = new Map<string, string>();
  const undoneAssetExtToId = new Map<string, string>();
  const assetNameToIds = new Map<string, string[]>();
  for (const asset of store.assets.values()) {
    if (asset.siteId !== fileSet.siteId) continue;
    if (asset.markedUndone) {
      if (asset.externalSource === fileSet.format && asset.externalId) {
        undoneAssetExtToId.set(asset.externalId, asset.id);
      }
      continue;
    }
    if (asset.externalSource === fileSet.format && asset.externalId) {
      assetExtToId.set(asset.externalId, asset.id);
    }
    const list = assetNameToIds.get(asset.name.toLowerCase()) ?? [];
    list.push(asset.id);
    assetNameToIds.set(asset.name.toLowerCase(), list);
  }

  const partExtToId = new Map<string, string>();
  const partIdToUnitCost = new Map<string, number>();
  for (const part of store.parts.values()) {
    if (part.siteId !== fileSet.siteId) continue;
    partIdToUnitCost.set(part.id, part.unitCostCents);
    if (part.externalSource === fileSet.format && part.externalId) {
      partExtToId.set(part.externalId, part.id);
    }
  }

  const binExtToId = new Map<string, string>();
  const partIdToDefaultBinId = new Map<string, string>();
  for (const bin of store.stockBins.values()) {
    if (bin.siteId !== fileSet.siteId) continue;
    if (!partIdToDefaultBinId.has(bin.partId)) partIdToDefaultBinId.set(bin.partId, bin.id);
    if (bin.externalSource === fileSet.format && bin.externalId) {
      binExtToId.set(bin.externalId, bin.id);
    }
  }

  const pmExtToId = new Map<string, string>();
  const undonePmExtToId = new Map<string, string>();
  for (const pm of store.pms.values()) {
    if (pm.siteId !== fileSet.siteId) continue;
    if (pm.markedUndone) {
      if (pm.externalSource === fileSet.format && pm.externalId) {
        undonePmExtToId.set(pm.externalId, pm.id);
      }
      continue;
    }
    if (pm.externalSource === fileSet.format && pm.externalId) {
      pmExtToId.set(pm.externalId, pm.id);
    }
  }

  const woExtToId = new Map<string, string>();
  const undoneWoExtToId = new Map<string, string>();
  for (const wo of store.workOrders.values()) {
    if (wo.siteId !== fileSet.siteId) continue;
    if (wo.markedUndone) {
      if (wo.externalSource === fileSet.format && wo.externalId) {
        undoneWoExtToId.set(wo.externalId, wo.id);
      }
      continue;
    }
    if (wo.externalSource === fileSet.format && wo.externalId) {
      woExtToId.set(wo.externalId, wo.id);
    }
  }

  const moveExtToId = new Map<string, string>();
  for (const mv of store.partMovements.values()) {
    if (mv.siteId !== fileSet.siteId) continue;
    if (mv.externalSource === fileSet.format && mv.externalId) {
      moveExtToId.set(mv.externalId, mv.id);
    }
  }

  const poExtToId = new Map<string, string>();
  for (const po of store.purchaseOrders.values()) {
    if (po.siteId !== fileSet.siteId) continue;
    if (po.externalSource === fileSet.format && po.externalId) {
      poExtToId.set(po.externalId, po.id);
    }
  }

  let openingBalanceMovementsCreated = 0;
  let stockBinsCreatedFromInlineParts = 0;

  // 1. Locations
  const seenLocExtInBatch = new Set<string>();
  const validLocRows: Array<{
    row: typeof stage.locations[number];
    id: string;
    action: 'create' | 'restore_undone';
  }> = [];

  for (const row of stage.locations) {
    if (!row.externalId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: null,
        code: 'MISSING_EXTERNAL_ID',
        field: 'external_id',
        message: 'Location row is missing an external ID',
      });
      bump(row.file, 'errored');
      continue;
    }
    if (!row.name) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'MISSING_REQUIRED_FIELD',
        field: 'name',
        message: 'Location name is required',
      });
      bump(row.file, 'errored');
      continue;
    }

    if (locationExtToId.has(row.externalId) || seenLocExtInBatch.has(row.externalId)) {
      bump(row.file, 'skippedDuplicate');
      continue;
    }

    seenLocExtInBatch.add(row.externalId);
    const undoneId = undoneLocationExtToId.get(row.externalId);
    const id = undoneId ?? tempId('loc');
    const action: 'create' | 'restore_undone' = undoneId ? 'restore_undone' : 'create';
    locationExtToId.set(row.externalId, id);
    const list = locationNameToIds.get(row.name.toLowerCase()) ?? [];
    list.push(id);
    locationNameToIds.set(row.name.toLowerCase(), list);
    validLocRows.push({ row, id, action });
  }

  for (const { row, id, action } of validLocRows) {
    let parentLocationId: string | null = null;
    if (row.parentExternalId) {
      const resolved = locationExtToId.get(row.parentExternalId);
      if (!resolved) {
        locationExtToId.delete(row.externalId);
        const list = locationNameToIds.get(row.name.toLowerCase());
        if (list) {
          const filtered = list.filter((x) => x !== id);
          if (filtered.length === 0) locationNameToIds.delete(row.name.toLowerCase());
          else locationNameToIds.set(row.name.toLowerCase(), filtered);
        }
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_PARENT_REFERENCE',
          field: 'parent_external_id',
          message: `Parent location "${row.parentExternalId}" not found`,
        });
        bump(row.file, 'errored');
        continue;
      }
      parentLocationId = resolved;
    }

    const record: LocationRecord = {
      id,
      siteId: fileSet.siteId,
      parentLocationId,
      name: row.name,
      markedUndone: false,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'location',
      action,
      record,
    });
    bump(row.file, action === 'restore_undone' ? 'restoredFromUndone' : 'created');
  }

  // 2. Assets
  const seenAssetExtInBatch = new Set<string>();
  const stagedValidAssets: Array<{
    row: typeof stage.assets[number];
    id: string;
    action: 'create' | 'restore_undone';
    state: AssetRecord['state'];
    criticality: AssetRecord['criticality'];
  }> = [];

  for (const row of stage.assets) {
    if (!row.externalId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: null,
        code: 'MISSING_EXTERNAL_ID',
        field: 'external_id',
        message: 'Asset row is missing an external ID',
      });
      bump(row.file, 'errored');
      continue;
    }
    if (!row.name) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'MISSING_REQUIRED_FIELD',
        field: 'name',
        message: 'Asset name is required',
      });
      bump(row.file, 'errored');
      continue;
    }

    const state = normalizeAssetState(row.stateRaw);
    if (!state) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_ASSET_STATE',
        field: 'state',
        message: `Unrecognized asset state "${row.stateRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    const crit = normalizeCriticality(row.criticalityRaw);
    if (crit === 'invalid') {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_CRITICALITY',
        field: 'criticality',
        message: `Unrecognized criticality "${row.criticalityRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    if (assetExtToId.has(row.externalId) || seenAssetExtInBatch.has(row.externalId)) {
      bump(row.file, 'skippedDuplicate');
      continue;
    }

    seenAssetExtInBatch.add(row.externalId);
    const undoneId = undoneAssetExtToId.get(row.externalId);
    const id = undoneId ?? tempId('ast');
    const action: 'create' | 'restore_undone' = undoneId ? 'restore_undone' : 'create';
    assetExtToId.set(row.externalId, id);
    const list = assetNameToIds.get(row.name.toLowerCase()) ?? [];
    list.push(id);
    assetNameToIds.set(row.name.toLowerCase(), list);
    stagedValidAssets.push({ row, id, action, state, criticality: crit });
  }

  const removeStagedAsset = (externalId: string, name: string, id: string) => {
    assetExtToId.delete(externalId);
    const list = assetNameToIds.get(name.toLowerCase());
    if (list) {
      const filtered = list.filter((x) => x !== id);
      if (filtered.length === 0) assetNameToIds.delete(name.toLowerCase());
      else assetNameToIds.set(name.toLowerCase(), filtered);
    }
  };

  for (const { row, id, action, state, criticality } of stagedValidAssets) {
    let locationId: string | null = null;
    if (row.locationRef) {
      if (row.locationRef.kind === 'external_id') {
        const resolved = locationExtToId.get(row.locationRef.value);
        if (!resolved) {
          removeStagedAsset(row.externalId, row.name, id);
          errors.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: 'BROKEN_LOCATION_REFERENCE',
            field: 'location',
            message: `Location "${row.locationRef.value}" not found`,
          });
          bump(row.file, 'errored');
          continue;
        }
        locationId = resolved;
      } else {
        const matches = locationNameToIds.get(row.locationRef.value.toLowerCase()) ?? [];
        if (matches.length === 1) {
          locationId = matches[0];
        } else {
          removeStagedAsset(row.externalId, row.name, id);
          errors.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: matches.length === 0 ? 'BROKEN_LOCATION_REFERENCE' : 'AMBIGUOUS_LOCATION_NAME',
            field: 'location',
            message:
              matches.length === 0
                ? `Location name "${row.locationRef.value}" not found`
                : `Location name "${row.locationRef.value}" matched ${matches.length} locations`,
          });
          bump(row.file, 'errored');
          continue;
        }
      }
    }

    let parentAssetId: string | null = null;
    if (row.parentAssetRef) {
      if (row.parentAssetRef.kind === 'external_id') {
        const resolved = assetExtToId.get(row.parentAssetRef.value);
        if (!resolved) {
          removeStagedAsset(row.externalId, row.name, id);
          errors.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: 'BROKEN_PARENT_REFERENCE',
            field: 'parent_asset',
            message: `Parent asset "${row.parentAssetRef.value}" not found`,
          });
          bump(row.file, 'errored');
          continue;
        }
        parentAssetId = resolved;
      } else {
        // Rule 4: Unclear parents are errors; never imported unlinked
        const matches = assetNameToIds.get(row.parentAssetRef.value.toLowerCase()) ?? [];
        if (matches.length === 1) {
          parentAssetId = matches[0];
        } else {
          removeStagedAsset(row.externalId, row.name, id);
          errors.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: matches.length === 0 ? 'BROKEN_PARENT_REFERENCE' : 'AMBIGUOUS_PARENT_NAME',
            field: 'Parent',
            message:
              matches.length === 0
                ? `Parent asset name "${row.parentAssetRef.value}" not found`
                : `Parent asset name "${row.parentAssetRef.value}" matched ${matches.length} assets`,
          });
          bump(row.file, 'errored');
          continue;
        }
      }
    }

    if (row.thumbnailUrl) {
      warnings.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'EXTERNAL_ATTACHMENT_LINK_ONLY',
        message: `Thumbnail URL "${row.thumbnailUrl}" is an external link, not an embedded image binary`,
      });
    }

    const record: AssetRecord = {
      id,
      siteId: fileSet.siteId,
      locationId,
      parentAssetId,
      name: row.name,
      assetType: row.assetType,
      state,
      criticality,
      barcode: row.barcode,
      serialNumber: row.serialNumber,
      description: row.description,
      customFields: row.customFields,
      markedUndone: false,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'asset',
      action,
      record,
    });
    bump(row.file, action === 'restore_undone' ? 'restoredFromUndone' : 'created');
  }

  // 3. Parts (plus inline stock bin & Rule 7 opening_balance movement)
  const seenPartExtInBatch = new Set<string>();
  for (const row of stage.parts) {
    if (!row.externalId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: null,
        code: 'MISSING_EXTERNAL_ID',
        field: 'external_id',
        message: 'Part row is missing an external ID',
      });
      bump(row.file, 'errored');
      continue;
    }
    if (!row.name) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'MISSING_REQUIRED_FIELD',
        field: 'name',
        message: 'Part name is required',
      });
      bump(row.file, 'errored');
      continue;
    }

    const unitCostCents = parseStrictInt(row.unitCostCentsRaw);
    const minQty = parseStrictInt(row.minQtyRaw);
    const maxQty = parseStrictInt(row.maxQtyRaw);
    if (unitCostCents === null || unitCostCents < 0) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_UNIT_COST',
        field: 'unit_cost',
        message: `Unit cost must be a non-negative number (got "${row.unitCostCentsRaw}")`,
      });
      bump(row.file, 'errored');
      continue;
    }
    if (minQty === null || maxQty === null || minQty < 0 || maxQty < 0) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_MIN_MAX',
        field: 'min_max',
        message: 'Part min/max quantities must be non-negative integers',
      });
      bump(row.file, 'errored');
      continue;
    }

    let inlineOnHand: number | null = null;
    if (row.inlineBin) {
      inlineOnHand = parseStrictInt(row.inlineBin.onHandRaw);
      if (inlineOnHand === null) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'INVALID_QUANTITY',
          field: 'on_hand',
          message: `Invalid on-hand quantity "${row.inlineBin.onHandRaw}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
    }

    if (partExtToId.has(row.externalId) || seenPartExtInBatch.has(row.externalId)) {
      bump(row.file, 'skippedDuplicate');
      continue;
    }

    seenPartExtInBatch.add(row.externalId);
    const id = tempId('prt');
    partExtToId.set(row.externalId, id);
    partIdToUnitCost.set(id, unitCostCents);
    const partRec: PartRecord = {
      id,
      siteId: fileSet.siteId,
      name: row.name,
      sku: row.sku,
      preferredVendor: row.preferredVendor,
      unitCostCents,
      minQty,
      maxQty,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'part',
      action: 'create',
      record: partRec,
    });
    bump(row.file, 'created');

    if (row.inlineBin && inlineOnHand !== null) {
      const binId = tempId('bin');
      partIdToDefaultBinId.set(id, binId);
      const binRec: StockBinRecord = {
        id: binId,
        siteId: fileSet.siteId,
        partId: id,
        storeroom: row.inlineBin.storeroom,
        bin: row.inlineBin.bin,
        onHand: inlineOnHand,
        reserved: 0,
        externalSource: fileSet.format,
        externalId: `${row.externalId}::${row.inlineBin.storeroom}::${row.inlineBin.bin}`,
      };
      plannedOperations.push({
        file: row.file,
        rowNumber: row.rowNumber,
        entityKind: 'stock_bin',
        action: 'create',
        record: binRec,
      });
      stockBinsCreatedFromInlineParts++;

      if (inlineOnHand !== 0) {
        const mvRec: PartMovementRecord = {
          id: tempId('mov'),
          siteId: fileSet.siteId,
          partId: id,
          stockBinId: binId,
          workOrderId: null,
          assetId: null,
          direction: 'opening_balance',
          quantity: inlineOnHand,
          unitCostCents,
          occurredAt: nowIso,
          reason: `Opening balance from ${fileSet.format} import`,
          externalSource: fileSet.format,
          externalId: `opening::${row.externalId}::${row.inlineBin.storeroom}::${row.inlineBin.bin}`,
        };
        plannedOperations.push({
          file: row.file,
          rowNumber: row.rowNumber,
          entityKind: 'part_movement',
          action: 'create',
          record: mvRec,
        });
        openingBalanceMovementsCreated++;
      }
    }
  }

  // 4. Separate Stock Bins (UpKeep inventory_lines.csv)
  const seenBinExtInBatch = new Set<string>();
  for (const row of stage.stockBins) {
    if (!row.externalId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: null,
        code: 'MISSING_EXTERNAL_ID',
        field: 'Inventory Line ID',
        message: 'Inventory line is missing an external ID',
      });
      bump(row.file, 'errored');
      continue;
    }
    const partId = partExtToId.get(row.partExternalId);
    if (!partId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'BROKEN_PART_REFERENCE',
        field: 'Part ID',
        message: `Part "${row.partExternalId}" not found for inventory line`,
      });
      bump(row.file, 'errored');
      continue;
    }
    const onHand = parseStrictInt(row.onHandRaw);
    if (onHand === null) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_QUANTITY',
        field: 'Quantity',
        message: `Invalid inventory quantity "${row.onHandRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }
    if (!row.storeroom || !row.bin) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'MISSING_REQUIRED_FIELD',
        field: 'Storeroom/Bin',
        message: 'Storeroom and Bin are required',
      });
      bump(row.file, 'errored');
      continue;
    }

    if (binExtToId.has(row.externalId) || seenBinExtInBatch.has(row.externalId)) {
      bump(row.file, 'skippedDuplicate');
      continue;
    }

    seenBinExtInBatch.add(row.externalId);
    const binId = tempId('bin');
    binExtToId.set(row.externalId, binId);
    if (!partIdToDefaultBinId.has(partId)) partIdToDefaultBinId.set(partId, binId);

    const binRec: StockBinRecord = {
      id: binId,
      siteId: fileSet.siteId,
      partId,
      storeroom: row.storeroom,
      bin: row.bin,
      onHand,
      reserved: 0,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'stock_bin',
      action: 'create',
      record: binRec,
    });
    bump(row.file, 'created');

    if (onHand !== 0) {
      const unitCostCents = partIdToUnitCost.get(partId) ?? 0;
      const mvRec: PartMovementRecord = {
        id: tempId('mov'),
        siteId: fileSet.siteId,
        partId,
        stockBinId: binId,
        workOrderId: null,
        assetId: null,
        direction: 'opening_balance',
        quantity: onHand,
        unitCostCents,
        occurredAt: nowIso,
        reason: `Opening balance from ${fileSet.format} inventory_lines import`,
        externalSource: fileSet.format,
        externalId: `opening::${row.externalId}`,
      };
      plannedOperations.push({
        file: row.file,
        rowNumber: row.rowNumber,
        entityKind: 'part_movement',
        action: 'create',
        record: mvRec,
      });
      openingBalanceMovementsCreated++;
    }
  }

  // 5. PM Schedules (Rule 5: imported PMs start paused for review)
  const seenPmExtInBatch = new Set<string>();
  for (const row of stage.pms) {
    if (!row.externalId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: null,
        code: 'MISSING_EXTERNAL_ID',
        field: 'external_id',
        message: 'PM row is missing an external ID',
      });
      bump(row.file, 'errored');
      continue;
    }
    if (!row.name) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'MISSING_REQUIRED_FIELD',
        field: 'name',
        message: 'PM name is required',
      });
      bump(row.file, 'errored');
      continue;
    }

    const mode = normalizePmMode(row.modeRaw);
    const triggerKind = normalizePmTriggerKind(row.triggerKindRaw);
    if (!mode || !triggerKind) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_PM_CONFIG',
        field: 'mode/trigger_kind',
        message: `Invalid PM mode "${row.modeRaw}" or trigger "${row.triggerKindRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    const timeIntervalDays = row.timeIntervalDaysRaw ? parseStrictInt(row.timeIntervalDaysRaw) : null;
    const timeLeadDays = row.timeLeadDaysRaw ? parseStrictInt(row.timeLeadDaysRaw) : null;
    const meterInterval = row.meterIntervalRaw ? parseStrictFloat(row.meterIntervalRaw) : null;
    const meterLeadShare = row.meterLeadShareRaw ? parseStrictFloat(row.meterLeadShareRaw) : null;

    if (triggerKind === 'time' || triggerKind === 'whichever_first') {
      if (timeIntervalDays === null || timeIntervalDays <= 0) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'INVALID_PM_INTERVAL',
          field: 'time_interval_days',
          message: 'Time-based PM requires a positive time_interval_days',
        });
        bump(row.file, 'errored');
        continue;
      }
      if (timeLeadDays !== null && (timeLeadDays < 0 || timeLeadDays >= timeIntervalDays)) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'INVALID_PM_LEAD_TIME',
          field: 'time_lead_days',
          message: `PM lead time (${timeLeadDays}) must be shorter than interval (${timeIntervalDays}) per PM rule 4`,
        });
        bump(row.file, 'errored');
        continue;
      }
    }
    if (triggerKind === 'meter' || triggerKind === 'whichever_first') {
      if (meterInterval === null || meterInterval <= 0) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'INVALID_PM_INTERVAL',
          field: 'meter_interval',
          message: 'Meter-based PM requires a positive meter_interval',
        });
        bump(row.file, 'errored');
        continue;
      }
      if (meterLeadShare !== null && (meterLeadShare < 0 || meterLeadShare >= 1)) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'INVALID_PM_LEAD_TIME',
          field: 'meter_lead_share',
          message: `Meter lead share (${meterLeadShare}) must be in [0, 1)`,
        });
        bump(row.file, 'errored');
        continue;
      }
    }

    let assetId: string | null = null;
    if (row.assetExternalId) {
      const resolved = assetExtToId.get(row.assetExternalId);
      if (!resolved) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_ASSET_REFERENCE',
          field: 'asset_external_id',
          message: `Asset "${row.assetExternalId}" not found for PM`,
        });
        bump(row.file, 'errored');
        continue;
      }
      assetId = resolved;
    }

    let locationId: string | null = null;
    if (row.locationRef) {
      if (row.locationRef.kind === 'external_id') {
        locationId = locationExtToId.get(row.locationRef.value) ?? null;
      } else {
        const matches = locationNameToIds.get(row.locationRef.value.toLowerCase()) ?? [];
        locationId = matches.length === 1 ? matches[0] : null;
      }
      if (!locationId) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_LOCATION_REFERENCE',
          field: 'location',
          message: `Location "${row.locationRef.value}" not found for PM`,
        });
        bump(row.file, 'errored');
        continue;
      }
    }

    if (pmExtToId.has(row.externalId) || seenPmExtInBatch.has(row.externalId)) {
      bump(row.file, 'skippedDuplicate');
      continue;
    }

    seenPmExtInBatch.add(row.externalId);
    const undoneId = undonePmExtToId.get(row.externalId);
    const id = undoneId ?? tempId('pm');
    const action: 'create' | 'restore_undone' = undoneId ? 'restore_undone' : 'create';
    pmExtToId.set(row.externalId, id);
    const pmRec: PmScheduleRecord = {
      id,
      siteId: fileSet.siteId,
      assetId,
      locationId,
      name: row.name,
      mode,
      triggerKind,
      timeIntervalDays,
      timeLeadDays,
      meterInterval,
      meterLeadShare: meterLeadShare ?? (triggerKind === 'time' ? null : 0.1),
      status: 'paused_for_review',
      timeZone: row.timeZone,
      markedUndone: false,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'pm',
      action,
      record: pmRec,
    });
    bump(row.file, action === 'restore_undone' ? 'restoredFromUndone' : 'created');
  }

  // 6. Work Orders (Rule 6: closed WOs come in as Closed & marked imported without today's close-out fields)
  const seenWoExtInBatch = new Set<string>();
  const stagedValidWos: Array<{
    row: typeof stage.workOrders[number];
    id: string;
    action: 'create' | 'restore_undone';
    workType: WorkOrderRecord['workType'];
    status: WorkOrderRecord['status'];
    priority: 1 | 2 | 3 | 4;
    timeWorkedMinutes: number | null;
  }> = [];

  for (const row of stage.workOrders) {
    if (!row.externalId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: null,
        code: 'MISSING_EXTERNAL_ID',
        field: 'external_id',
        message: 'Work order row is missing an external ID',
      });
      bump(row.file, 'errored');
      continue;
    }
    if (!row.title) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'MISSING_REQUIRED_FIELD',
        field: 'title',
        message: 'Work order title is required',
      });
      bump(row.file, 'errored');
      continue;
    }

    const workType = normalizeWorkType(row.workTypeRaw);
    if (!workType) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_WORK_TYPE',
        field: 'work_type',
        message: `Unrecognized work type "${row.workTypeRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    const status = normalizeWorkOrderStatus(row.statusRaw, fileSet.format);
    if (!status) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_WORK_ORDER_STATUS',
        field: 'status',
        message: `Unrecognized work order status "${row.statusRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    const priority = parsePriority(row.priorityRaw);
    if (!priority) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_PRIORITY',
        field: 'priority',
        message: `Unrecognized priority "${row.priorityRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    const timeWorkedMinutes =
      row.timeWorkedMinutesRaw.trim() === '' ? null : parseStrictInt(row.timeWorkedMinutesRaw);
    if (row.timeWorkedMinutesRaw.trim() !== '' && (timeWorkedMinutes === null || timeWorkedMinutes < 0)) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_TIME_WORKED',
        field: 'time_worked_minutes',
        message: `Invalid time worked "${row.timeWorkedMinutesRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    if (woExtToId.has(row.externalId) || seenWoExtInBatch.has(row.externalId)) {
      bump(row.file, 'skippedDuplicate');
      continue;
    }

    seenWoExtInBatch.add(row.externalId);
    const undoneId = undoneWoExtToId.get(row.externalId);
    const id = undoneId ?? tempId('wo');
    const action: 'create' | 'restore_undone' = undoneId ? 'restore_undone' : 'create';
    woExtToId.set(row.externalId, id);
    stagedValidWos.push({ row, id, action, workType, status, priority, timeWorkedMinutes });
  }

  for (const { row, id, action, workType, status, priority, timeWorkedMinutes } of stagedValidWos) {
    let assetId: string | null = null;
    if (row.assetExternalId) {
      const resolved = assetExtToId.get(row.assetExternalId);
      if (!resolved) {
        woExtToId.delete(row.externalId);
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_ASSET_REFERENCE',
          field: 'asset_external_id',
          message: `Asset "${row.assetExternalId}" not found for work order`,
        });
        bump(row.file, 'errored');
        continue;
      }
      assetId = resolved;
    }

    let locationId: string | null = null;
    if (row.locationRef) {
      if (row.locationRef.kind === 'external_id') {
        locationId = locationExtToId.get(row.locationRef.value) ?? null;
      } else {
        const matches = locationNameToIds.get(row.locationRef.value.toLowerCase()) ?? [];
        locationId = matches.length === 1 ? matches[0] : null;
      }
      if (!locationId) {
        woExtToId.delete(row.externalId);
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_LOCATION_REFERENCE',
          field: 'location',
          message: `Location "${row.locationRef.value}" not found for work order`,
        });
        bump(row.file, 'errored');
        continue;
      }
    }

    let parentWorkOrderId: string | null = null;
    if (row.parentWorkOrderExternalId) {
      const resolved = woExtToId.get(row.parentWorkOrderExternalId);
      if (!resolved) {
        woExtToId.delete(row.externalId);
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_PARENT_WO_REFERENCE',
          field: 'parent_wo_external_id',
          message: `Parent work order "${row.parentWorkOrderExternalId}" not found`,
        });
        bump(row.file, 'errored');
        continue;
      }
      parentWorkOrderId = resolved;
    }

    let pmId: string | null = null;
    if (row.pmExternalId) {
      const resolved = pmExtToId.get(row.pmExternalId);
      if (!resolved) {
        woExtToId.delete(row.externalId);
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_PM_REFERENCE',
          field: 'pm_external_id',
          message: `PM "${row.pmExternalId}" not found for work order`,
        });
        bump(row.file, 'errored');
        continue;
      }
      pmId = resolved;
    }

    if (row.derivedPmHint) {
      warnings.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'MAINTAINX_RECURRENCE_REQUIRES_PM_REVIEW',
        message: `MaintainX recurrence/meter hint (${row.derivedPmHint.recurrence ?? '-'} / ${row.derivedPmHint.meterCondition ?? '-'}) captured for planner review; executable PM schedule not auto-activated`,
      });
    }

    const statusDates: Partial<Record<WorkOrderRecord['status'], string>> = {};
    if (row.createdAt) statusDates['Requested'] = row.createdAt;
    if (row.completedAt && (status === 'Complete' || status === 'Closed')) {
      statusDates[status] = row.completedAt;
    }

    const woRec: WorkOrderRecord = {
      id,
      siteId: fileSet.siteId,
      assetId,
      locationId,
      parentWorkOrderId,
      pmId,
      title: row.title,
      workType,
      status,
      priority,
      problem: row.problem,
      cause: row.cause,
      remedy: row.remedy,
      timeWorkedMinutes,
      statusDates,
      isHistoricalImport: true,
      markedUndone: false,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'work_order',
      action,
      record: woRec,
    });
    bump(row.file, action === 'restore_undone' ? 'restoredFromUndone' : 'created');
  }

  // 7. Part Movements
  const seenMoveExtInBatch = new Set<string>();
  for (const row of stage.partMovements) {
    if (!row.externalId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: null,
        code: 'MISSING_EXTERNAL_ID',
        field: 'external_id',
        message: 'Part movement row is missing an external ID',
      });
      bump(row.file, 'errored');
      continue;
    }

    const partId = partExtToId.get(row.partExternalId);
    if (!partId) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'BROKEN_PART_REFERENCE',
        field: 'part_external_id',
        message: `Part "${row.partExternalId}" not found for movement`,
      });
      bump(row.file, 'errored');
      continue;
    }

    const direction = normalizeMovementDirection(row.directionRaw);
    if (!direction) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_MOVEMENT_DIRECTION',
        field: 'direction',
        message: `Unrecognized movement direction "${row.directionRaw}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    const quantity = parseStrictInt(row.quantityRaw);
    const unitCostCents = parseStrictInt(row.unitCostCentsRaw);
    if (quantity === null || quantity === 0) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_QUANTITY',
        field: 'quantity',
        message: `Movement quantity must be a non-zero integer (got "${row.quantityRaw}")`,
      });
      bump(row.file, 'errored');
      continue;
    }
    if (unitCostCents === null || unitCostCents < 0) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_UNIT_COST',
        field: 'unit_cost',
        message: `Movement unit cost must be non-negative (got "${row.unitCostCentsRaw}")`,
      });
      bump(row.file, 'errored');
      continue;
    }

    let workOrderId: string | null = null;
    if (row.workOrderExternalId) {
      const resolved = woExtToId.get(row.workOrderExternalId);
      if (!resolved) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_WO_REFERENCE',
          field: 'work_order_external_id',
          message: `Work order "${row.workOrderExternalId}" not found for part movement`,
        });
        bump(row.file, 'errored');
        continue;
      }
      workOrderId = resolved;
    }

    let assetId: string | null = null;
    if (row.assetExternalId) {
      const resolved = assetExtToId.get(row.assetExternalId);
      if (!resolved) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_ASSET_REFERENCE',
          field: 'asset_external_id',
          message: `Asset "${row.assetExternalId}" not found for part movement`,
        });
        bump(row.file, 'errored');
        continue;
      }
      assetId = resolved;
    }

    if (moveExtToId.has(row.externalId) || seenMoveExtInBatch.has(row.externalId)) {
      bump(row.file, 'skippedDuplicate');
      continue;
    }

    seenMoveExtInBatch.add(row.externalId);
    const id = tempId('mov');
    moveExtToId.set(row.externalId, id);
    const mvRec: PartMovementRecord = {
      id,
      siteId: fileSet.siteId,
      partId,
      stockBinId: partIdToDefaultBinId.get(partId) ?? null,
      workOrderId,
      assetId,
      direction,
      quantity,
      unitCostCents,
      occurredAt: row.occurredAt || nowIso,
      reason: row.reason,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'part_movement',
      action: 'create',
      record: mvRec,
    });
    bump(row.file, 'created');
  }

  // 8. Purchase Orders — Rule 1: group multi-line PO rows by PO external ID first
  const poGroups = new Map<string, typeof stage.purchaseOrderRows>();
  const orphanPoRows: typeof stage.purchaseOrderRows = [];
  for (const row of stage.purchaseOrderRows) {
    if (!row.externalId) {
      orphanPoRows.push(row);
      continue;
    }
    const list = poGroups.get(row.externalId) ?? [];
    list.push(row);
    poGroups.set(row.externalId, list);
  }

  for (const row of orphanPoRows) {
    const acc = accountingByFile.get(row.file);
    if (acc) acc.sourceRecords++;
    errors.push({
      file: row.file,
      rowNumber: row.rowNumber,
      externalId: null,
      code: 'MISSING_REQUIRED_FIELD',
      field: 'PO ID',
      message: 'Purchase order row is missing PO ID',
    });
    bump(row.file, 'errored');
  }

  for (const [extId, rows] of poGroups.entries()) {
    const first = rows[0];
    const acc = accountingByFile.get(first.file);
    if (acc) acc.sourceRecords++;

    if (poExtToId.has(extId)) {
      bump(first.file, 'skippedDuplicate');
      continue;
    }

    const status = normalizePoStatus(first.statusRaw);
    if (!first.orderNumber || !status) {
      errors.push({
        file: first.file,
        rowNumber: first.rowNumber,
        externalId: extId,
        code: 'INVALID_PO_HEADER',
        field: 'PO Number / Status',
        message: `Invalid PO header for "${extId}"`,
      });
      bump(first.file, 'errored');
      continue;
    }

    const lines: PurchaseOrderLine[] = [];
    let poHasError = false;
    for (const row of rows) {
      const lineNumber = parseStrictInt(row.lineNumberRaw);
      const quantity = parseStrictInt(row.quantityRaw);
      const unitCostCents = parseStrictInt(row.unitCostCentsRaw);

      if (lineNumber === null || quantity === null || quantity <= 0 || unitCostCents === null || unitCostCents < 0) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: extId,
          code: 'INVALID_PO_LINE',
          field: 'quantity/unit_cost',
          message: `Invalid PO line values on PO "${first.orderNumber}"`,
        });
        poHasError = true;
        continue;
      }

      let partId: string | null = null;
      if (row.partExternalId) {
        const resolved = partExtToId.get(row.partExternalId);
        if (!resolved) {
          errors.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: extId,
            code: 'BROKEN_PART_REFERENCE',
            field: 'Part ID',
            message: `Part "${row.partExternalId}" not found for PO line`,
          });
          poHasError = true;
          continue;
        }
        partId = resolved;
      }

      lines.push({
        lineNumber,
        partId,
        description: row.description,
        quantity,
        unitCostCents,
      });
    }

    if (poHasError) {
      bump(first.file, 'errored');
      continue;
    }

    const id = tempId('po');
    poExtToId.set(extId, id);
    const newPo: PurchaseOrderRecord = {
      id,
      siteId: fileSet.siteId,
      orderNumber: first.orderNumber,
      vendor: first.vendor,
      status,
      lines,
      externalSource: fileSet.format,
      externalId: extId,
    };
    plannedOperations.push({
      file: first.file,
      rowNumber: first.rowNumber,
      entityKind: 'purchase_order',
      action: 'create',
      record: newPo,
    });
    bump(first.file, 'created');
  }

  // Finalize per-file & total record-based reconciliation (Rule 1)
  const files: FileRecordAccounting[] = [];
  let totalSourceFileLines = 0;
  let totalSourceRecords = 0;
  let totalCreated = 0;
  let totalRestoredFromUndone = 0;
  let totalSkippedDuplicate = 0;
  let totalErrored = 0;
  let allFilesReconcile = true;

  for (const acc of accountingByFile.values()) {
    const accounted =
      acc.created + acc.restoredFromUndone + acc.skippedDuplicate + acc.errored;
    acc.reconciles = accounted === acc.sourceRecords;
    if (!acc.reconciles) allFilesReconcile = false;
    files.push(acc);

    totalSourceFileLines += acc.sourceFileLines;
    totalSourceRecords += acc.sourceRecords;
    totalCreated += acc.created;
    totalRestoredFromUndone += acc.restoredFromUndone;
    totalSkippedDuplicate += acc.skippedDuplicate;
    totalErrored += acc.errored;
  }

  const reconciliation: ImportReconciliation = {
    totalSourceFileLines,
    totalSourceRecords,
    totalCreated,
    totalRestoredFromUndone,
    totalSkippedDuplicate,
    totalErrored,
    allFilesReconcile,
    files,
    derivedCounts: {
      openingBalanceMovementsCreated,
      stockBinsCreatedFromInlineParts,
    },
  };

  let canCommit = true;
  let blockReason: string | null = null;
  if (stage.parseErrors.length > 0 || !store.sites.has(fileSet.siteId)) {
    canCommit = false;
    blockReason = 'Fatal parse or site error prevents commit';
  }

  return {
    previewId: `prv-${fileSet.format}-${nowIso}`,
    format: fileSet.format,
    siteId: fileSet.siteId,
    canCommit,
    blockReason,
    errors,
    warnings,
    reconciliation,
    plannedOperations,
  };
}

export function commitImport(
  store: HumStore,
  preview: ImportPreview,
  actor = 'admin@hum.example',
  nowIso = '2026-12-02T12:00:00Z',
): ImportCommitResult {
  if (!preview.canCommit) {
    return {
      committed: false,
      batchId: null,
      reason: preview.blockReason ?? 'Preview is not committable',
      reconciliation: preview.reconciliation,
      errors: preview.errors,
      warnings: preview.warnings,
    };
  }

  const batchId = store.nextId('imp');
  const createdIds: Record<EntityKind, string[]> = {
    site: [],
    location: [],
    asset: [],
    part: [],
    stock_bin: [],
    pm: [],
    work_order: [],
    part_movement: [],
    purchase_order: [],
    photo: [],
    recording: [],
  };

  for (const op of preview.plannedOperations) {
    const col = store.getCollection(op.entityKind) as Map<string, { id: string }>;
    const rec = structuredClone(op.record) as { id: string };
    const before = op.action === 'restore_undone' ? structuredClone(col.get(rec.id) ?? null) : null;
    col.set(rec.id, rec);
    createdIds[op.entityKind].push(rec.id);
    store.recordAudit({
      siteId: preview.siteId,
      entityKind: op.entityKind,
      entityId: rec.id,
      action: op.action === 'restore_undone' ? 'import.restore_undone' : 'import.create',
      actor,
      occurredAt: nowIso,
      before,
      after: rec,
    });
  }

  const batch: ImportBatchRecord = {
    id: batchId,
    siteId: preview.siteId,
    format: preview.format,
    committedAt: nowIso,
    actor,
    undoneAt: null,
    createdIds,
    retainedUndoneIds: [],
  };
  store.importBatches.set(batchId, batch);
  store.recordAudit({
    siteId: preview.siteId,
    entityKind: 'import_batch',
    entityId: batchId,
    action: 'import.commit',
    actor,
    occurredAt: nowIso,
    before: null,
    after: { format: preview.format, reconciliation: preview.reconciliation },
  });

  return {
    committed: true,
    batchId,
    reason: null,
    reconciliation: preview.reconciliation,
    errors: preview.errors,
    warnings: preview.warnings,
  };
}

function findExternalUndoBlockers(store: HumStore, batch: ImportBatchRecord): UndoBlocker[] {
  const blockers: UndoBlocker[] = [];
  const inBatch = new Set<string>();
  for (const ids of Object.values(batch.createdIds)) {
    for (const id of ids) inBatch.add(id);
  }

  for (const loc of store.locations.values()) {
    if (inBatch.has(loc.id)) continue;
    if (loc.parentLocationId && inBatch.has(loc.parentLocationId)) {
      blockers.push({
        importedEntityKind: 'location',
        importedEntityId: loc.parentLocationId,
        dependentEntityKind: 'location',
        dependentEntityId: loc.id,
        reason: `Location ${loc.id} has parentLocationId=${loc.parentLocationId}`,
      });
    }
  }

  for (const asset of store.assets.values()) {
    if (inBatch.has(asset.id)) continue;
    if (asset.locationId && inBatch.has(asset.locationId)) {
      blockers.push({
        importedEntityKind: 'location',
        importedEntityId: asset.locationId,
        dependentEntityKind: 'asset',
        dependentEntityId: asset.id,
        reason: `Asset ${asset.id} sits in imported location ${asset.locationId}`,
      });
    }
    if (asset.parentAssetId && inBatch.has(asset.parentAssetId)) {
      blockers.push({
        importedEntityKind: 'asset',
        importedEntityId: asset.parentAssetId,
        dependentEntityKind: 'asset',
        dependentEntityId: asset.id,
        reason: `Asset ${asset.id} is a child of imported asset ${asset.parentAssetId}`,
      });
    }
  }

  for (const wo of store.workOrders.values()) {
    if (inBatch.has(wo.id)) continue;
    if (wo.assetId && inBatch.has(wo.assetId)) {
      blockers.push({
        importedEntityKind: 'asset',
        importedEntityId: wo.assetId,
        dependentEntityKind: 'work_order',
        dependentEntityId: wo.id,
        reason: `Post-import work order ${wo.id} references imported asset ${wo.assetId}`,
      });
    }
    if (wo.pmId && inBatch.has(wo.pmId)) {
      blockers.push({
        importedEntityKind: 'pm',
        importedEntityId: wo.pmId,
        dependentEntityKind: 'work_order',
        dependentEntityId: wo.id,
        reason: `Post-import work order ${wo.id} references imported PM ${wo.pmId}`,
      });
    }
    if (wo.parentWorkOrderId && inBatch.has(wo.parentWorkOrderId)) {
      blockers.push({
        importedEntityKind: 'work_order',
        importedEntityId: wo.parentWorkOrderId,
        dependentEntityKind: 'work_order',
        dependentEntityId: wo.id,
        reason: `Post-import work order ${wo.id} references imported parent WO ${wo.parentWorkOrderId}`,
      });
    }
  }

  for (const mv of store.partMovements.values()) {
    if (inBatch.has(mv.id)) continue;
    if (inBatch.has(mv.partId)) {
      blockers.push({
        importedEntityKind: 'part',
        importedEntityId: mv.partId,
        dependentEntityKind: 'part_movement',
        dependentEntityId: mv.id,
        reason: `Post-import movement ${mv.id} references imported part ${mv.partId}`,
      });
    }
    if (mv.workOrderId && inBatch.has(mv.workOrderId)) {
      blockers.push({
        importedEntityKind: 'work_order',
        importedEntityId: mv.workOrderId,
        dependentEntityKind: 'part_movement',
        dependentEntityId: mv.id,
        reason: `Post-import movement ${mv.id} references imported WO ${mv.workOrderId}`,
      });
    }
  }

  return blockers;
}

/**
 * Rule 2 (PR #46): Compute the transitive closure of same-batch records linked from
 * any Retired asset or Cancelled work order in this batch so no kept record is left
 * with a broken link.
 */
function computeRetainedUndoneClosure(store: HumStore, batch: ImportBatchRecord): Map<string, string> {
  const inBatch = new Set<string>();
  for (const ids of Object.values(batch.createdIds)) {
    for (const id of ids) inBatch.add(id);
  }

  const retainedReason = new Map<string, string>();
  const queue: string[] = [];

  const enqueue = (id: string | null, reason: string) => {
    if (!id || !inBatch.has(id) || retainedReason.has(id)) return;
    retainedReason.set(id, reason);
    queue.push(id);
  };

  for (const id of batch.createdIds.asset) {
    const asset = store.assets.get(id);
    if (asset && asset.state === 'Retired') {
      enqueue(id, 'Import rule 2 / Asset rule 3: Retired asset kept, marked undone and hidden');
    }
  }
  for (const id of batch.createdIds.work_order) {
    const wo = store.workOrders.get(id);
    if (wo && wo.status === 'Cancelled') {
      enqueue(id, 'Import rule 2 / WO rule 1: Cancelled work order kept, marked undone and hidden');
    }
  }

  while (queue.length > 0) {
    const id = queue.shift()!;
    const wo = store.workOrders.get(id);
    if (wo) {
      enqueue(wo.assetId, `Import rule 2: same-batch asset linked from retained work order ${id}`);
      enqueue(wo.locationId, `Import rule 2: same-batch location linked from retained work order ${id}`);
      enqueue(wo.parentWorkOrderId, `Import rule 2: same-batch parent WO linked from retained work order ${id}`);
      enqueue(wo.pmId, `Import rule 2: same-batch PM linked from retained work order ${id}`);
      continue;
    }
    const pm = store.pms.get(id);
    if (pm) {
      enqueue(pm.assetId, `Import rule 2: same-batch asset linked from retained PM ${id}`);
      enqueue(pm.locationId, `Import rule 2: same-batch location linked from retained PM ${id}`);
      continue;
    }
    const asset = store.assets.get(id);
    if (asset) {
      enqueue(asset.locationId, `Import rule 2: same-batch location linked from retained asset ${id}`);
      enqueue(asset.parentAssetId, `Import rule 2: same-batch parent asset linked from retained asset ${id}`);
      continue;
    }
    const loc = store.locations.get(id);
    if (loc) {
      enqueue(loc.parentLocationId, `Import rule 2: same-batch parent location linked from retained location ${id}`);
    }
  }

  return retainedReason;
}

/**
 * Rule 2 (PR #46): Undo removes everything a batch created, as long as nothing made since
 * depends on it. If something does, undo is blocked and shows what depends on it.
 * Undo never hard-deletes a Retired asset or a Cancelled work order, nor any record from
 * the same batch that one of them links to (its parent, its location, the asset a work
 * order belongs to). Those stay, marked as undone and hidden from everyday lists, so no
 * kept record is left with a broken link.
 */
export function undoImport(
  store: HumStore,
  batchId: string,
  actor = 'admin@hum.example',
  nowIso = '2026-12-02T12:05:00Z',
): UndoResult {
  const batch = store.importBatches.get(batchId);
  if (!batch) {
    return {
      undone: false,
      batchId,
      reason: `Import batch "${batchId}" not found`,
      removedCount: 0,
      retainedUndoneCount: 0,
      blockers: [],
    };
  }
  if (batch.undoneAt) {
    return {
      undone: false,
      batchId,
      reason: `Import batch "${batchId}" was already undone at ${batch.undoneAt}`,
      removedCount: 0,
      retainedUndoneCount: 0,
      blockers: [],
    };
  }

  const blockers = findExternalUndoBlockers(store, batch);
  if (blockers.length > 0) {
    return {
      undone: false,
      batchId,
      reason: `Undo blocked: ${blockers.length} post-import reference(s) depend on records in this batch`,
      removedCount: 0,
      retainedUndoneCount: 0,
      blockers,
    };
  }

  const retainedReasons = computeRetainedUndoneClosure(store, batch);

  const deleteOrder: EntityKind[] = [
    'recording',
    'photo',
    'purchase_order',
    'part_movement',
    'work_order',
    'pm',
    'stock_bin',
    'part',
    'asset',
    'location',
  ];

  let removedCount = 0;
  let retainedUndoneCount = 0;

  for (const kind of deleteOrder) {
    const col = store.getCollection(kind) as Map<string, { id: string }>;
    for (const id of batch.createdIds[kind]) {
      const existing = col.get(id);
      if (!existing) continue;

      const reason = retainedReasons.get(id);
      if (reason) {
        const before = structuredClone(existing);
        if (kind === 'location' || kind === 'asset' || kind === 'pm' || kind === 'work_order') {
          (existing as { markedUndone: boolean }).markedUndone = true;
        }
        batch.retainedUndoneIds.push({ entityKind: kind, id, reason });
        retainedUndoneCount++;
        store.recordAudit({
          siteId: batch.siteId,
          entityKind: kind,
          entityId: id,
          action: 'import.undo_marked',
          actor,
          occurredAt: nowIso,
          before,
          after: structuredClone(existing),
        });
        continue;
      }

      col.delete(id);
      removedCount++;
      store.recordAudit({
        siteId: batch.siteId,
        entityKind: kind,
        entityId: id,
        action: 'import.undo_delete',
        actor,
        occurredAt: nowIso,
        before: existing,
        after: null,
      });
    }
  }

  batch.undoneAt = nowIso;
  store.recordAudit({
    siteId: batch.siteId,
    entityKind: 'import_batch',
    entityId: batchId,
    action: 'import.undo',
    actor,
    occurredAt: nowIso,
    before: null,
    after: { removedCount, retainedUndoneCount },
  });

  return {
    undone: true,
    batchId,
    reason: null,
    removedCount,
    retainedUndoneCount,
    blockers: [],
  };
}
