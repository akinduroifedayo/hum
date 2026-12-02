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

  // Preview must not mutate store
  assert.equal(store.locations.size, 0);
  assert.equal(store.assets.size, 0);
  assert.equal(store.parts.size, 0);

  // Rule 1: 4 bad rows reported, 19 valid records planned, 23/23 reconciled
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
  // 2 imported part movements + 3 Rule 7 opening_balance movements
  assert.equal(store.partMovements.size, 5);

  // Rule 5: imported PMs start paused for review
  assert.equal(
    Array.from(store.pms.values()).every((p) => p.status === 'paused_for_review'),
    true,
  );

  // Rule 7: opening stock booked as opening_balance at imported cost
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

test('Rules 1, 3, 4, 6 (MaintainX): record-level PO reconciliation, ambiguous Parent name errors, legacy Done WO imports as Closed, re-import skips', () => {
  const store = createSeededStore();
  const dataset = buildMaintainXDataset('site-eastmill');

  const preview = previewImport(store, dataset);
  assert.equal(preview.canCommit, true);
  assert.equal(preview.reconciliation.allFilesReconcile, true);

  // Rule 4: MX-A5 has Parent = "Transfer Pump" which matches 2 assets (MX-A3, MX-A4) -> MUST error, never import unlinked
  assert.equal(preview.errors.length, 1);
  assert.equal(preview.errors[0].code, 'AMBIGUOUS_PARENT_NAME');
  assert.equal(preview.errors[0].externalId, 'MX-A5');

  // Rule 1: purchase_orders.csv has 3 file lines describing 2 PO records -> reconciled by record (2/2)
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

  // Rule 6: MaintainX Done Breakdown WO (MX-WO1) missing cause/remedy imports as Closed and marked imported
  const mxWo1 = Array.from(store.workOrders.values()).find((w) => w.externalId === 'MX-WO1');
  assert.ok(mxWo1);
  assert.equal(mxWo1.status, 'Closed');
  assert.equal(mxWo1.isHistoricalImport, true);
  assert.equal(mxWo1.cause, null);
  assert.equal(mxWo1.remedy, null);

  // Rule 3: re-importing the same MaintainX dataset skips all 16 already-imported records and still errors MX-A5 (17 records total)
  const rePreview = previewImport(store, dataset);
  assert.equal(rePreview.reconciliation.totalCreated, 0);
  assert.equal(rePreview.reconciliation.totalSkippedDuplicate, 16);
  assert.equal(rePreview.reconciliation.totalErrored, 1);
  assert.equal(rePreview.reconciliation.totalSourceRecords, 17);
  assert.equal(rePreview.reconciliation.allFilesReconcile, true);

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

  // Rule 5: imported PMs start paused_for_review
  assert.equal(
    Array.from(store.pms.values()).every((p) => p.status === 'paused_for_review'),
    true,
  );

  // Rule 6: UpKeep "Completed" historical WO imports as Closed + marked imported
  const ukWo1 = Array.from(store.workOrders.values()).find((w) => w.externalId === 'UK-WO1');
  assert.ok(ukWo1);
  assert.equal(ukWo1.status, 'Closed');
  assert.equal(ukWo1.isHistoricalImport, true);

  // Rule 7: opening stock matches opening_balance movements
  const inv = store.getSiteInventorySummary('site-westcold');
  assert.equal(inv.totalStockValueCents, inv.openingBalanceValueCents);
  assert.equal(inv.totalOnHandUnits, 8 + 3 + 4);
});

test('Rule 2 (Undo): blocked when post-import work depends on batch; never hard-deletes Retired assets or Cancelled WOs', () => {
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

  // Part B: untouched batch with Retired asset + Cancelled WO keeps both marked as undone
  const storeUntouched = createSeededStore();
  const c2 = commitImport(storeUntouched, previewImport(storeUntouched, buildHumCsvDataset('site-northbend')));
  const undo = undoImport(storeUntouched, c2.batchId!);
  assert.equal(undo.undone, true);
  assert.equal(undo.retainedUndoneCount, 2);
  assert.equal(storeUntouched.assets.size, 1);
  assert.equal(storeUntouched.workOrders.size, 1);
  const retainedAsset = Array.from(storeUntouched.assets.values())[0];
  const retainedWo = Array.from(storeUntouched.workOrders.values())[0];
  assert.equal(retainedAsset.state, 'Retired');
  assert.equal(retainedAsset.markedUndone, true);
  assert.equal(retainedWo.status, 'Cancelled');
  assert.equal(retainedWo.markedUndone, true);
});

