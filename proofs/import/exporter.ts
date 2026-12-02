import { createHash } from 'node:crypto';
import type { HumStore } from './store.ts';
import type {
  EntityKind,
  FullExportBundle,
  FullExportPayload,
  ParityMismatch,
  ParityReport,
  RestoreResult,
} from './types.ts';

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function sortById<T extends { id: string }>(items: Iterable<T>): T[] {
  return Array.from(items, (x) => structuredClone(x)).sort((a, b) => a.id.localeCompare(b.id));
}

function buildCounts(payload: FullExportPayload): Record<EntityKind | 'audit_trail' | 'import_batches', number> {
  return {
    site: payload.sites.length,
    location: payload.locations.length,
    asset: payload.assets.length,
    part: payload.parts.length,
    stock_bin: payload.stockBins.length,
    pm: payload.pms.length,
    work_order: payload.workOrders.length,
    part_movement: payload.partMovements.length,
    purchase_order: payload.purchaseOrders.length,
    photo: payload.photos.length,
    recording: payload.recordings.length,
    audit_trail: payload.auditTrail.length,
    import_batches: payload.importBatches.length,
  };
}

export function exportFullBackup(
  store: HumStore,
  exportedBy = 'admin@hum.example',
  exportedAt = '2026-12-02T14:00:00Z',
): FullExportBundle {
  const payload: FullExportPayload = {
    sites: sortById(store.sites.values()),
    locations: sortById(store.locations.values()),
    assets: sortById(store.assets.values()),
    parts: sortById(store.parts.values()),
    stockBins: sortById(store.stockBins.values()),
    pms: sortById(store.pms.values()),
    workOrders: sortById(store.workOrders.values()),
    partMovements: sortById(store.partMovements.values()),
    purchaseOrders: sortById(store.purchaseOrders.values()),
    photos: sortById(store.photos.values()),
    recordings: sortById(store.recordings.values()),
    auditTrail: structuredClone(store.auditTrail),
    importBatches: sortById(store.importBatches.values()),
  };

  const payloadSha256 = sha256Hex(canonicalJson(payload));

  return {
    manifest: {
      formatVersion: 'hum-full-export/v1',
      exportedAt,
      exportedBy,
      counts: buildCounts(payload),
      payloadSha256,
    },
    payload,
  };
}

/**
 * Rule 8: Restore only into a clean install; a non-empty one is refused.
 * The audit trail is restored as it was, with one added entry recording the restore.
 * Photos and recordings are in the export with checksums, and a recording an admin
 * deleted is restored as deleted.
 */
