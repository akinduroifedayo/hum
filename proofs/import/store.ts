import type {
  AssetRecord,
  AuditEntry,
  EntityKind,
  ImportBatchRecord,
  LocationRecord,
  PartMovementRecord,
  PartRecord,
  PmScheduleRecord,
  PurchaseOrderRecord,
  Site,
  SourceFormat,
  StockBinRecord,
  VoiceRecordingRecord,
  WorkOrderRecord,
} from './types.ts';

export class HumStore {
  readonly sites = new Map<string, Site>();
  readonly locations = new Map<string, LocationRecord>();
  readonly assets = new Map<string, AssetRecord>();
  readonly parts = new Map<string, PartRecord>();
  readonly stockBins = new Map<string, StockBinRecord>();
  readonly pms = new Map<string, PmScheduleRecord>();
  readonly workOrders = new Map<string, WorkOrderRecord>();
  readonly partMovements = new Map<string, PartMovementRecord>();
  readonly purchaseOrders = new Map<string, PurchaseOrderRecord>();
  readonly recordings = new Map<string, VoiceRecordingRecord>();
  readonly auditTrail: AuditEntry[] = [];
  readonly importBatches = new Map<string, ImportBatchRecord>();

  private idCounters = new Map<string, number>();

  nextId(prefix: string): string {
    const n = (this.idCounters.get(prefix) ?? 0) + 1;
    this.idCounters.set(prefix, n);
    return `${prefix}-${String(n).padStart(5, '0')}`;
  }

  isEmpty(): boolean {
    return (
      this.sites.size === 0 &&
      this.locations.size === 0 &&
      this.assets.size === 0 &&
      this.parts.size === 0 &&
      this.stockBins.size === 0 &&
      this.pms.size === 0 &&
      this.workOrders.size === 0 &&
      this.partMovements.size === 0 &&
      this.purchaseOrders.size === 0 &&
      this.recordings.size === 0 &&
      this.auditTrail.length === 0 &&
      this.importBatches.size === 0
    );
  }

  clear(): void {
    this.sites.clear();
    this.locations.clear();
    this.assets.clear();
    this.parts.clear();
    this.stockBins.clear();
    this.pms.clear();
    this.workOrders.clear();
    this.partMovements.clear();
    this.purchaseOrders.clear();
    this.recordings.clear();
    this.auditTrail.length = 0;
    this.importBatches.clear();
    this.idCounters.clear();
  }

  addSite(site: Site): void {
    this.sites.set(site.id, structuredClone(site));
  }

  recordAudit(entry: Omit<AuditEntry, 'id'>): AuditEntry {
    const full: AuditEntry = {
      id: this.nextId('aud'),
      ...structuredClone(entry),
    };
    this.auditTrail.push(full);
    return full;
  }

  findByExternalId<T extends { externalSource: SourceFormat | null; externalId: string | null }>(
    collection: Map<string, T>,
    source: SourceFormat,
    externalId: string,
  ): T | undefined {
    for (const rec of collection.values()) {
      if (rec.externalSource === source && rec.externalId === externalId) {
        return rec;
      }
    }
    return undefined;
  }

  getCollection(kind: EntityKind): Map<string, { id: string }> {
    switch (kind) {
      case 'site':
        return this.sites;
      case 'location':
        return this.locations;
      case 'asset':
        return this.assets;
      case 'part':
        return this.parts;
      case 'stock_bin':
        return this.stockBins;
      case 'pm':
        return this.pms;
      case 'work_order':
        return this.workOrders;
      case 'part_movement':
        return this.partMovements;
      case 'purchase_order':
        return this.purchaseOrders;
      case 'recording':
        return this.recordings;
    }
  }

  /**
   * Computes total stock value + net issue charges vs. total receipts/opening balances
   * to verify that imported stock integrates cleanly with the parts cost ledger.
   */
  getSiteInventorySummary(siteId: string): {
    totalOnHandUnits: number;
    totalStockValueCents: number;
    openingBalanceMovementCount: number;
    openingBalanceValueCents: number;
  } {
    let totalOnHandUnits = 0;
    let totalStockValueCents = 0;
    for (const bin of this.stockBins.values()) {
      if (bin.siteId !== siteId) continue;
      const part = this.parts.get(bin.partId);
      totalOnHandUnits += bin.onHand;
      totalStockValueCents += bin.onHand * (part?.unitCostCents ?? 0);
    }

    let openingBalanceMovementCount = 0;
    let openingBalanceValueCents = 0;
    for (const mv of this.partMovements.values()) {
      if (mv.siteId !== siteId) continue;
      if (mv.direction === 'opening_balance') {
        openingBalanceMovementCount++;
        openingBalanceValueCents += mv.quantity * mv.unitCostCents;
      }
    }

    return {
      totalOnHandUnits,
      totalStockValueCents,
      openingBalanceMovementCount,
      openingBalanceValueCents,
    };
  }
}
