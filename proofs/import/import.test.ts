import assert from 'node:assert/strict';
import test from 'node:test';
import { serializeCsv } from './csv.ts';
import { exportFullBackup, restoreFullBackup, sha256Hex, verifyRestoreParity } from './exporter.ts';
import { buildHumCsvDataset, buildMaintainXDataset, buildUpKeepDataset } from './fixtures.ts';
import { commitImport, previewImport, undoImport } from './importer.ts';
import { HumStore } from './store.ts';
import { RECOMMENDED_SPEC_POLICY, type ImportSpecPolicy, type VoiceRecordingRecord } from './types.ts';

function createSeededStore(): HumStore {
  const store = new HumStore();
  store.addSite({
    id: 'site-northbend',
    name: 'Northbend Bottling',
    timeZone: 'America/Chicago',
    currency: 'USD',
  });
  store.addSite({
    id: 'site-eastmill',
    name: 'East Mill',
    timeZone: 'America/New_York',
    currency: 'USD',
  });
  store.addSite({
    id: 'site-westcold',
    name: 'West Cold Storage',
    timeZone: 'America/Denver',
    currency: 'USD',
  });
  return store;
}

test('Hum CSV: preview does not mutate store, error report captures bad rows, commit reconciles 100%, and undo reverses cleanly', () => {
  const store = createSeededStore();
  const dataset = buildHumCsvDataset('site-northbend');

  const preview = previewImport(store, dataset, RECOMMENDED_SPEC_POLICY);

  // Preview must not mutate store
  assert.equal(store.locations.size, 0);
  assert.equal(store.assets.size, 0);
  assert.equal(store.parts.size, 0);

  // Error report must capture all 4 intentional errors with file + rowNumber + code
  assert.equal(preview.errors.length, 4);
  const errorCodes = preview.errors.map((e) => e.code).sort();
  assert.deepEqual(errorCodes, [
    'BROKEN_PARENT_REFERENCE',
    'INVALID_ASSET_STATE',
    'INVALID_PM_LEAD_TIME',
    'INVALID_WORK_TYPE',
  ]);
  assert.equal(preview.reconciliation.allFilesReconcile, true);
  assert.equal(preview.reconciliation.totalSourceDataRows, 23);
  assert.equal(preview.reconciliation.totalCreated, 19);
  assert.equal(preview.reconciliation.totalErrored, 4);

  // Commit
  const commit = commitImport(store, preview);
  assert.equal(commit.committed, true);
  assert.ok(commit.batchId);
  assert.equal(store.locations.size, 4);
  assert.equal(store.assets.size, 5);
  assert.equal(store.parts.size, 3);
  assert.equal(store.stockBins.size, 3);
  assert.equal(store.pms.size, 2);
  assert.equal(store.workOrders.size, 3);
  // 2 imported part movements + 3 derived opening_balance movements
  assert.equal(store.partMovements.size, 5);

  // Verify 3-level asset hierarchy links (Case Packer -> Infeed Drive Motor -> Infeed Gearbox)
  const gearbox = Array.from(store.assets.values()).find((a) => a.externalId === 'AST-3');
  const motor = Array.from(store.assets.values()).find((a) => a.externalId === 'AST-2');
  const packer = Array.from(store.assets.values()).find((a) => a.externalId === 'AST-1');
  assert.ok(gearbox && motor && packer);
  assert.equal(gearbox.parentAssetId, motor.id);
  assert.equal(motor.parentAssetId, packer.id);

  // Verify opening stock reconciles to opening_balance movements
  const inv = store.getSiteInventorySummary('site-northbend');
  assert.equal(inv.totalStockValueCents, inv.openingBalanceValueCents);
  assert.equal(inv.totalOnHandUnits, 12 + 6 + 24);

  // Undo (with preserve_tombstone_audit: Retired asset AST-5 and Cancelled WO-3 are tombstoned, rest deleted)
  const undo = undoImport(store, commit.batchId!, RECOMMENDED_SPEC_POLICY);
  assert.equal(undo.undone, true);
  assert.equal(undo.tombstonedImmutableCount, 2);
  assert.equal(store.locations.size, 0);
  assert.equal(store.parts.size, 0);
  assert.equal(store.stockBins.size, 0);
  assert.equal(store.pms.size, 0);
  assert.equal(store.partMovements.size, 0);
  assert.equal(store.assets.size, 1); // Retired AST-5 preserved per Asset rule 3
  assert.equal(store.workOrders.size, 1); // Cancelled WO-3 preserved per WO rule 1
});

