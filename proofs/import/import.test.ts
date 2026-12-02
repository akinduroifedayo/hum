import assert from 'node:assert/strict';
import test from 'node:test';
import { serializeCsv } from './csv.ts';
import { exportFullBackup, restoreFullBackup, sha256Hex, verifyRestoreParity } from './exporter.ts';
import { buildHumCsvDataset, buildMaintainXDataset, buildUpKeepDataset } from './fixtures.ts';
import { commitImport, previewImport, undoImport } from './importer.ts';
import { HumStore } from './store.ts';
import type { PhotoAttachmentRecord, VoiceRecordingRecord } from './types.ts';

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

test('Rule 1 & Rule 7 (Hum CSV): preview is side-effect-free, good rows import, bad rows report, opening stock balances, counts reconcile by record', () => {
  const store = createSeededStore();
  const dataset = buildHumCsvDataset('site-northbend');

  const preview = previewImport(store, dataset);

  assert.equal(store.locations.size, 0);
  assert.equal(store.assets.size, 0);
  assert.equal(store.parts.size, 0);

  assert.equal(preview.canCommit, true);
  assert.equal(preview.errors.length, 4);
  assert.deepEqual(
    preview.errors.map((e) => e.code).sort(),
    [
      'BROKEN_PARENT_REFERENCE',
      'INVALID_ASSET_STATE',
      'INVALID_PM_LEAD_TIME',
      'INVALID_WORK_TYPE',
    ],
  );
  assert.equal(preview.reconciliation.allFilesReconcile, true);
  assert.equal(preview.reconciliation.totalSourceRecords, 23);
  assert.equal(preview.reconciliation.totalCreated, 19);
  assert.equal(preview.reconciliation.totalRestoredFromUndone, 0);
  assert.equal(preview.reconciliation.totalErrored, 4);

  const commit = commitImport(store, preview);
  assert.equal(commit.committed, true);
  assert.ok(commit.batchId);
  assert.equal(store.locations.size, 4);
  assert.equal(store.assets.size, 5);
  assert.equal(store.parts.size, 3);
  assert.equal(store.stockBins.size, 3);
  assert.equal(store.pms.size, 2);
  assert.equal(store.workOrders.size, 3);
  assert.equal(store.partMovements.size, 5);

  assert.equal(
    Array.from(store.pms.values()).every((p) => p.status === 'paused_for_review'),
    true,
  );

  const inv = store.getSiteInventorySummary('site-northbend');
  assert.equal(inv.totalStockValueCents, inv.openingBalanceValueCents);
  assert.equal(inv.totalOnHandUnits, 42);
});

test('Rule 1 (dependent row errors): a child row depending on an errored parent row errors too', () => {
  const store = createSeededStore();
  const dataset = {
    format: 'hum_csv' as const,
    siteId: 'site-northbend',
    files: {
      'assets.csv': serializeCsv(
        [
          'external_id',
          'name',
          'location_external_id',
          'parent_external_id',
          'asset_type',
          'state',
          'criticality',
          'barcode',
          'serial_number',
          'description',
        ],
        [
          {
            external_id: 'BAD-PARENT',
            name: 'Bad State Parent',
            location_external_id: '',
            parent_external_id: '',
            asset_type: 'Pump',
            state: 'NotARealState',
            criticality: 'A',
            barcode: '',
            serial_number: '',
            description: '',
          },
          {
            external_id: 'CHILD-OF-BAD',
            name: 'Child Motor',
            location_external_id: '',
            parent_external_id: 'BAD-PARENT',
            asset_type: 'Motor',
            state: 'In service',
            criticality: 'B',
            barcode: '',
            serial_number: '',
            description: '',
          },
        ],
      ),
    },
  };

  const preview = previewImport(store, dataset);
  assert.equal(preview.reconciliation.totalSourceRecords, 2);
  assert.equal(preview.reconciliation.totalCreated, 0);
  assert.equal(preview.reconciliation.totalErrored, 2);
  assert.equal(preview.reconciliation.allFilesReconcile, true);
  assert.deepEqual(
    preview.errors.map((e) => e.code),
    ['INVALID_ASSET_STATE', 'BROKEN_PARENT_REFERENCE'],
  );
});