test('Rule 8 (Full export & clean-install restore): refuses non-empty install, verifies photo & recording checksums, preserves deleted recordings & audit trail + 1 restore entry', () => {
  const sourceStore = createSeededStore();

  assert.equal(commitImport(sourceStore, previewImport(sourceStore, buildHumCsvDataset('site-northbend'))).committed, true);
  assert.equal(commitImport(sourceStore, previewImport(sourceStore, buildMaintainXDataset('site-eastmill'))).committed, true);
  assert.equal(commitImport(sourceStore, previewImport(sourceStore, buildUpKeepDataset('site-westcold'))).committed, true);

  const sampleWo = Array.from(sourceStore.workOrders.values())[0];
  const sampleAsset = Array.from(sourceStore.assets.values())[0];

  // Add photo attachment with SHA-256 checksum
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

  // Add active voice recording + admin-deleted voice recording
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

  // Rule 8: refuse non-empty install
  const nonEmptyTarget = createSeededStore();
  const refused = restoreFullBackup(nonEmptyTarget, bundle);
  assert.equal(refused.restored, false);

  // Rule 8: restore into clean install
  const cleanStore = new HumStore();
  const restored = restoreFullBackup(cleanStore, bundle);
  assert.equal(restored.restored, true);
  assert.equal(restored.manifestVerified, true);
  assert.equal(restored.photoChecksumsVerified, 1);
  assert.equal(restored.photoChecksumsFailed, 0);
  assert.equal(restored.recordingChecksumsVerified, 1);
  assert.equal(restored.recordingChecksumsFailed, 0);
  assert.equal(restored.deletedRecordingsRestoredAsDeleted, 1);

  // Verify deleted recording stayed deleted
  const restDeleted = cleanStore.recordings.get(deletedRecording.id);
  assert.ok(restDeleted);
  assert.equal(restDeleted.deletedAt, '2026-12-01T10:00:00Z');
  assert.equal(restDeleted.contentBase64, null);

  // Verify full identity, field, link, and audit trail (+1 system.restore) parity
  const parity = verifyRestoreParity(sourceStore, cleanStore);
  assert.equal(parity.exactMatch, true, JSON.stringify(parity.mismatches, null, 2));
  assert.equal(parity.brokenLinks, 0);
  assert.equal(cleanStore.auditTrail.length, sourceStore.auditTrail.length + 1);
  assert.equal(cleanStore.auditTrail.at(-1)?.action, 'system.restore');

  // Tampered photo checksum rejected
  const badPhotoBundle = structuredClone(bundle);
  badPhotoBundle.payload.photos[0].contentSha256 = '0'.repeat(64);
  const badPhotoStore = new HumStore();
  assert.equal(restoreFullBackup(badPhotoStore, badPhotoBundle).restored, false);
});

test('SP-6 (remaining Rule 2 edge case): undoing a batch with Retired/Cancelled records deletes their batch-created parents, leaving dangling links and skipping on re-import', () => {
  const store = createSeededStore();
  const dataset = buildHumCsvDataset('site-northbend');
  const commit = commitImport(store, previewImport(store, dataset));
  assert.equal(commit.committed, true);

  // Undo batch under literal Rule 2: AST-5 (Retired) and WO-3 (Cancelled) stay marked as undone,
  // while their batch-created parents (LOC-2, LOC-3, AST-1, PM-1) are deleted.
  const undo = undoImport(store, commit.batchId!);
  assert.equal(undo.undone, true);
  assert.equal(undo.retainedUndoneCount, 2);

  // Exporting and restoring after that undo exposes 4 broken referential links on the retained records:
  // AST-5.locationId -> deleted LOC-2; WO-3.assetId -> deleted AST-1; WO-3.locationId -> deleted LOC-3; WO-3.pmId -> deleted PM-1
  const bundle = exportFullBackup(store);
  const cleanStore = new HumStore();
  const restored = restoreFullBackup(cleanStore, bundle);
  assert.equal(restored.restored, true);

  const parity = verifyRestoreParity(store, cleanStore);
  assert.equal(parity.brokenLinks, 4);
  assert.equal(parity.exactMatch, false);

  // Corollary (Rule 2 + Rule 3): re-importing the same CSV skips AST-5 and WO-3 because their
  // externalIds are still present on the retained undone records.
  const rePreview = previewImport(store, dataset);
  assert.equal(rePreview.reconciliation.totalSkippedDuplicate, 2);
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

  // Rule 1 record-level reconciliation: 642 file lines -> 641 records (2 lines for MX-PO1 = 1 PO record)
  assert.equal(totalSourceFileLines, 642);
  assert.equal(totalSourceRecords, 641);
  assert.equal(totalSourceRecords, totalCreated + totalSkipped + totalErrored);
  assert.equal(totalCreated, 629); // MX-A5 now errors under Rule 4
  assert.equal(totalSkipped, 0);
  assert.equal(totalErrored, 12); // 10 CSV + 1 MaintainX ambiguous parent (MX-A5) + 1 UpKeep broken part

  // Full export -> clean install restore -> 100% parity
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
