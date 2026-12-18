import { isObject } from "./parse.ts";
import type { KitJournal } from "./part-kit-client.ts";
import {
  flattenPartBins,
  type PartSummary,
  parsePartDetail,
  parseStoreroomsList,
} from "./parts.ts";
import { mayHere, type Session } from "./sample-session.ts";
import {
  availableSerialsPath,
  parseAvailableSerials,
} from "./serial-spares.ts";

interface End {
  site_id: string;
  site_name: string;
  bin_id: string;
  bin_name: string;
  storeroom_name: string;
}
export interface Shipment {
  id: string;
  sync_id: string;
  part_id: string;
  part_name: string;
  part_code: string;
  quantity: number;
  serial_numbers?: string[];
  status: "in_transit" | "received";
  shipment_date: string;
  received_at: string | null;
  needs_rate: boolean;
  source: End;
  destination: End;
  cost: null | {
    original_currency: string;
    receiving_currency: string;
    original_value: string;
    rate: string | null;
    converted_value: string | null;
  };
}

function validEnd(end: unknown): end is End {
  return (
    isObject(end) &&
    [
      end.site_id,
      end.site_name,
      end.bin_id,
      end.bin_name,
      end.storeroom_name,
    ].every((s) => typeof s === "string")
  );
}
export function parseShipment(
  value: unknown,
  site: string,
  part: string,
): Shipment {
  if (
    !isObject(value) ||
    typeof value.id !== "string" ||
    typeof value.sync_id !== "string" ||
    value.part_id !== part ||
    !validEnd(value.source) ||
    !validEnd(value.destination) ||
    (value.source.site_id !== site && value.destination.site_id !== site) ||
    typeof value.quantity !== "number" ||
    !(value.quantity > 0) ||
    (value.serial_numbers !== undefined &&
      (!Array.isArray(value.serial_numbers) ||
        value.serial_numbers.length !== value.quantity ||
        !value.serial_numbers.every((serial) => typeof serial === "string"))) ||
    typeof value.needs_rate !== "boolean" ||
    (value.status !== "received" && value.status !== "in_transit") ||
    (value.cost !== null &&
      (!isObject(value.cost) ||
        typeof value.cost.original_currency !== "string" ||
        typeof value.cost.receiving_currency !== "string" ||
        typeof value.cost.original_value !== "string" ||
        !/^\d+(\.\d{1,4})?$/.test(value.cost.original_value) ||
        !(value.cost.rate === null || typeof value.cost.rate === "string") ||
        !(
          value.cost.converted_value === null ||
          typeof value.cost.converted_value === "string"
        )))
  )
    throw new Error("invalid_shipment");
  return value as unknown as Shipment;
}
export function transferFailure(value: unknown) {
  return isObject(value) && typeof value.error === "string"
    ? { error: value.error }
    : null;
}