test('MaintainX-shaped dataset: groups repeated PO header rows, warns on ambiguous Parent name & thumbnails, reconciles every row', () => {
  const store = createSeededStore();
  const dataset = buildMaintainXDataset('site-eastmill');

  const preview = previewImport(store, dataset, RECOMMENDED_SPEC_POLICY);
  assert.equal(preview.canCommit, true);
  assert.equal(preview.errors.length, 0);
  assert.equal(preview.reconciliation.allFilesReconcile, true);

  // 3 PO CSV rows -> 2 POs created + 1 mergedIntoParent (no double counting!)
  const poAcc = preview.reconciliation.files.find((f) => f.file === 'purchase_orders.csv');
  assert.ok(poAcc);
  assert.equal(poAcc.sourceDataRows, 3);
  assert.equal(poAcc.created, 2);
  assert.equal(poAcc.mergedIntoParent, 1);
  assert.equal(poAcc.reconciles, true);

  // Warnings surface MaintainX migration boundaries transparently
  const warnCodes = new Set(preview.warnings.map((w) => w.code));
  assert.ok(warnCodes.has('AMBIGUOUS_PARENT_NAME'));
  assert.ok(warnCodes.has('EXTERNAL_ATTACHMENT_LINK_ONLY'));
  assert.ok(warnCodes.has('HISTORICAL_CLOSEOUT_INCOMPLETE'));
  assert.ok(warnCodes.has('MAINTAINX_RECURRENCE_REQUIRES_PM_REVIEW'));

  const commit = commitImport(store, preview);
  assert.equal(commit.committed, true);
  assert.equal(store.purchaseOrders.size, 2);
  const po1 = Array.from(store.purchaseOrders.values()).find((p) => p.orderNumber === 'PO-2026-101');
  assert.ok(po1);
  assert.equal(po1.lines.length, 2);

  // Parent/sub work order link preserved
  const subWo = Array.from(store.workOrders.values()).find((w) => w.externalId === 'MX-WO2');
  const parentWo = Array.from(store.workOrders.values()).find((w) => w.externalId === 'MX-WO1');
  assert.ok(subWo && parentWo);
  assert.equal(subWo.parentWorkOrderId, parentWo.id);

  // Clean undo removes every MaintainX record (none are Retired/Cancelled)
  const undo = undoImport(store, commit.batchId!, RECOMMENDED_SPEC_POLICY);
  assert.equal(undo.undone, true);
  assert.equal(store.locations.size, 0);
  assert.equal(store.assets.size, 0);
  assert.equal(store.parts.size, 0);
  assert.equal(store.stockBins.size, 0);
  assert.equal(store.workOrders.size, 0);
  assert.equal(store.partMovements.size, 0);
  assert.equal(store.purchaseOrders.size, 0);
});