test('Rules 1, 3, 4, 6 (MaintainX): record-level PO reconciliation, ambiguous Parent name errors, legacy Done WO imports as Closed, re-import skips without altering existing fields', () => {
  const store = createSeededStore();
  const dataset = buildMaintainXDataset('site-eastmill');

  const preview = previewImport(store, dataset);
  assert.equal(preview.canCommit, true);
  assert.equal(preview.reconciliation.allFilesReconcile, true);

  assert.equal(preview.errors.length, 1);
  assert.equal(preview.errors[0].code, 'AMBIGUOUS_PARENT_NAME');
  assert.equal(preview.errors[0].externalId, 'MX-A5');

  const poAcc = preview.reconciliation.files.find((f) => f.file === 'purchase_orders.csv');
  assert.ok(poAcc);
  assert.equal(poAcc.sourceFileLines, 3);
  assert.equal(poAcc.sourceRecords, 2);
  assert.equal(poAcc.created, 2);
  assert.equal(poAcc.errored, 0);
  assert.equal(poAcc.reconciles, true);

  const commit = commitImport(store, preview);
  assert.equal(commit.committed, true);
  assert.equal(store.purchaseOrders.size, 2);
  const po1 = Array.from(store.purchaseOrders.values()).find((p) => p.orderNumber === 'PO-2026-101');
  assert.ok(po1);
  assert.equal(po1.lines.length, 2);

  const mxWo1 = Array.from(store.workOrders.values()).find((w) => w.externalId === 'MX-WO1');
  assert.ok(mxWo1);
  assert.equal(mxWo1.status, 'Closed');
  assert.equal(mxWo1.isHistoricalImport, true);
  assert.equal(mxWo1.cause, null);
  assert.equal(mxWo1.remedy, null);

  // Rule 3: re-import with modified field values skips all 16 existing records AND leaves their fields unchanged
  const beforeAssets = structuredClone(Array.from(store.assets.values()));
  const beforeWos = structuredClone(Array.from(store.workOrders.values()));
  const mutatedReimport = {
    ...dataset,
    files: {
      ...dataset.files,
      'assets.csv': dataset.files['assets.csv']!.replace('500L stainless batch mixer', 'MUTATED DESCRIPTION'),
      'work_orders.csv': dataset.files['work_orders.csv']!.replace(
        'Replace leaking transfer pump seal',
        'MUTATED WO TITLE',
      ),
    },
  };
  const rePreview = previewImport(store, mutatedReimport);
  assert.equal(rePreview.reconciliation.totalCreated, 0);
  assert.equal(rePreview.reconciliation.totalRestoredFromUndone, 0);
  assert.equal(rePreview.reconciliation.totalSkippedDuplicate, 16);
  assert.equal(rePreview.reconciliation.totalErrored, 1);
  assert.equal(rePreview.reconciliation.totalSourceRecords, 17);
  assert.equal(rePreview.reconciliation.allFilesReconcile, true);

  const reCommit = commitImport(store, rePreview);
  assert.equal(reCommit.committed, true);
  assert.deepEqual(Array.from(store.assets.values()), beforeAssets);
  assert.deepEqual(Array.from(store.workOrders.values()), beforeWos);

  // Rule 2: untouched MaintainX batch undoes cleanly to 0 records
  const undo = undoImport(store, commit.batchId!);
  assert.equal(undo.undone, true);
  assert.equal(undo.retainedUndoneCount, 0);
  assert.equal(store.locations.size, 0);
  assert.equal(store.assets.size, 0);
  assert.equal(store.parts.size, 0);
  assert.equal(store.stockBins.size, 0);
  assert.equal(store.workOrders.size, 0);
  assert.equal(store.partMovements.size, 0);
  assert.equal(store.purchaseOrders.size, 0);
});