export function restoreFullBackup(
  targetStore: HumStore,
  bundle: FullExportBundle,
  actor = 'admin@hum.example',
  restoredAt = '2026-12-02T14:05:00Z',
): RestoreResult {
  const zeroCounts = buildCounts({
    sites: [],
    locations: [],
    assets: [],
    parts: [],
    stockBins: [],
    pms: [],
    workOrders: [],
    partMovements: [],
    purchaseOrders: [],
    photos: [],
    recordings: [],
    auditTrail: [],
    importBatches: [],
  });

  if (!targetStore.isEmpty()) {
    return {
      restored: false,
      reason: 'Target install is not empty; Import rule 8 refuses restore into a non-empty install',
      manifestVerified: false,
      photoChecksumsVerified: 0,
      photoChecksumsFailed: 0,
      recordingChecksumsVerified: 0,
      recordingChecksumsFailed: 0,
      deletedRecordingsRestoredAsDeleted: 0,
      restoredCounts: zeroCounts,
    };
  }

  const computedHash = sha256Hex(canonicalJson(bundle.payload));
  if (computedHash !== bundle.manifest.payloadSha256) {
    return {
      restored: false,
      reason: `Export bundle checksum mismatch (expected ${bundle.manifest.payloadSha256}, got ${computedHash})`,
      manifestVerified: false,
      photoChecksumsVerified: 0,
      photoChecksumsFailed: 0,
      recordingChecksumsVerified: 0,
      recordingChecksumsFailed: 0,
      deletedRecordingsRestoredAsDeleted: 0,
      restoredCounts: zeroCounts,
    };
  }

  let photoChecksumsVerified = 0;
  let photoChecksumsFailed = 0;
  for (const photo of bundle.payload.photos) {
    const actual = sha256Hex(Buffer.from(photo.contentBase64, 'base64'));
    if (actual === photo.contentSha256) photoChecksumsVerified++;
    else photoChecksumsFailed++;
  }
  if (photoChecksumsFailed > 0) {
    return {
      restored: false,
      reason: `${photoChecksumsFailed} photo binary checksum(s) failed verification`,
      manifestVerified: true,
      photoChecksumsVerified,
      photoChecksumsFailed,
      recordingChecksumsVerified: 0,
      recordingChecksumsFailed: 0,
      deletedRecordingsRestoredAsDeleted: 0,
      restoredCounts: zeroCounts,
    };
  }

  let recordingChecksumsVerified = 0;
  let recordingChecksumsFailed = 0;
  let deletedRecordingsRestoredAsDeleted = 0;
  for (const rec of bundle.payload.recordings) {
    if (rec.deletedAt !== null) {
      deletedRecordingsRestoredAsDeleted++;
      continue;
    }
    if (rec.contentBase64 === null || rec.contentSha256 === null) {
      recordingChecksumsFailed++;
      continue;
    }
    const actual = sha256Hex(Buffer.from(rec.contentBase64, 'base64'));
    if (actual === rec.contentSha256) recordingChecksumsVerified++;
    else recordingChecksumsFailed++;
  }
  if (recordingChecksumsFailed > 0) {
    return {
      restored: false,
      reason: `${recordingChecksumsFailed} voice recording binary checksum(s) failed verification`,
      manifestVerified: true,
      photoChecksumsVerified,
      photoChecksumsFailed,
      recordingChecksumsVerified,
      recordingChecksumsFailed,
      deletedRecordingsRestoredAsDeleted,
      restoredCounts: zeroCounts,
    };
  }

  for (const s of bundle.payload.sites) targetStore.sites.set(s.id, structuredClone(s));
  for (const l of bundle.payload.locations) targetStore.locations.set(l.id, structuredClone(l));
  for (const a of bundle.payload.assets) targetStore.assets.set(a.id, structuredClone(a));
  for (const p of bundle.payload.parts) targetStore.parts.set(p.id, structuredClone(p));
  for (const b of bundle.payload.stockBins) targetStore.stockBins.set(b.id, structuredClone(b));
  for (const pm of bundle.payload.pms) targetStore.pms.set(pm.id, structuredClone(pm));
  for (const wo of bundle.payload.workOrders) targetStore.workOrders.set(wo.id, structuredClone(wo));
  for (const mv of bundle.payload.partMovements) targetStore.partMovements.set(mv.id, structuredClone(mv));
  for (const po of bundle.payload.purchaseOrders) targetStore.purchaseOrders.set(po.id, structuredClone(po));
  for (const ph of bundle.payload.photos) targetStore.photos.set(ph.id, structuredClone(ph));
  for (const rec of bundle.payload.recordings) targetStore.recordings.set(rec.id, structuredClone(rec));
  for (const batch of bundle.payload.importBatches) {
    targetStore.importBatches.set(batch.id, structuredClone(batch));
  }
  for (const aud of bundle.payload.auditTrail) {
    targetStore.auditTrail.push(structuredClone(aud));
  }

  // Rule 8: Audit trail is restored as it was, with one added entry recording the restore
  const firstSiteId = bundle.payload.sites[0]?.id ?? 'system';
  targetStore.recordAudit({
    siteId: firstSiteId,
    entityKind: 'system',
    entityId: 'full-restore',
    action: 'system.restore',
    actor,
    occurredAt: restoredAt,
    before: null,
    after: { formatVersion: bundle.manifest.formatVersion, counts: bundle.manifest.counts },
  });

  return {
    restored: true,
    reason: null,
    manifestVerified: true,
    photoChecksumsVerified,
    photoChecksumsFailed,
    recordingChecksumsVerified,
    recordingChecksumsFailed,
    deletedRecordingsRestoredAsDeleted,
    restoredCounts: buildCounts(bundle.payload),
  };
}

/**
 * Verifies deep identity, field-value, and referential-link parity between
 * an original HumStore and a restored HumStore.
 */