test('UpKeep-shaped dataset: joins multi-line inventory_lines without duplicating parts, preserves Custom:* fields & Parent Asset ID', () => {
  const store = createSeededStore();
  const dataset = buildUpKeepDataset('site-westcold');

  const preview = previewImport(store, dataset, RECOMMENDED_SPEC_POLICY);
  assert.equal(preview.canCommit, true);
  assert.equal(preview.errors.length, 1);
  assert.equal(preview.errors[0].code, 'BROKEN_PART_REFERENCE');
  assert.equal(preview.reconciliation.allFilesReconcile, true);

  const commit = commitImport(store, preview);
  assert.equal(commit.committed, true);

  // 2 parts, 3 stock bins (UK-P1 has 2 bins across 2 storerooms without duplicating the part)
  assert.equal(store.parts.size, 2);
  assert.equal(store.stockBins.size, 3);
  const filterPart = Array.from(store.parts.values()).find((p) => p.externalId === 'UK-P1');
  assert.ok(filterPart);
  const filterBins = Array.from(store.stockBins.values()).filter((b) => b.partId === filterPart.id);
  assert.equal(filterBins.length, 2);
  assert.equal(
    filterBins.reduce((sum, b) => sum + b.onHand, 0),
    11,
  );

  // Custom fields and Parent Asset ID preserved
  const chiller = Array.from(store.assets.values()).find((a) => a.externalId === 'UK-A1');
  const fan = Array.from(store.assets.values()).find((a) => a.externalId === 'UK-A2');
  assert.ok(chiller && fan);
  assert.equal(fan.parentAssetId, chiller.id);
  assert.deepEqual(chiller.customFields, { Voltage: '480V', Refrigerant: 'R-449A' });

  // Completion-based PM mapped to floating, fixed PM mapped to fixed, both paused_for_review per policy
  const pm1 = Array.from(store.pms.values()).find((p) => p.externalId === 'UK-PM1');
  const pm2 = Array.from(store.pms.values()).find((p) => p.externalId === 'UK-PM2');
  assert.ok(pm1 && pm2);
  assert.equal(pm1.mode, 'floating');
  assert.equal(pm2.mode, 'fixed');
  assert.equal(pm2.triggerKind, 'whichever_first');
  assert.equal(pm1.status, 'paused_for_review');
});

test('Full export and clean-install restore: every record matches by identity, field values, links, recordings, and audit trail', () => {
  const sourceStore = createSeededStore();

  // Import all three datasets into their respective sites
  const c1 = commitImport(sourceStore, previewImport(sourceStore, buildHumCsvDataset('site-northbend'), RECOMMENDED_SPEC_POLICY));
  const c2 = commitImport(sourceStore, previewImport(sourceStore, buildMaintainXDataset('site-eastmill'), RECOMMENDED_SPEC_POLICY));
  const c3 = commitImport(sourceStore, previewImport(sourceStore, buildUpKeepDataset('site-westcold'), RECOMMENDED_SPEC_POLICY));
  assert.equal(c1.committed && c2.committed && c3.committed, true);

  // Add voice recordings (1 active with binary payload + SHA-256, 1 admin-deleted tombstone per AI rule 9)
  const sampleWo = Array.from(sourceStore.workOrders.values())[0];
  const audioBytes = Buffer.from('FAKE-OPUS-AUDIO-STREAM-FOR-PROOF-17', 'utf8');
  const activeRecording: VoiceRecordingRecord = {
    id: sourceStore.nextId('rec'),
    siteId: sampleWo.siteId,
    workOrderId: sampleWo.id,
    speakerName: 'Tech Jordan',
    transcript: 'Replaced 6205 bearing on infeed drive motor.',
    language: 'en-US',
    retentionDays: 90,
    deletedAt: null,
    contentSha256: sha256Hex(audioBytes),
    contentBase64: audioBytes.toString('base64'),
  };
  const deletedRecording: VoiceRecordingRecord = {
    id: sourceStore.nextId('rec'),
    siteId: sampleWo.siteId,
    workOrderId: sampleWo.id,
    speakerName: 'Tech Jordan',
    transcript: 'Original draft note (audio deleted by admin).',
    language: 'en-US',
    retentionDays: 90,
    deletedAt: '2026-12-01T10:00:00Z',
    contentSha256: null,
    contentBase64: null,
  };
  sourceStore.recordings.set(activeRecording.id, activeRecording);
  sourceStore.recordings.set(deletedRecording.id, deletedRecording);

  // Export full backup
  const bundle = exportFullBackup(sourceStore);

  // Restore into a clean install
  const cleanStore = new HumStore();
  const restore = restoreFullBackup(cleanStore, bundle, RECOMMENDED_SPEC_POLICY);
  assert.equal(restore.restored, true);
  assert.equal(restore.manifestVerified, true);
  assert.equal(restore.recordingChecksumsVerified, 1);
  assert.equal(restore.recordingChecksumsFailed, 0);

  // Verify deep parity (ignoring the single appended system.restore audit entry)
  const parity = verifyRestoreParity(sourceStore, cleanStore, {
    ignoreSystemRestoreAuditEvent: true,
  });
  assert.equal(parity.exactMatch, true, JSON.stringify(parity.mismatches, null, 2));
  assert.equal(parity.brokenLinks, 0);
  assert.ok(parity.checkedRecords > 100);
  assert.ok(parity.checkedLinks > 100);

  // Tampered payload checksum is rejected
  const tampered = structuredClone(bundle);
  tampered.payload.assets[0].name = 'TAMPERED';
  const tamperedStore = new HumStore();
  const tamperedRestore = restoreFullBackup(tamperedStore, tampered, RECOMMENDED_SPEC_POLICY);
  assert.equal(tamperedRestore.restored, false);
  assert.equal(tamperedRestore.manifestVerified, false);
});