test('Rules 1, 5, 6, 7 (UpKeep): joins multi-line inventory_lines, preserves Custom:* fields, PMs paused_for_review, Completed WO -> Closed', () => {
  const store = createSeededStore();
  const dataset = buildUpKeepDataset('site-westcold');

  const preview = previewImport(store, dataset);
  assert.equal(preview.canCommit, true);
  assert.equal(preview.errors.length, 1);
  assert.equal(preview.errors[0].code, 'BROKEN_PART_REFERENCE');
  assert.equal(preview.reconciliation.allFilesReconcile, true);

  const commit = commitImport(store, preview);
  assert.equal(commit.committed, true);

  assert.equal(store.parts.size, 2);
  assert.equal(store.stockBins.size, 3);
  const chiller = Array.from(store.assets.values()).find((a) => a.externalId === 'UK-A1');
  const fan = Array.from(store.assets.values()).find((a) => a.externalId === 'UK-A2');
  assert.ok(chiller && fan);
  assert.equal(fan.parentAssetId, chiller.id);
  assert.deepEqual(chiller.customFields, { Voltage: '480V', Refrigerant: 'R-449A' });

  assert.equal(
    Array.from(store.pms.values()).every((p) => p.status === 'paused_for_review'),
    true,
  );

  const ukWo1 = Array.from(store.workOrders.values()).find((w) => w.externalId === 'UK-WO1');
  assert.ok(ukWo1);
  assert.equal(ukWo1.status, 'Closed');
  assert.equal(ukWo1.isHistoricalImport, true);

  const inv = store.getSiteInventorySummary('site-westcold');
  assert.equal(inv.totalStockValueCents, inv.openingBalanceValueCents);
  assert.equal(inv.totalOnHandUnits, 15);
});

test('Rule 2 (PR #46 Undo): blocked when post-import work depends on batch; retains Retired/Cancelled and linked same-batch records hidden as undone with 0 broken links, and Rule 3 re-import brings them back', () => {
  // Part A: post-import WO blocks undo and reports dependency
  const storeBlocked = createSeededStore();
  const c1 = commitImport(storeBlocked, previewImport(storeBlocked, buildHumCsvDataset('site-northbend')));
  const importedAsset = Array.from(storeBlocked.assets.values()).find((a) => a.externalId === 'AST-1')!;
  storeBlocked.workOrders.set('wo-live-999', {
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
    markedUndone: false,
    externalSource: null,
    externalId: null,
  });

  const blockedUndo = undoImport(storeBlocked, c1.batchId!);
  assert.equal(blockedUndo.undone, false);
  assert.equal(blockedUndo.blockers.length, 1);
  assert.equal(blockedUndo.blockers[0].dependentEntityId, 'wo-live-999');
  assert.equal(storeBlocked.assets.has(importedAsset.id), true);

  // Part B (SP-6 settled in PR #46): untouched batch with Retired asset (AST-5) + Cancelled WO (WO-3)
  // retains AST-5, WO-3, AND all same-batch linked parents (LOC-1, LOC-2, LOC-3, AST-1, PM-1) = 7 records,
  // all markedUndone = true and hidden from everyday lists, while removing all 18 unlinked records.
  const store = createSeededStore();
  const dataset = buildHumCsvDataset('site-northbend');
  const commit = commitImport(store, previewImport(store, dataset));
  assert.equal(commit.committed, true);

  const retainedBeforeIds = new Map<string, string>();
  for (const loc of store.locations.values()) {
    if (loc.externalId === 'LOC-1' || loc.externalId === 'LOC-2' || loc.externalId === 'LOC-3') {
      retainedBeforeIds.set(loc.externalId, loc.id);
    }
  }
  for (const a of store.assets.values()) {
    if (a.externalId === 'AST-1' || a.externalId === 'AST-5') {
      retainedBeforeIds.set(a.externalId, a.id);
    }
  }
  for (const pm of store.pms.values()) {
    if (pm.externalId === 'PM-1') retainedBeforeIds.set(pm.externalId, pm.id);
  }
  for (const wo of store.workOrders.values()) {
    if (wo.externalId === 'WO-3') retainedBeforeIds.set(wo.externalId, wo.id);
  }

  const undo = undoImport(store, commit.batchId!);
  assert.equal(undo.undone, true);
  assert.equal(undo.retainedUndoneCount, 7);
  assert.equal(undo.removedCount, 18); // 19 created + 3 bins + 3 opening_balance = 25 total; 25 - 7 = 18 removed

  // All 7 retained records are marked undone and hidden from everyday lists
  assert.equal(store.listActiveLocations().length, 0);
  assert.equal(store.listActiveAssets().length, 0);
  assert.equal(store.listActivePms().length, 0);
  assert.equal(store.listActiveWorkOrders().length, 0);
  assert.equal(store.locations.size, 3);
  assert.equal(store.assets.size, 2);
  assert.equal(store.pms.size, 1);
  assert.equal(store.workOrders.size, 1);
  assert.equal(store.parts.size, 0);
  assert.equal(store.stockBins.size, 0);
  assert.equal(store.partMovements.size, 0);

  // Full export -> clean-install restore right after that undo has 0 broken links and exact parity
  const bundleAfterUndo = exportFullBackup(store);
  const cleanAfterUndo = new HumStore();
  const restoreAfterUndo = restoreFullBackup(cleanAfterUndo, bundleAfterUndo);
  assert.equal(restoreAfterUndo.restored, true);
  const parityAfterUndo = verifyRestoreParity(store, cleanAfterUndo);
  assert.equal(parityAfterUndo.exactMatch, true, JSON.stringify(parityAfterUndo.mismatches, null, 2));
  assert.equal(parityAfterUndo.brokenLinks, 0);

  // Rule 3 (PR #46): re-importing the file brings all 7 undone, kept records back instead of skipping them
  const rePreview = previewImport(store, dataset);
  assert.equal(rePreview.reconciliation.allFilesReconcile, true);
  assert.equal(rePreview.reconciliation.totalSourceRecords, 23);
  assert.equal(rePreview.reconciliation.totalRestoredFromUndone, 7);
  assert.equal(rePreview.reconciliation.totalCreated, 12);
  assert.equal(rePreview.reconciliation.totalSkippedDuplicate, 0);
  assert.equal(rePreview.reconciliation.totalErrored, 4);

  const reCommit = commitImport(store, rePreview);
  assert.equal(reCommit.committed, true);

  // Every restored record keeps its original identity and is visible again (markedUndone = false)
  assert.equal(store.listActiveLocations().length, 4);
  assert.equal(store.listActiveAssets().length, 5);
  assert.equal(store.listActivePms().length, 2);
  assert.equal(store.listActiveWorkOrders().length, 3);
  assert.equal(store.assets.size, 5); // zero duplicates
  assert.equal(store.workOrders.size, 3); // zero duplicates
  for (const [extId, origId] of retainedBeforeIds.entries()) {
    const found =
      store.locations.get(origId) ??
      store.assets.get(origId) ??
      store.pms.get(origId) ??
      store.workOrders.get(origId);
    assert.ok(found, `Expected restored record ${extId} to keep ID ${origId}`);
    assert.equal(found.markedUndone, false);
  }
});