export function verifyRestoreParity(original: HumStore, restored: HumStore): ParityReport {
  const mismatches: ParityMismatch[] = [];
  let checkedRecords = 0;
  let checkedLinks = 0;
  let brokenLinks = 0;

  const compareMap = <T extends { id: string }>(
    name: string,
    origMap: Map<string, T>,
    restMap: Map<string, T>,
  ) => {
    for (const [id, origVal] of origMap.entries()) {
      checkedRecords++;
      const restVal = restMap.get(id);
      if (!restVal) {
        mismatches.push({ collection: name, id, detail: 'Missing in restored store' });
        continue;
      }
      if (canonicalJson(origVal) !== canonicalJson(restVal)) {
        mismatches.push({
          collection: name,
          id,
          detail: 'Field values differ between original and restored record',
        });
      }
    }
    for (const id of restMap.keys()) {
      if (!origMap.has(id)) {
        mismatches.push({ collection: name, id, detail: 'Extra record present in restored store' });
      }
    }
  };

  compareMap('sites', original.sites, restored.sites);
  compareMap('locations', original.locations, restored.locations);
  compareMap('assets', original.assets, restored.assets);
  compareMap('parts', original.parts, restored.parts);
  compareMap('stockBins', original.stockBins, restored.stockBins);
  compareMap('pms', original.pms, restored.pms);
  compareMap('workOrders', original.workOrders, restored.workOrders);
  compareMap('partMovements', original.partMovements, restored.partMovements);
  compareMap('purchaseOrders', original.purchaseOrders, restored.purchaseOrders);
  compareMap('photos', original.photos, restored.photos);
  compareMap('recordings', original.recordings, restored.recordings);
  compareMap('importBatches', original.importBatches, restored.importBatches);

  // Rule 8: restored audit trail = original audit trail verbatim + 1 trailing system.restore entry
  if (restored.auditTrail.length !== original.auditTrail.length + 1) {
    mismatches.push({
      collection: 'auditTrail',
      id: '(length)',
      detail: `Expected original (${original.auditTrail.length}) + 1 restore entry, got ${restored.auditTrail.length}`,
    });
  } else {
    for (let i = 0; i < original.auditTrail.length; i++) {
      checkedRecords++;
      if (canonicalJson(original.auditTrail[i]) !== canonicalJson(restored.auditTrail[i])) {
        mismatches.push({
          collection: 'auditTrail',
          id: original.auditTrail[i].id,
          detail: `Audit entry at index ${i} differs`,
        });
      }
    }
    const last = restored.auditTrail.at(-1);
    if (!last || last.action !== 'system.restore') {
      mismatches.push({
        collection: 'auditTrail',
        id: last?.id ?? '(missing)',
        detail: 'Expected trailing system.restore audit entry per Import rule 8',
      });
    }
  }

  const checkLink = (
    collection: string,
    id: string,
    field: string,
    targetId: string | null,
    targetMap: Map<string, unknown>,
  ) => {
    if (targetId === null) return;
    checkedLinks++;
    if (!targetMap.has(targetId)) {
      brokenLinks++;
      mismatches.push({
        collection,
        id,
        detail: `Broken link ${field}=${targetId}`,
      });
    }
  };

  for (const loc of restored.locations.values()) {
    checkLink('locations', loc.id, 'siteId', loc.siteId, restored.sites);
    checkLink('locations', loc.id, 'parentLocationId', loc.parentLocationId, restored.locations);
  }
  for (const asset of restored.assets.values()) {
    checkLink('assets', asset.id, 'siteId', asset.siteId, restored.sites);
    checkLink('assets', asset.id, 'locationId', asset.locationId, restored.locations);
    checkLink('assets', asset.id, 'parentAssetId', asset.parentAssetId, restored.assets);
  }
  for (const bin of restored.stockBins.values()) {
    checkLink('stockBins', bin.id, 'siteId', bin.siteId, restored.sites);
    checkLink('stockBins', bin.id, 'partId', bin.partId, restored.parts);
  }
  for (const pm of restored.pms.values()) {
    checkLink('pms', pm.id, 'siteId', pm.siteId, restored.sites);
    checkLink('pms', pm.id, 'assetId', pm.assetId, restored.assets);
    checkLink('pms', pm.id, 'locationId', pm.locationId, restored.locations);
  }
  for (const wo of restored.workOrders.values()) {
    checkLink('workOrders', wo.id, 'siteId', wo.siteId, restored.sites);
    checkLink('workOrders', wo.id, 'assetId', wo.assetId, restored.assets);
    checkLink('workOrders', wo.id, 'locationId', wo.locationId, restored.locations);
    checkLink('workOrders', wo.id, 'parentWorkOrderId', wo.parentWorkOrderId, restored.workOrders);
    checkLink('workOrders', wo.id, 'pmId', wo.pmId, restored.pms);
  }
  for (const mv of restored.partMovements.values()) {
    checkLink('partMovements', mv.id, 'siteId', mv.siteId, restored.sites);
    checkLink('partMovements', mv.id, 'partId', mv.partId, restored.parts);
    checkLink('partMovements', mv.id, 'stockBinId', mv.stockBinId, restored.stockBins);
    checkLink('partMovements', mv.id, 'workOrderId', mv.workOrderId, restored.workOrders);
    checkLink('partMovements', mv.id, 'assetId', mv.assetId, restored.assets);
  }
  for (const po of restored.purchaseOrders.values()) {
    checkLink('purchaseOrders', po.id, 'siteId', po.siteId, restored.sites);
    for (const line of po.lines) {
      checkLink('purchaseOrders', po.id, `line[${line.lineNumber}].partId`, line.partId, restored.parts);
    }
  }
  for (const ph of restored.photos.values()) {
    checkLink('photos', ph.id, 'siteId', ph.siteId, restored.sites);
    checkLink('photos', ph.id, 'workOrderId', ph.workOrderId, restored.workOrders);
    checkLink('photos', ph.id, 'assetId', ph.assetId, restored.assets);
  }
  for (const rec of restored.recordings.values()) {
    checkLink('recordings', rec.id, 'siteId', rec.siteId, restored.sites);
    checkLink('recordings', rec.id, 'workOrderId', rec.workOrderId, restored.workOrders);
  }

  return {
    exactMatch: mismatches.length === 0 && brokenLinks === 0,
    checkedRecords,
    checkedLinks,
    brokenLinks,
    mismatches,
  };
}