// ============================================================================
// SPEC PROBLEM MINIMAL REPRODUCERS (SP-1 through SP-5)
// ============================================================================

test('SP-1 contrast: partial_commit vs all_or_nothing on a batch with 1 invalid row', () => {
  const dataset = buildHumCsvDataset('site-northbend');

  const storePartial = createSeededStore();
  const prevPartial = previewImport(storePartial, dataset, {
    ...RECOMMENDED_SPEC_POLICY,
    errorMode: 'partial_commit',
  });
  const resPartial = commitImport(storePartial, prevPartial);
  assert.equal(resPartial.committed, true);
  assert.equal(resPartial.reconciliation.totalCreated, 19);
  assert.equal(resPartial.reconciliation.totalErrored, 4);

  const storeAllOrNothing = createSeededStore();
  const prevStrict = previewImport(storeAllOrNothing, dataset, {
    ...RECOMMENDED_SPEC_POLICY,
    errorMode: 'all_or_nothing',
  });
  const resStrict = commitImport(storeAllOrNothing, prevStrict);
  assert.equal(resStrict.committed, false);
  assert.equal(storeAllOrNothing.assets.size, 0);
});

test('SP-2 contrast: undo after post-import WO creation & undo of Retired/Cancelled immutable records', () => {
  // Part A: Post-import WO references imported asset
  const runPostImportUndo = (undoPolicy: ImportSpecPolicy['undoPolicy']) => {
    const store = createSeededStore();
    const policy: ImportSpecPolicy = {
      ...RECOMMENDED_SPEC_POLICY,
      undoPolicy,
      undoImmutableRecords: 'hard_delete',
    };
    const commit = commitImport(store, previewImport(store, buildHumCsvDataset('site-northbend'), policy));
    const importedAsset = Array.from(store.assets.values()).find((a) => a.externalId === 'AST-1')!;
    // Technician creates a brand-new work order against the imported asset
    store.workOrders.set('wo-live-999', {
      id: 'wo-live-999',
      siteId: 'site-northbend',
      assetId: importedAsset.id,
      locationId: importedAsset.locationId,
      parentWorkOrderId: null,
      pmId: null,
      title: 'Live breakdown after import',
      workType: 'Breakdown',
      status: 'In progress',
      priority: 1,
      problem: null,
      cause: null,
      remedy: null,
      timeWorkedMinutes: null,
      statusDates: { 'In progress': '2026-12-02T12:02:00Z' },
      isHistoricalImport: false,
      externalSource: null,
      externalId: null,
    });
    const undo = undoImport(store, commit.batchId!, policy);
    const liveWo = store.workOrders.get('wo-live-999')!;
    const assetStillExists = store.assets.has(liveWo.assetId!);
    return { undo, assetStillExists };
  };

  const safe = runPostImportUndo('block_if_referenced');
  assert.equal(safe.undo.undone, false);
  assert.equal(safe.undo.blockers.length, 1);
  assert.equal(safe.assetStillExists, true);

  const forced = runPostImportUndo('force_hard_delete');
  assert.equal(forced.undo.undone, true);
  // Demonstrates the referential-integrity bug under force_hard_delete: wo-live-999 is now orphaned!
  assert.equal(forced.assetStillExists, false);

  // Part B: Retired asset & Cancelled WO vs "never deleted" rules
  const storeTombstone = createSeededStore();
  const cTomb = commitImport(
    storeTombstone,
    previewImport(storeTombstone, buildHumCsvDataset('site-northbend'), RECOMMENDED_SPEC_POLICY),
  );
  const uTomb = undoImport(storeTombstone, cTomb.batchId!, {
    ...RECOMMENDED_SPEC_POLICY,
    undoImmutableRecords: 'preserve_tombstone_audit',
  });
  assert.equal(uTomb.tombstonedImmutableCount, 2);
  assert.equal(storeTombstone.assets.size, 1);
  assert.equal(storeTombstone.workOrders.size, 1);

  const storeHard = createSeededStore();
  const cHard = commitImport(
    storeHard,
    previewImport(storeHard, buildHumCsvDataset('site-northbend'), RECOMMENDED_SPEC_POLICY),
  );
  const uHard = undoImport(storeHard, cHard.batchId!, {
    ...RECOMMENDED_SPEC_POLICY,
    undoImmutableRecords: 'hard_delete',
  });
  assert.equal(uHard.tombstonedImmutableCount, 0);
  assert.equal(storeHard.assets.size, 0);
  assert.equal(storeHard.workOrders.size, 0);
});

