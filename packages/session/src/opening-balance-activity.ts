import { isObject, SessionViewError, str } from "./parse.ts";

export interface OpeningBalanceLine {
  id: string;
  quantity: number;
  unitCost: number;
  value: number;
}

interface OpeningBalanceBin {
  id: string;
  name: string;
  lines: OpeningBalanceLine[];
}

export interface OpeningBalanceBatch {
  id: string;
  postedAt: string;
  currency: string;
  siteOpeningValue: number;
  averagePerStockUnit: number;
  storerooms: readonly {
    id: string;
    name: string;
    bins: readonly OpeningBalanceBin[];
  }[];
}

export function openingBalanceActivityPath(
  siteId: string,
  partId: string,
): string {
  return `/api/sites/${encodeURIComponent(siteId)}/parts/opening-balances?part_id=${encodeURIComponent(partId)}`;
}

function amount(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new SessionViewError(path);
  return value;
}

export function parseOpeningBalanceActivity(
  body: unknown,
  siteId: string,
  partId: string,
): OpeningBalanceBatch[] {
  if (
    !isObject(body) ||
    body.site_id !== siteId ||
    !Array.isArray(body.entries) ||
    !isObject(body.site_summary) ||
    body.site_summary.entry_count !== body.entries.length
  )
    throw new SessionViewError("opening balances");

  const batches = new Map<
    string,
    {
      id: string;
      postedAt: string;
      currency: string;
      quantity: number;
      value: number;
      storerooms: Map<
        string,
        { id: string; name: string; bins: Map<string, OpeningBalanceBin> }
      >;
    }
  >();
  const entryIds = new Set<string>();
  for (const row of body.entries) {
    if (!isObject(row) || row.part_id !== partId)
      throw new SessionViewError("opening balance entry");

    const id = str(row.id, "entry.id");
    const batchId = str(row.batch_id, "entry.batch_id");
    const postedAt = str(row.created_at, "entry.created_at");
    const currency = str(row.currency, "entry.currency");
    const storeroomId = str(row.storeroom_id, "entry.storeroom_id");
    const binId = str(row.bin_id, "entry.bin_id");
    const quantity = amount(row.quantity, "entry.quantity");
    const unitCost = amount(row.unit_cost, "entry.unit_cost");
    const value = amount(row.total_value, "entry.total_value");
    if (
      entryIds.has(id) ||
      !Number.isFinite(Date.parse(postedAt)) ||
      !/^[A-Z]{3}$/.test(currency) ||
      quantity === 0
    )
      throw new SessionViewError("opening balance entry");
    entryIds.add(id);

    let batch = batches.get(batchId);
    if (!batch) {
      batch = {
        id: batchId,
        postedAt,
        currency,
        quantity: 0,
        value: 0,
        storerooms: new Map(),
      };
      batches.set(batchId, batch);
    }
    if (batch.currency !== currency)
      throw new SessionViewError("opening balance batch");
    if (postedAt < batch.postedAt) batch.postedAt = postedAt;

    let storeroom = batch.storerooms.get(storeroomId);
    if (!storeroom) {
      storeroom = {
        id: storeroomId,
        name: str(row.storeroom_name, "entry.storeroom_name"),
        bins: new Map(),
      };
      batch.storerooms.set(storeroomId, storeroom);
    }
    let bin = storeroom.bins.get(binId);
    if (!bin) {
      bin = { id: binId, name: str(row.bin_name, "entry.bin_name"), lines: [] };
      storeroom.bins.set(binId, bin);
    }
    bin.lines.push({ id, quantity, unitCost, value });
    batch.quantity = Number((batch.quantity + quantity).toFixed(3));
    batch.value = Number((batch.value + value).toFixed(4));
  }

  const totals = new Map<string, { quantity: number; value: number }>();
  return [...batches.values()]
    .map((batch) => {
      const previous = totals.get(batch.currency);
      const quantity = Number(
        ((previous?.quantity ?? 0) + batch.quantity).toFixed(3),
      );
      const value = Number(((previous?.value ?? 0) + batch.value).toFixed(4));
      totals.set(batch.currency, { quantity, value });
      return {
        id: batch.id,
        postedAt: batch.postedAt,
        currency: batch.currency,
        siteOpeningValue: value,
        averagePerStockUnit: value / quantity,
        storerooms: [...batch.storerooms.values()].map((room) => ({
          id: room.id,
          name: room.name,
          bins: [...room.bins.values()],
        })),
      };
    })
    .reverse();
}

export function openingBalanceFormats(currency: string) {
  const money = new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    currencyDisplay: "code",
    maximumFractionDigits: 4,
  });
  const quantity = new Intl.NumberFormat("en", { maximumFractionDigits: 3 });
  return { money: money.format, quantity: quantity.format };
}

export function openingBalanceDate(
  postedAt: string,
  timeZone?: string,
): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(postedAt));
}
