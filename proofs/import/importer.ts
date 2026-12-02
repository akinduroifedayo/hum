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
  FileRowAccounting,
  ImportBatchRecord,
  ImportCommitResult,
  ImportError,
  ImportFileSet,
  ImportPreview,
  ImportReconciliation,
  ImportSpecPolicy,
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

export function previewImport(
  store: HumStore,
  fileSet: ImportFileSet,
  policy: ImportSpecPolicy,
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

  const accountingByFile = new Map<string, FileRowAccounting>();
  for (const meta of stage.fileMeta) {
    accountingByFile.set(meta.file, {
      file: meta.file,
      entityKind: meta.entityKind,
      sourceDataRows: meta.sourceDataRows,
      created: 0,
      updated: 0,
      mergedIntoParent: 0,
      skippedDuplicate: 0,
      errored: 0,
      reconciles: false,
    });
  }

  const bump = (
    file: string,
    field: 'created' | 'updated' | 'mergedIntoParent' | 'skippedDuplicate' | 'errored',
  ) => {
    const acc = accountingByFile.get(file);
    if (acc) acc[field]++;
  };

  // Virtual ID registries for cross-file resolution during preview (no store mutation!)
  let previewSeq = 0;
  const tempId = (prefix: string) => `${prefix}-imp-${String(++previewSeq).padStart(5, '0')}`;

  const locationExtToId = new Map<string, string>();
  const locationNameToIds = new Map<string, string[]>();
  for (const loc of store.locations.values()) {
    if (loc.siteId !== fileSet.siteId) continue;
    if (loc.externalSource === fileSet.format && loc.externalId) {
      locationExtToId.set(loc.externalId, loc.id);
    }
    const list = locationNameToIds.get(loc.name.toLowerCase()) ?? [];
    list.push(loc.id);
    locationNameToIds.set(loc.name.toLowerCase(), list);
  }

  const assetExtToId = new Map<string, string>();
  const assetNameToIds = new Map<string, string[]>();
  for (const asset of store.assets.values()) {
    if (asset.siteId !== fileSet.siteId) continue;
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
  for (const pm of store.pms.values()) {
    if (pm.siteId !== fileSet.siteId) continue;
    if (pm.externalSource === fileSet.format && pm.externalId) {
      pmExtToId.set(pm.externalId, pm.id);
    }
  }

  const woExtToId = new Map<string, string>();
  for (const wo of store.workOrders.values()) {
    if (wo.siteId !== fileSet.siteId) continue;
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

  // 1. Locations (two-pass so parent locations can appear in any order)
  const seenLocExtInBatch = new Set<string>();
  const validLocRows: Array<{ row: typeof stage.locations[number]; id: string; action: 'create' | 'update' }> = [];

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

    const existingId = locationExtToId.get(row.externalId);
    const isDup = existingId !== undefined || seenLocExtInBatch.has(row.externalId);
    if (isDup) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'external_id',
          message: `Duplicate location external ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      // update
      const targetId = existingId!;
      validLocRows.push({ row, id: targetId, action: 'update' });
      continue;
    }

    seenLocExtInBatch.add(row.externalId);
    const id = tempId('loc');
    locationExtToId.set(row.externalId, id);
    const list = locationNameToIds.get(row.name.toLowerCase()) ?? [];
    list.push(id);
    locationNameToIds.set(row.name.toLowerCase(), list);
    validLocRows.push({ row, id, action: 'create' });
  }

  for (const item of validLocRows) {
    const { row, id, action } = item;
    let parentLocationId: string | null = null;
    if (row.parentExternalId) {
      const resolved = locationExtToId.get(row.parentExternalId);
      if (!resolved) {
        if (action === 'create') {
          locationExtToId.delete(row.externalId);
          const list = locationNameToIds.get(row.name.toLowerCase());
          if (list) {
            const filtered = list.filter((x) => x !== id);
            if (filtered.length === 0) locationNameToIds.delete(row.name.toLowerCase());
            else locationNameToIds.set(row.name.toLowerCase(), filtered);
          }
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
    bump(row.file, action === 'create' ? 'created' : 'updated');
  }

  // 2. Assets (pass 1: validate fields & register IDs/names; pass 2: resolve parent & location)
  const seenAssetExtInBatch = new Set<string>();
  const stagedValidAssets: Array<{
    row: typeof stage.assets[number];
    id: string;
    action: 'create' | 'update';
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

    const existingId = assetExtToId.get(row.externalId);
    const isDup = existingId !== undefined || seenAssetExtInBatch.has(row.externalId);
    if (isDup) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'external_id',
          message: `Duplicate asset external ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      stagedValidAssets.push({
        row,
        id: existingId!,
        action: 'update',
        state,
        criticality: crit,
      });
      continue;
    }

    seenAssetExtInBatch.add(row.externalId);
    const id = tempId('ast');
    assetExtToId.set(row.externalId, id);
    const list = assetNameToIds.get(row.name.toLowerCase()) ?? [];
    list.push(id);
    assetNameToIds.set(row.name.toLowerCase(), list);
    stagedValidAssets.push({ row, id, action: 'create', state, criticality: crit });
  }

  const removeStagedAsset = (externalId: string, name: string, id: string, action: 'create' | 'update') => {
    if (action !== 'create') return;
    assetExtToId.delete(externalId);
    const list = assetNameToIds.get(name.toLowerCase());
    if (list) {
      const filtered = list.filter((x) => x !== id);
      if (filtered.length === 0) assetNameToIds.delete(name.toLowerCase());
      else assetNameToIds.set(name.toLowerCase(), filtered);
    }
  };

  for (const item of stagedValidAssets) {
    const { row, id, action, state, criticality } = item;

    let locationId: string | null = null;
    if (row.locationRef) {
      if (row.locationRef.kind === 'external_id') {
        const resolved = locationExtToId.get(row.locationRef.value);
        if (!resolved) {
          removeStagedAsset(row.externalId, row.name, id, action);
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
        } else if (matches.length === 0) {
          removeStagedAsset(row.externalId, row.name, id, action);
          errors.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: 'BROKEN_LOCATION_REFERENCE',
            field: 'location',
            message: `Location name "${row.locationRef.value}" not found`,
          });
          bump(row.file, 'errored');
          continue;
        } else {
          warnings.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: 'AMBIGUOUS_LOCATION_NAME',
            message: `Location name "${row.locationRef.value}" matched ${matches.length} locations; left unlinked`,
          });
        }
      }
    }

    let parentAssetId: string | null = null;
    if (row.parentAssetRef) {
      if (row.parentAssetRef.kind === 'external_id') {
        const resolved = assetExtToId.get(row.parentAssetRef.value);
        if (!resolved) {
          removeStagedAsset(row.externalId, row.name, id, action);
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
        // MaintainX parent-by-name lookup (SP-3)
        const matches = assetNameToIds.get(row.parentAssetRef.value.toLowerCase()) ?? [];
        if (matches.length === 1) {
          parentAssetId = matches[0];
        } else if (matches.length === 0) {
          removeStagedAsset(row.externalId, row.name, id, action);
          errors.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: 'BROKEN_PARENT_REFERENCE',
            field: 'Parent',
            message: `Parent asset name "${row.parentAssetRef.value}" not found`,
          });
          bump(row.file, 'errored');
          continue;
        } else {
          if (policy.ambiguousParentName === 'error') {
            removeStagedAsset(row.externalId, row.name, id, action);
            errors.push({
              file: row.file,
              rowNumber: row.rowNumber,
              externalId: row.externalId,
              code: 'AMBIGUOUS_PARENT_NAME',
              field: 'Parent',
              message: `Parent asset name "${row.parentAssetRef.value}" matched ${matches.length} assets`,
            });
            bump(row.file, 'errored');
            continue;
          }
          warnings.push({
            file: row.file,
            rowNumber: row.rowNumber,
            externalId: row.externalId,
            code: 'AMBIGUOUS_PARENT_NAME',
            message: `Parent asset name "${row.parentAssetRef.value}" matched ${matches.length} assets; imported unlinked for manual review`,
          });
          parentAssetId = null;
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
    bump(row.file, action === 'create' ? 'created' : 'updated');
  }

  // 3. Parts (plus inline stock bin & optional opening_balance movement)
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

    const existingId = partExtToId.get(row.externalId);
    const isDup = existingId !== undefined || seenPartExtInBatch.has(row.externalId);
    if (isDup) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'external_id',
          message: `Duplicate part external ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      const updatedPart: PartRecord = {
        id: existingId!,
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
      partIdToUnitCost.set(existingId!, unitCostCents);
      plannedOperations.push({
        file: row.file,
        rowNumber: row.rowNumber,
        entityKind: 'part',
        action: 'update',
        record: updatedPart,
      });
      bump(row.file, 'updated');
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

      if (policy.openingStockLedgerMode === 'emit_opening_balance_movement' && inlineOnHand !== 0) {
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

    const existingId = binExtToId.get(row.externalId);
    const isDup = existingId !== undefined || seenBinExtInBatch.has(row.externalId);
    if (isDup) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'Inventory Line ID',
          message: `Duplicate inventory line ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      const updatedBin: StockBinRecord = {
        id: existingId!,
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
        action: 'update',
        record: updatedBin,
      });
      bump(row.file, 'updated');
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

    if (policy.openingStockLedgerMode === 'emit_opening_balance_movement' && onHand !== 0) {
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

  // 5. PM Schedules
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

    // PM rule 4: lead time must be strictly shorter than interval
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

    const existingId = pmExtToId.get(row.externalId);
    const isDup = existingId !== undefined || seenPmExtInBatch.has(row.externalId);
    if (isDup) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'external_id',
          message: `Duplicate PM external ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      const updatedPm: PmScheduleRecord = {
        id: existingId!,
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
        status: row.sourceNote === 'paused_in_source' ? 'paused_for_review' : policy.importedPmInitialStatus,
        timeZone: row.timeZone,
        externalSource: fileSet.format,
        externalId: row.externalId,
      };
      plannedOperations.push({
        file: row.file,
        rowNumber: row.rowNumber,
        entityKind: 'pm',
        action: 'update',
        record: updatedPm,
      });
      bump(row.file, 'updated');
      continue;
    }

    seenPmExtInBatch.add(row.externalId);
    const id = tempId('pm');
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
      status: row.sourceNote === 'paused_in_source' ? 'paused_for_review' : policy.importedPmInitialStatus,
      timeZone: row.timeZone,
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'pm',
      action: 'create',
      record: pmRec,
    });
    bump(row.file, 'created');
  }

  // 6. Work Orders (pass 1: validate + allocate IDs; pass 2: resolve parent WO & links)
  const seenWoExtInBatch = new Set<string>();
  const stagedValidWos: Array<{
    row: typeof stage.workOrders[number];
    id: string;
    action: 'create' | 'update';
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

    const status = normalizeWorkOrderStatus(row.statusRaw);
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

    // SP-4: Historical Closed Breakdown/Corrective WOs vs WO rule 11 required close-out fields
    const isClosedOrComplete = status === 'Complete' || status === 'Closed';
    const requiresCloseout = workType === 'Breakdown' || workType === 'Corrective';
    if (
      isClosedOrComplete &&
      requiresCloseout &&
      (!row.problem || !row.cause || !row.remedy || timeWorkedMinutes === null)
    ) {
      if (policy.historicalWorkOrderCloseoutValidation === 'strict_v1') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'MISSING_CLOSEOUT_FIELDS',
          field: 'problem/cause/remedy/time_worked',
          message: `Closed/Complete ${workType} work order is missing required WO rule 11 close-out fields`,
        });
        bump(row.file, 'errored');
        continue;
      }
      warnings.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'HISTORICAL_CLOSEOUT_INCOMPLETE',
        message: `Historical ${status} ${workType} work order imported without full V1 problem/cause/remedy/time fields`,
      });
    }

    const existingId = woExtToId.get(row.externalId);
    const isDup = existingId !== undefined || seenWoExtInBatch.has(row.externalId);
    if (isDup) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'external_id',
          message: `Duplicate work order external ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      stagedValidWos.push({
        row,
        id: existingId!,
        action: 'update',
        workType,
        status,
        priority,
        timeWorkedMinutes,
      });
      continue;
    }

    seenWoExtInBatch.add(row.externalId);
    const id = tempId('wo');
    woExtToId.set(row.externalId, id);
    stagedValidWos.push({
      row,
      id,
      action: 'create',
      workType,
      status,
      priority,
      timeWorkedMinutes,
    });
  }

  for (const item of stagedValidWos) {
    const { row, id, action, workType, status, priority, timeWorkedMinutes } = item;

    let assetId: string | null = null;
    if (row.assetExternalId) {
      const resolved = assetExtToId.get(row.assetExternalId);
      if (!resolved) {
        if (action === 'create') woExtToId.delete(row.externalId);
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
        if (action === 'create') woExtToId.delete(row.externalId);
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
        if (action === 'create') woExtToId.delete(row.externalId);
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
        if (action === 'create') woExtToId.delete(row.externalId);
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
    bump(row.file, action === 'create' ? 'created' : 'updated');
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

    const existingId = moveExtToId.get(row.externalId);
    const isDup = existingId !== undefined || seenMoveExtInBatch.has(row.externalId);
    if (isDup) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'external_id',
          message: `Duplicate part movement external ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      // update
      const updatedMv: PartMovementRecord = {
        id: existingId!,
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
        action: 'update',
        record: updatedMv,
      });
      bump(row.file, 'updated');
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

  // 8. Purchase Orders (grouped by PO ID so repeated MaintainX header rows don't double-count POs)
  const batchPoByExtId = new Map<string, PurchaseOrderRecord>();
  for (const row of stage.purchaseOrderRows) {
    if (!row.externalId || !row.orderNumber) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId || null,
        code: 'MISSING_REQUIRED_FIELD',
        field: 'PO ID / PO Number',
        message: 'Purchase order row requires PO ID and PO Number',
      });
      bump(row.file, 'errored');
      continue;
    }
    const status = normalizePoStatus(row.statusRaw);
    const lineNumber = parseStrictInt(row.lineNumberRaw);
    const quantity = parseStrictInt(row.quantityRaw);
    const unitCostCents = parseStrictInt(row.unitCostCentsRaw);

    if (!status || lineNumber === null || quantity === null || quantity <= 0 || unitCostCents === null || unitCostCents < 0) {
      errors.push({
        file: row.file,
        rowNumber: row.rowNumber,
        externalId: row.externalId,
        code: 'INVALID_PO_LINE',
        field: 'status/quantity/unit_cost',
        message: `Invalid PO line values on PO "${row.orderNumber}"`,
      });
      bump(row.file, 'errored');
      continue;
    }

    let partId: string | null = null;
    if (row.partExternalId) {
      const resolved = partExtToId.get(row.partExternalId);
      if (!resolved) {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'BROKEN_PART_REFERENCE',
          field: 'Part ID',
          message: `Part "${row.partExternalId}" not found for PO line`,
        });
        bump(row.file, 'errored');
        continue;
      }
      partId = resolved;
    }

    const line: PurchaseOrderLine = {
      lineNumber,
      partId,
      description: row.description,
      quantity,
      unitCostCents,
    };

    const inBatch = batchPoByExtId.get(row.externalId);
    if (inBatch) {
      inBatch.lines.push(line);
      plannedOperations.push({
        file: row.file,
        rowNumber: row.rowNumber,
        entityKind: 'purchase_order',
        action: 'merge_po_line',
        record: { poId: inBatch.id, line },
      });
      bump(row.file, 'mergedIntoParent');
      continue;
    }

    const existingId = poExtToId.get(row.externalId);
    if (existingId) {
      if (policy.duplicateExternalId === 'error') {
        errors.push({
          file: row.file,
          rowNumber: row.rowNumber,
          externalId: row.externalId,
          code: 'DUPLICATE_EXTERNAL_ID',
          field: 'PO ID',
          message: `Duplicate PO external ID "${row.externalId}"`,
        });
        bump(row.file, 'errored');
        continue;
      }
      if (policy.duplicateExternalId === 'skip') {
        bump(row.file, 'skippedDuplicate');
        continue;
      }
      const updatedPo: PurchaseOrderRecord = {
        id: existingId,
        siteId: fileSet.siteId,
        orderNumber: row.orderNumber,
        vendor: row.vendor,
        status,
        lines: [line],
        externalSource: fileSet.format,
        externalId: row.externalId,
      };
      batchPoByExtId.set(row.externalId, updatedPo);
      plannedOperations.push({
        file: row.file,
        rowNumber: row.rowNumber,
        entityKind: 'purchase_order',
        action: 'update',
        record: updatedPo,
      });
      bump(row.file, 'updated');
      continue;
    }

    const id = tempId('po');
    poExtToId.set(row.externalId, id);
    const newPo: PurchaseOrderRecord = {
      id,
      siteId: fileSet.siteId,
      orderNumber: row.orderNumber,
      vendor: row.vendor,
      status,
      lines: [line],
      externalSource: fileSet.format,
      externalId: row.externalId,
    };
    batchPoByExtId.set(row.externalId, newPo);
    plannedOperations.push({
      file: row.file,
      rowNumber: row.rowNumber,
      entityKind: 'purchase_order',
      action: 'create',
      record: newPo,
    });
    bump(row.file, 'created');
  }

  // Finalize per-file & total reconciliation
  const files: FileRowAccounting[] = [];
  let totalSourceDataRows = 0;
  let totalCreated = 0;
  let totalUpdated = 0;
  let totalMergedIntoParent = 0;
  let totalSkippedDuplicate = 0;
  let totalErrored = 0;
  let allFilesReconcile = true;

  for (const acc of accountingByFile.values()) {
    const accounted =
      acc.created + acc.updated + acc.mergedIntoParent + acc.skippedDuplicate + acc.errored;
    acc.reconciles = accounted === acc.sourceDataRows;
    if (!acc.reconciles) allFilesReconcile = false;
    files.push(acc);

    totalSourceDataRows += acc.sourceDataRows;
    totalCreated += acc.created;
    totalUpdated += acc.updated;
    totalMergedIntoParent += acc.mergedIntoParent;
    totalSkippedDuplicate += acc.skippedDuplicate;
    totalErrored += acc.errored;
  }

  const reconciliation: ImportReconciliation = {
    totalSourceDataRows,
    totalCreated,
    totalUpdated,
    totalMergedIntoParent,
    totalSkippedDuplicate,
    totalErrored,
    allFilesReconcile,
    files,
    derivedCounts: {
      openingBalanceMovementsCreated,
      stockBinsCreated: stockBinsCreatedFromInlineParts,
    },
  };

  let canCommit = true;
  let blockReason: string | null = null;
  if (stage.parseErrors.length > 0 || !store.sites.has(fileSet.siteId)) {
    canCommit = false;
    blockReason = 'Fatal parse or site error prevents commit';
  } else if (policy.errorMode === 'all_or_nothing' && errors.length > 0) {
    canCommit = false;
    blockReason = `Policy all_or_nothing blocks commit with ${errors.length} row error(s)`;
  }

  return {
    previewId: `prv-${fileSet.format}-${nowIso}`,
    format: fileSet.format,
    siteId: fileSet.siteId,
    policy,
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
    recording: [],
  };
  const updatedSnapshots: ImportBatchRecord['updatedSnapshots'] = [];

  for (const op of preview.plannedOperations) {
    if (op.action === 'merge_po_line') {
      // Line was already pushed onto the planned PO object before commit
      continue;
    }

    const col = store.getCollection(op.entityKind) as Map<string, { id: string }>;
    const rec = structuredClone(op.record) as { id: string };

    if (op.action === 'update') {
      const before = structuredClone(col.get(rec.id) ?? null);
      updatedSnapshots.push({
        entityKind: op.entityKind,
        id: rec.id,
        before,
      });
      col.set(rec.id, rec);
      store.recordAudit({
        siteId: preview.siteId,
        entityKind: op.entityKind,
        entityId: rec.id,
        action: 'import.update',
        actor,
        occurredAt: nowIso,
        before,
        after: rec,
      });
    } else {
      col.set(rec.id, rec);
      createdIds[op.entityKind].push(rec.id);
      store.recordAudit({
        siteId: preview.siteId,
        entityKind: op.entityKind,
        entityId: rec.id,
        action: 'import.create',
        actor,
        occurredAt: nowIso,
        before: null,
        after: rec,
      });
    }
  }

  const batch: ImportBatchRecord = {
    id: batchId,
    siteId: preview.siteId,
    format: preview.format,
    committedAt: nowIso,
    actor,
    undoneAt: null,
    createdIds,
    updatedSnapshots,
    tombstonedImmutableIds: [],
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

  // Check if any record NOT created by this batch references a record created by this batch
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

export function undoImport(
  store: HumStore,
  batchId: string,
  policy: ImportSpecPolicy,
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
      restoredUpdatedCount: 0,
      tombstonedImmutableCount: 0,
      blockers: [],
    };
  }
  if (batch.undoneAt) {
    return {
      undone: false,
      batchId,
      reason: `Import batch "${batchId}" was already undone at ${batch.undoneAt}`,
      removedCount: 0,
      restoredUpdatedCount: 0,
      tombstonedImmutableCount: 0,
      blockers: [],
    };
  }

  const blockers = findExternalUndoBlockers(store, batch);
  if (blockers.length > 0 && policy.undoPolicy === 'block_if_referenced') {
    return {
      undone: false,
      batchId,
      reason: `Undo blocked: ${blockers.length} post-import reference(s) depend on records in this batch`,
      removedCount: 0,
      restoredUpdatedCount: 0,
      tombstonedImmutableCount: 0,
      blockers,
    };
  }

  // Delete in reverse dependency order
  const deleteOrder: EntityKind[] = [
    'recording',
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
  let tombstonedImmutableCount = 0;

  for (const kind of deleteOrder) {
    const col = store.getCollection(kind) as Map<string, { id: string }>;
    for (const id of batch.createdIds[kind]) {
      const existing = col.get(id);
      if (!existing) continue;

      // SP-2: Check "never deleted" rules (Retired assets, Cancelled WOs)
      const isImmutableAsset =
        kind === 'asset' && (existing as AssetRecord).state === 'Retired';
      const isImmutableWo =
        kind === 'work_order' && (existing as WorkOrderRecord).status === 'Cancelled';

      if ((isImmutableAsset || isImmutableWo) && policy.undoImmutableRecords === 'preserve_tombstone_audit') {
        batch.tombstonedImmutableIds.push({
          entityKind: kind as 'asset' | 'work_order',
          id,
          reason: isImmutableAsset
            ? 'Asset rule 3: Retired assets are never deleted; kept with undo tombstone in audit trail'
            : 'WO rule 1: Cancelled work orders are never deleted; kept with undo tombstone in audit trail',
        });
        tombstonedImmutableCount++;
        store.recordAudit({
          siteId: batch.siteId,
          entityKind: kind,
          entityId: id,
          action: 'import.undo_tombstone',
          actor,
          occurredAt: nowIso,
          before: existing,
          after: existing,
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

  let restoredUpdatedCount = 0;
  for (const snap of [...batch.updatedSnapshots].reverse()) {
    const col = store.getCollection(snap.entityKind) as Map<string, { id: string }>;
    const current = col.get(snap.id) ?? null;
    if (snap.before) {
      col.set(snap.id, structuredClone(snap.before) as { id: string });
      restoredUpdatedCount++;
      store.recordAudit({
        siteId: batch.siteId,
        entityKind: snap.entityKind,
        entityId: snap.id,
        action: 'import.undo_restore',
        actor,
        occurredAt: nowIso,
        before: current,
        after: snap.before,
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
    after: { removedCount, restoredUpdatedCount, tombstonedImmutableCount },
  });

  return {
    undone: true,
    batchId,
    reason: null,
    removedCount,
    restoredUpdatedCount,
    tombstonedImmutableCount,
    blockers,
  };
}