test('SP-3 contrast: MaintainX ambiguous parent name & re-import duplicate external IDs', () => {
  const mxDataset = buildMaintainXDataset('site-eastmill');

  // Ambiguous parent name "Transfer Pump"
  const storeWarn = createSeededStore();
  const prevWarn = previewImport(storeWarn, mxDataset, {
    ...RECOMMENDED_SPEC_POLICY,
    ambiguousParentName: 'import_unlinked_with_warning',
  });
  assert.equal(prevWarn.errors.length, 0);
  assert.ok(prevWarn.warnings.some((w) => w.code === 'AMBIGUOUS_PARENT_NAME'));

  const storeErr = createSeededStore();
  const prevErr = previewImport(storeErr, mxDataset, {
    ...RECOMMENDED_SPEC_POLICY,
    ambiguousParentName: 'error',
  });
  assert.equal(prevErr.errors.length, 1);
  assert.equal(prevErr.errors[0].code, 'AMBIGUOUS_PARENT_NAME');

  // Re-importing the exact same dataset twice: skip vs update vs error
  commitImport(storeWarn, prevWarn);
  const reSkip = previewImport(storeWarn, mxDataset, {
    ...RECOMMENDED_SPEC_POLICY,
    duplicateExternalId: 'skip',
  });
  assert.equal(reSkip.reconciliation.totalCreated, 0);
  // 3 locs + 5 assets + 2 parts + 2 txns + 3 PO rows + 3 WOs = 18 source rows all skipped
  assert.equal(reSkip.reconciliation.totalSkippedDuplicate, 18);
  assert.equal(reSkip.reconciliation.allFilesReconcile, true);

  const reErr = previewImport(storeWarn, mxDataset, {
    ...RECOMMENDED_SPEC_POLICY,
    duplicateExternalId: 'error',
  });
  assert.ok(reErr.errors.length > 0);
  assert.equal(reErr.errors[0].code, 'DUPLICATE_EXTERNAL_ID');
});