test('Rule 8 (Full export & clean-install restore): refuses non-empty install, verifies photo & recording checksums, preserves deleted recordings & audit trail + 1 restore entry', () => {
  const sourceStore = createSeededStore();

  assert.equal(commitImport(sourceStore, previewImport(sourceStore, buildHumCsvDataset('site-northbend'))).committed, true);
  assert.equal(commitImport(sourceStore, previewImport(sourceStore, buildMaintainXDataset('site-eastmill'))).committed, true);
  assert.equal(commitImport(sourceStore, previewImport(sourceStore, buildUpKeepDataset('site-westcold'))).committed, true);

  const sampleWo = Array.from(sourceStore.workOrders.values())[0];
  const sampleAsset = Array.from(sourceStore.assets.values())[0];

  const photoBytes = Buffer.from('FAKE-JPEG-NAMEPLATE-PHOTO-PROOF-17', 'utf8');
  const photo: PhotoAttachmentRecord = {
    id: sourceStore.nextId('pho'),
    siteId: sampleWo.siteId,
    workOrderId: sampleWo.id,
    assetId: sampleAsset.id,
    fileName: 'bearing-wear.jpg',
    contentSha256: sha256Hex(photoBytes),
    contentBase64: photoBytes.toString('base64'),
  };
  sourceStore.photos.set(photo.id, photo);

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

  const bundle = exportFullBackup(sourceStore);

  const nonEmptyTarget = createSeededStore();
  assert.equal(restoreFullBackup(nonEmptyTarget, bundle).restored, false);

  const cleanStore = new HumStore();
  const restored = restoreFullBackup(cleanStore, bundle);
  assert.equal(restored.restored, true);
  assert.equal(restored.manifestVerified, true);
  assert.equal(restored.photoChecksumsVerified, 1);
  assert.equal(restored.photoChecksumsFailed, 0);
  assert.equal(restored.recordingChecksumsVerified, 1);
  assert.equal(restored.recordingChecksumsFailed, 0);
  assert.equal(restored.deletedRecordingsRestoredAsDeleted, 1);

  const restDeleted = cleanStore.recordings.get(deletedRecording.id);
  assert.ok(restDeleted);
  assert.equal(restDeleted.deletedAt, '2026-12-01T10:00:00Z');
  assert.equal(restDeleted.contentBase64, null);

  const parity = verifyRestoreParity(sourceStore, cleanStore);
  assert.equal(parity.exactMatch, true, JSON.stringify(parity.mismatches, null, 2));
  assert.equal(parity.brokenLinks, 0);
  assert.equal(cleanStore.auditTrail.length, sourceStore.auditTrail.length + 1);
  assert.equal(cleanStore.auditTrail.at(-1)?.action, 'system.restore');

  const badPhotoBundle = structuredClone(bundle);
  badPhotoBundle.payload.photos[0].contentSha256 = '0'.repeat(64);
  const badPhotoStore = new HumStore();
  assert.equal(restoreFullBackup(badPhotoStore, badPhotoBundle).restored, false);
});