type Request = (
  path: string,
  body?: Record<string, unknown>,
) => Promise<unknown>;
export interface TransferIntent {
  path: string;
  body: Record<string, unknown>;
}
export function transferClient(
  request: Request,
  uuid: () => string,
  journal?: KitJournal,
  actor?: string,
) {
  return (site: string, part: string) => {
    const root = "/api/sites/" + encodeURIComponent(site);
    const base = root + "/part-transfers";
    const key = JSON.stringify(["transfers", actor, site, part]);
    const storage = actor ? journal : undefined;
    let pending: TransferIntent | null = null;
    const parse = (x: unknown) => parseShipment(x, site, part);
    const retry = (): TransferIntent | null => {
      const raw = storage?.getItem(key);
      if (!raw) return pending;
      const saved = JSON.parse(raw);
      if (
        !isObject(saved) ||
        !isObject(saved.body) ||
        typeof saved.path !== "string" ||
        !(
          saved.path === base ||
          (saved.path.startsWith(base + "/") &&
            /^[a-f0-9-]+\/receive$/i.test(saved.path.slice(base.length + 1)))
        )
      )
        throw new Error("invalid_intent");
      return { path: saved.path, body: saved.body };
    };
    const clear = () => {
      pending = null;
      storage?.removeItem(key);
    };
    return {
      retry,
      async list() {
        const data = await request(
          base + "?part_id=" + encodeURIComponent(part),
        );
        if (!isObject(data) || !Array.isArray(data.transfers))
          throw new Error("invalid_list");
        return data.transfers.map(parse);
      },
      async availableSerials(bin: string) {
        return parseAvailableSerials(
          await request(availableSerialsPath(site, bin)),
        );
      },
      async detail() {
        const p = parsePartDetail(
          await request(root + "/parts/" + encodeURIComponent(part)),
        ).part;
        if (p.id !== part) throw new Error("not_found");
        return p;
      },
      async bins(destination: string) {
        const { storerooms } = parseStoreroomsList(
          await request(
            "/api/sites/" + encodeURIComponent(destination) + "/storerooms",
          ),
        );
        const balance = parsePartDetail(
          await request(
            "/api/sites/" +
              encodeURIComponent(destination) +
              "/parts/" +
              encodeURIComponent(part),
          ),
        ).part;
        if (balance.id !== part) throw new Error("not_found");
        const byBin = new Map(
          flattenPartBins(balance).map((b) => [b.bin_id, b.on_hand]),
        );
        return storerooms
          .filter((r) => r.site_id === destination)
          .flatMap((r) =>
            r.bins.map((b) => ({
              id: b.id,
              onHand: byBin.get(b.id) ?? 0,
              label: r.name + " / " + b.name,
            })),
          );
      },
      dispatch(
        source: string,
        destination: string,
        bin: string,
        quantity: number,
        balance: number,
        serials?: string[],
      ): TransferIntent {
        return {
          path: base,
          body: {
            id: uuid(),
            source_part_bin_id: source,
            destination_site_id: destination,
            destination_bin_id: bin,
            quantity,
            source_on_hand: balance,
            ...(serials && { serial_numbers: serials }),
            made_at: new Date().toISOString(),
          },
        };
      },
      receive(id: string, balance: number): TransferIntent {
        return {
          path: base + "/" + encodeURIComponent(id) + "/receive",
          body: {
            change_id: uuid(),
            destination_on_hand: balance,
            made_at: new Date().toISOString(),
          },
        };
      },
      rate(id: string, rate: string): TransferIntent {
        return {
          path: base + "/" + encodeURIComponent(id) + "/rate",
          body: { rate },
        };
      },
      async send(intent: TransferIntent, offline = false) {
        if (!intent.path.endsWith("/rate")) {
          if (offline && !storage) throw new Error("offline");
          storage?.setItem(key, JSON.stringify(intent));
          pending = intent;
        }
        if (offline) return null;
        try {
          const answer = parse(await request(intent.path, intent.body));
          clear();
          return answer;
        } catch (e) {
          if (
            e instanceof Error &&
            [
              "transfer_review_required",
              "transfer_serials_changed",
              "insufficient_stock",
              "balance_out_of_range",
              "role_refused",
              "not_found",
              "bad_request",
              "transfer_already_received",
              "transfer_identity_conflict",
              "shipment_rate_required",
            ].includes(e.message)
          )
            clear();
          throw e;
        }
      },
    };
  };
}
export type TransferApi = ReturnType<typeof transferClient>;
export function transferQuantity(text: string) {
  return /^\d+(\.\d{1,3})?$/.test(text) &&
    Number.isSafeInteger(Math.round(Number(text) * 1000)) &&
    Number(text) > 0 &&
    Number(text) < 1e11
    ? Number(text)
    : null;
}
export function transferRate(text: string) {
  return (
    /^\d{1,12}(\.\d{1,8})?$/.test(text) &&
    Number.isFinite(Number(text)) &&
    Number(text) > 0
  );
}
export function transferRights(session: Session, site: string) {
  const here =
    session.sites.find((s) => s.code === session.currentSiteCode)?.id === site;
  return {
    dispatch: here && mayHere(session, "dispatchPartTransfers"),
    receive: here && mayHere(session, "receivePartTransfers"),
    rate: here && mayHere(session, "recordPartTransferRate"),
  };
}
export function arrivalBalance(part: PartSummary, shipment: Shipment) {
  return (
    flattenPartBins(part).find((b) => b.bin_id === shipment.destination.bin_id)
      ?.on_hand ?? 0
  );
}

export function receiptPreview(original: string, rate: string) {
  const decimal = (s: string, places: number) => {
    const [whole, fraction = ""] = s.split(".");
    return BigInt(whole + fraction.padEnd(places, "0"));
  };
  const scaled =
    (decimal(original, 4) * decimal(rate, 8) + 50000000n) / 100000000n;
  return (
    String(scaled / 10000n) + "." + String(scaled % 10000n).padStart(4, "0")
  );
}