test('SP-4 contrast: imported PM initial state, legacy closed WO close-out validation, and opening stock ledger balance', () => {
  // 1. Historical MaintainX Done Breakdown WO missing cause & remedy
  const mxDataset = buildMaintainXDataset('site-eastmill');
  const storeLenient = createSeededStore();
  const prevLenient = previewImport(storeLenient, mxDataset, {
    ...RECOMMENDED_SPEC_POLICY,
    historicalWorkOrderCloseoutValidation: 'lenient_historical',
  });
  assert.equal(prevLenient.errors.length, 0);

  const storeStrict = createSeededStore();
  const prevStrict = previewImport(storeStrict, mxDataset, {
    ...RECOMMENDED_SPEC_POLICY,
    historicalWorkOrderCloseoutValidation: 'strict_v1',
  });
  // Rejecting MX-WO1 under strict_v1 cascades to its child WO (MX-WO2) and part transaction (MX-TX1)
  assert.equal(prevStrict.errors.length, 3);
  assert.deepEqual(
    prevStrict.errors.map((e) => e.code).sort(),
    ['BROKEN_PARENT_WO_REFERENCE', 'BROKEN_WO_REFERENCE', 'MISSING_CLOSEOUT_FIELDS'],
  );

  // 2. Imported PM status: paused_for_review vs active
  const ukDataset = buildUpKeepDataset('site-westcold');
  const storePaused = createSeededStore();
  commitImport(storePaused, previewImport(storePaused, ukDataset, { ...RECOMMENDED_SPEC_POLICY, importedPmInitialStatus: 'paused_for_review' }));
  assert.equal(Array.from(storePaused.pms.values()).every((p) => p.status === 'paused_for_review'), true);

  const storeActive = createSeededStore();
  commitImport(storeActive, previewImport(storeActive, ukDataset, { ...RECOMMENDED_SPEC_POLICY, importedPmInitialStatus: 'active' }));
  assert.equal(Array.from(storeActive.pms.values()).every((p) => p.status === 'active'), true);

  // 3. Opening stock ledger balance: emit_opening_balance_movement vs bin_quantity_only
  const storeBalanced = createSeededStore();
  commitImport(
    storeBalanced,
    previewImport(storeBalanced, buildHumCsvDataset('site-northbend'), {
      ...RECOMMENDED_SPEC_POLICY,
      openingStockLedgerMode: 'emit_opening_balance_movement',
    }),
  );
  const sumBal = storeBalanced.getSiteInventorySummary('site-northbend');
  assert.equal(sumBal.totalStockValueCents, sumBal.openingBalanceValueCents);
  assert.ok(sumBal.totalStockValueCents > 0);

  const storeUnbalanced = createSeededStore();
  commitImport(
    storeUnbalanced,
    previewImport(storeUnbalanced, buildHumCsvDataset('site-northbend'), {
      ...RECOMMENDED_SPEC_POLICY,
      openingStockLedgerMode: 'bin_quantity_only',
    }),
  );
  const sumUnbal = storeUnbalanced.getSiteInventorySummary('site-northbend');
  assert.ok(sumUnbal.totalStockValueCents > 0);
  // Demonstrates cost-ledger imbalance: stock value exists with 0 opening_balance movements!
  assert.equal(sumUnbal.openingBalanceValueCents, 0);
});

test('SP-5 contrast: restore into non-empty install & audit trail verbatim vs system.restore event', () => {
  const source = createSeededStore();
  commitImport(source, previewImport(source, buildUpKeepDataset('site-westcold'), RECOMMENDED_SPEC_POLICY));
  const bundle = exportFullBackup(source);

  // Non-empty target install
  const nonEmpty = createSeededStore();
  const rej = restoreFullBackup(nonEmpty, bundle, {
    ...RECOMMENDED_SPEC_POLICY,
    restoreTargetMode: 'require_clean_install',
  });
  assert.equal(rej.restored, false);

  const overw = restoreFullBackup(nonEmpty, bundle, {
    ...RECOMMENDED_SPEC_POLICY,
    restoreTargetMode: 'overwrite_existing',
  });
  assert.equal(overw.restored, true);

  // Audit trail: preserve_verbatim_only vs preserve_plus_restore_event
  const cleanVerbatim = new HumStore();
  restoreFullBackup(cleanVerbatim, bundle, {
    ...RECOMMENDED_SPEC_POLICY,
    restoreAuditMode: 'preserve_verbatim_only',
  });
  assert.equal(cleanVerbatim.auditTrail.length, source.auditTrail.length);

  const cleanPlusEvent = new HumStore();
  restoreFullBackup(cleanPlusEvent, bundle, {
    ...RECOMMENDED_SPEC_POLICY,
    restoreAuditMode: 'preserve_plus_restore_event',
  });
  assert.equal(cleanPlusEvent.auditTrail.length, source.auditTrail.length + 1);
  assert.equal(cleanPlusEvent.auditTrail.at(-1)?.action, 'system.restore');
});