test('Scale reconciliation & round-trip proof: 641 records across CSV + MaintainX + UpKeep -> full export -> clean restore', () => {
  const store = createSeededStore();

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

  const pScale = previewImport(store, scaleCsv);
  const pMx = previewImport(store, buildMaintainXDataset('site-eastmill'));
  const pUk = previewImport(store, buildUpKeepDataset('site-westcold'));

  assert.equal(pScale.reconciliation.allFilesReconcile, true);
  assert.equal(pMx.reconciliation.allFilesReconcile, true);
  assert.equal(pUk.reconciliation.allFilesReconcile, true);

  assert.equal(commitImport(store, pScale).committed, true);
  assert.equal(commitImport(store, pMx).committed, true);
  assert.equal(commitImport(store, pUk).committed, true);

  const totalSourceFileLines =
    pScale.reconciliation.totalSourceFileLines +
    pMx.reconciliation.totalSourceFileLines +
    pUk.reconciliation.totalSourceFileLines;
  const totalSourceRecords =
    pScale.reconciliation.totalSourceRecords +
    pMx.reconciliation.totalSourceRecords +
    pUk.reconciliation.totalSourceRecords;
  const totalCreated =
    pScale.reconciliation.totalCreated +
    pMx.reconciliation.totalCreated +
    pUk.reconciliation.totalCreated;
  const totalSkipped =
    pScale.reconciliation.totalSkippedDuplicate +
    pMx.reconciliation.totalSkippedDuplicate +
    pUk.reconciliation.totalSkippedDuplicate;
  const totalErrored =
    pScale.reconciliation.totalErrored +
    pMx.reconciliation.totalErrored +
    pUk.reconciliation.totalErrored;

  assert.equal(totalSourceFileLines, 642);
  assert.equal(totalSourceRecords, 641);
  assert.equal(totalSourceRecords, totalCreated + totalSkipped + totalErrored);
  assert.equal(totalCreated, 629);
  assert.equal(totalSkipped, 0);
  assert.equal(totalErrored, 12);

  const bundle = exportFullBackup(store);
  const cleanTarget = new HumStore();
  const restored = restoreFullBackup(cleanTarget, bundle);
  assert.equal(restored.restored, true);
  const parity = verifyRestoreParity(store, cleanTarget);
  assert.equal(parity.exactMatch, true, JSON.stringify(parity.mismatches, null, 2));
  assert.equal(parity.brokenLinks, 0);

  console.log(
    JSON.stringify({
      scaleRun: {
        totalSourceFileLines,
        totalSourceRecords,
        totalCreated,
        totalSkippedDuplicate: totalSkipped,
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