test('Scale reconciliation & round-trip proof: 600+ rows across CSV + MaintainX + UpKeep -> full export -> clean restore', () => {
  const store = createSeededStore();

  // Generate 200-asset + 200-WO + 100-part + 100-movement Hum CSV batch (plus 10 intentional bad rows = 610 rows)
  const assetRows: Array<Record<string, string>> = [];
  const partRows: Array<Record<string, string>> = [];
  const woRows: Array<Record<string, string>> = [];
  const moveRows: Array<Record<string, string>> = [];

  for (let i = 1; i <= 200; i++) {
    assetRows.push({
      external_id: `SC-A-${i}`,
      name: `Invented Machine ${i}`,
      location_external_id: '',
      parent_external_id: i > 1 && i % 5 === 0 ? `SC-A-${i - 1}` : '',
      asset_type: i % 2 === 0 ? 'Pump' : 'Motor',
      state: i % 50 === 0 ? 'Out of service' : 'In service',
      criticality: ['A', 'B', 'C', 'D'][i % 4],
      barcode: `SC-BC-${i}`,
      serial_number: `SC-SN-${i}`,
      description: `Synthetic machine #${i}`,
    });
  }
  for (let i = 1; i <= 5; i++) {
    assetRows.push({
      external_id: `SC-A-BAD-${i}`,
      name: '',
      location_external_id: '',
      parent_external_id: '',
      asset_type: 'Pump',
      state: 'In service',
      criticality: 'C',
      barcode: '',
      serial_number: '',
      description: 'Missing name error row',
    });
  }

  for (let i = 1; i <= 100; i++) {
    partRows.push({
      external_id: `SC-P-${i}`,
      name: `Invented Spare Part ${i}`,
      sku: `SKU-${i}`,
      preferred_vendor: 'Kestrel Industrial Supply',
      unit_cost_cents: String(500 + i * 25),
      min_qty: '2',
      max_qty: '20',
      storeroom: 'Main Store',
      bin: `B-${String(i).padStart(3, '0')}`,
      on_hand: String(5 + (i % 10)),
    });
  }

  for (let i = 1; i <= 200; i++) {
    woRows.push({
      external_id: `SC-WO-${i}`,
      title: `Routine work order ${i}`,
      asset_external_id: `SC-A-${i}`,
      location_external_id: '',
      parent_wo_external_id: '',
      pm_external_id: '',
      work_type: i % 3 === 0 ? 'Preventive' : 'Corrective',
      status: i % 4 === 0 ? 'Closed' : 'Scheduled',
      priority: String((i % 4) + 1),
      problem: 'Observed wear',
      cause: 'Normal service',
      remedy: 'Adjusted and verified',
      time_worked_minutes: '30',
      created_at: '2026-11-01T08:00:00Z',
      completed_at: i % 4 === 0 ? '2026-11-01T09:00:00Z' : '',
    });
  }
  for (let i = 1; i <= 5; i++) {
    woRows.push({
      external_id: `SC-WO-BAD-${i}`,
      title: `Orphan asset WO ${i}`,
      asset_external_id: 'SC-A-DOES-NOT-EXIST',
      location_external_id: '',
      parent_wo_external_id: '',
      pm_external_id: '',
      work_type: 'Corrective',
      status: 'Scheduled',
      priority: '3',
      problem: '',
      cause: '',
      remedy: '',
      time_worked_minutes: '',
      created_at: '2026-11-01T08:00:00Z',
      completed_at: '',
    });
  }

  for (let i = 1; i <= 100; i++) {
    moveRows.push({
      external_id: `SC-MV-${i}`,
      part_external_id: `SC-P-${i}`,
      work_order_external_id: `SC-WO-${i}`,
      asset_external_id: `SC-A-${i}`,
      direction: 'issue',
      quantity: '1',
      unit_cost_cents: String(500 + i * 25),
      occurred_at: '2026-11-02T10:00:00Z',
      reason: 'Scheduled replacement',
    });
  }

  const scaleCsv = {
    format: 'hum_csv' as const,
    siteId: 'site-northbend',
    files: {
      'assets.csv': serializeCsv(Object.keys(assetRows[0]), assetRows),
      'parts.csv': serializeCsv(Object.keys(partRows[0]), partRows),
      'work_orders.csv': serializeCsv(Object.keys(woRows[0]), woRows),
      'part_movements.csv': serializeCsv(Object.keys(moveRows[0]), moveRows),
    },
  };

  const pScale = previewImport(store, scaleCsv, RECOMMENDED_SPEC_POLICY);
  const pMx = previewImport(store, buildMaintainXDataset('site-eastmill'), RECOMMENDED_SPEC_POLICY);
  const pUk = previewImport(store, buildUpKeepDataset('site-westcold'), RECOMMENDED_SPEC_POLICY);

  assert.equal(pScale.reconciliation.allFilesReconcile, true);
  assert.equal(pMx.reconciliation.allFilesReconcile, true);
  assert.equal(pUk.reconciliation.allFilesReconcile, true);

  const cScale = commitImport(store, pScale);
  const cMx = commitImport(store, pMx);
  const cUk = commitImport(store, pUk);
  assert.equal(cScale.committed && cMx.committed && cUk.committed, true);

  const totalSourceRows =
    pScale.reconciliation.totalSourceDataRows +
    pMx.reconciliation.totalSourceDataRows +
    pUk.reconciliation.totalSourceDataRows;
  const totalCreated =
    pScale.reconciliation.totalCreated +
    pMx.reconciliation.totalCreated +
    pUk.reconciliation.totalCreated;
  const totalMerged =
    pScale.reconciliation.totalMergedIntoParent +
    pMx.reconciliation.totalMergedIntoParent +
    pUk.reconciliation.totalMergedIntoParent;
  const totalErrored =
    pScale.reconciliation.totalErrored +
    pMx.reconciliation.totalErrored +
    pUk.reconciliation.totalErrored;

  assert.equal(totalSourceRows, totalCreated + totalMerged + totalErrored);
  assert.equal(totalSourceRows, 642);
  assert.equal(totalCreated, 630);
  assert.equal(totalMerged, 1);
  assert.equal(totalErrored, 11);

  // Full export -> clean install restore -> 100% parity
  const bundle = exportFullBackup(store);
  const cleanTarget = new HumStore();
  const restored = restoreFullBackup(cleanTarget, bundle, RECOMMENDED_SPEC_POLICY);
  assert.equal(restored.restored, true);
  const parity = verifyRestoreParity(store, cleanTarget, { ignoreSystemRestoreAuditEvent: true });
  assert.equal(parity.exactMatch, true);
  assert.equal(parity.brokenLinks, 0);

  // Emit exact pass-check summary for verification logs
  console.log(
    JSON.stringify({
      scaleRun: {
        totalSourceRows,
        totalCreated,
        totalMergedIntoParent: totalMerged,
        totalErrored,
        allFilesReconcile: true,
        restoreCheckedRecords: parity.checkedRecords,
        restoreCheckedLinks: parity.checkedLinks,
        restoreBrokenLinks: parity.brokenLinks,
        restoreMismatches: parity.mismatches.length,
      },
    }),
  );
});
