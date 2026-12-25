import { t } from "@hum/i18n/session";
import { flattenPartBins, type PartSummary } from "./parts.ts";
import { intervalDay } from "./pm-interval-proposal.ts";
import type { Session } from "./sample-session.ts";
import {
  arrivalBalance,
  receiptPreview,
  type Shipment,
  type TransferApi,
  type TransferIntent,
  transferQuantity,
  transferRate,
  transferRights,
} from "./transfer-client.ts";

export const transferWords = {
  heading: t("session.transfer.heading"),
  from: t("session.transfer.from"),
  to: t("session.transfer.to"),
  site: t("session.transfer.site"),
  bin: t("session.transfer.bin"),
  qty: t("session.transfer.qty"),
  transit: t("session.transfer.transit"),
  received: t("session.transfer.received"),
  rate: t("session.transfer.rate"),
  await: t("session.transfer.await"),
  cancel: t("session.transfer.cancel"),
  retry: t("session.transfer.retry"),
  review: t("session.transfer.review"),
  offline: t("session.transfer.offline"),
  pending: t("session.transfer.pending"),
  unknown: t("session.transfer.unknown"),
  failed: t("session.transfer.failed"),
  empty: t("session.transfer.empty"),
  onHand: t("session.transfer.onHand"),
  load: t("session.transfer.load"),
  select: t("session.transfer.select"),
  history: t("session.transfer.history"),
  invalid: t("session.transfer.invalid"),
  preview: t("session.transfer.preview"),
  date: t("session.transfer.date"),
  original: t("session.transfer.original"),
  unchanged: t("session.transfer.unchanged"),
  rateInvalid: t("session.transfer.rateInvalid"),
  unavailable: t("session.transfer.unavailable"),
  balance: t("session.transfer.balance"),
  new: t("session.transfer.new"),
  none: t("session.transfer.none"),
  saving: t("session.transfer.saving"),
  expected: t("session.transfer.expected"),
  serial: t("session.transfer.serials"),
  scan: t("session.transfer.scan"),
  scanSerial: t("session.serial-spare.scanNumber"),
  addSerial: t("session.transfer.addSerial"),
  serialUnavailable: t("session.transfer.serialUnavailable"),
  serialsChanged: t("session.transfer.serialsChanged"),
  noSerials: t("session.serial-spare.noEligible"),
};
const w = transferWords;
type Choice = { id: string; label: string };
type Field = "source" | "site" | "bin" | "quantity" | "rate";
type Draft = Record<Field, string>;
export interface MovementQueue {
  pending: () => boolean;
  enqueue: (intent: TransferIntent, row?: Shipment) => boolean;
}
export interface TransferProps {
  api: TransferApi;
  site: string;
  session: Session;
  part: PartSummary;
  record?: { id: string; read: () => Promise<Shipment> };
  online: boolean;
  queue?: MovementQueue | undefined;
  signedOut: () => void;
  updated: (p: PartSummary) => void;
}
const blank: Draft = { source: "", site: "", bin: "", quantity: "1", rate: "" };
function round(n: number) {
  return Math.round(n * 1000) / 1000;
}
function path(end: Shipment["source"]) {
  return [end.site_name, end.storeroom_name, end.bin_name].join(" / ");
}
export function transferView(props: TransferProps) {
  const { site, session, api } = props;
  const client = api(site, props.part.id);
  const rights = transferRights(session, site);
  let part = props.part;
  let rows: Shipment[] = [];
  let draft = { ...blank };
  let bins: (Choice & { onHand: number })[] = [];
  const cache = new Map<string, typeof bins>();
  let active: string | null = props.record?.id ?? null;
  let note = "",
    loading = false,
    saving = false,
    loaded = false,
    online = props.online,
    disposed = false;
  let attempt: TransferIntent | null = null;
  let seq = 0;
  let serialRead = 0;
  let serialOptions: string[] | null = null;
  let chosenSerials: string[] = [];
  let scanDraft = "";
  let readingSerials = false;
  const typed = () => JSON.stringify([draft, chosenSerials, scanDraft]);
  /** What was typed when the transfer opened, or was last saved. */
  let openedAt = typed();
  let version = 0;
  const listeners = new Set<() => void>();
  function emit() {
    if (disposed) return;
    version++;
    for (const f of listeners) f();
  }
  function denied(e: unknown) {
    if (!(e instanceof Error)) return false;
    if (["signed_out", "session_ended"].includes(e.message)) {
      props.signedOut();
      return true;
    }
    return ["not_found", "role_refused"].includes(e.message);
  }
  function redact() {
    cache.clear();
    rows = [];
    bins = [];
    active = null;
    note = w.unavailable;
    loaded = false;
  }
  async function load(review = false) {
    if (!online || saving) return;
    const n = ++seq;
    loading = true;
    note = "";
    emit();
    try {
      const [history, fresh] = await Promise.all([
        props.record ? props.record.read().then((row) => [row]) : client.list(),
        client.detail(),
      ]);
      if (n !== seq || disposed) return;
      part = fresh;
      rows = history;
      cache.clear();
      if (props.queue && rights.dispatch)
        void client
          .bins(site)
          .then((result) => {
            if (n === seq && !disposed) cache.set(site, result);
          })
          .catch(() => {});
      loaded = true;
      attempt = client.retry();
      if (props.record) active = props.record.id;
      if (review) {
        note = w.review;
        if (!props.record) active = null;
      }
      if (attempt) note = w.unknown;
      props.updated(part);
    } catch (e) {
      if (n === seq && !disposed) {
        redact();
        if (!denied(e)) note = w.failed;
      }
    } finally {
      if (n === seq) {
        loading = false;
        emit();
      }
    }
  }
  async function readSerials(message = "") {
    if (saving || attempt || active !== "new" || !part.tracks_serial_spares)
      return;
    const request = ++serialRead;
    const source = draft.source;
    note = message;
    chosenSerials = [];
    scanDraft = "";
    serialOptions = null;
    readingSerials = Boolean(source && online);
    emit();
    if (!readingSerials) return;
    try {
      const options = await client.availableSerials(source);
      if (request === serialRead && active === "new" && !disposed)
        serialOptions = options;
    } catch (e) {
      if (request === serialRead && active === "new" && !disposed) {
        if (denied(e)) redact();
        else note = w.failed;
      }
    } finally {
      if (request === serialRead) {
        readingSerials = false;
        emit();
      }
    }
  }
  function selectSerials(serials: string[]) {
    if (
      saving ||
      attempt ||
      props.queue?.pending() ||
      active !== "new" ||
      !serialOptions
    )
      return;
    chosenSerials = [...new Set(serials)].filter((serial) =>
      serialOptions?.includes(serial),
    );
    note = "";
    emit();
  }
  function editScan(value: string) {
    scanDraft = value;
    emit();
  }
  function scanSerial(raw = scanDraft) {
    if (
      saving ||
      attempt ||
      props.queue?.pending() ||
      active !== "new" ||
      !serialOptions
    )
      return false;
    const serial = raw.trim();
    if (!serialOptions.includes(serial)) {
      note = w.serialUnavailable;
      emit();
      return false;
    }
    scanDraft = "";
    selectSerials([...chosenSerials, serial]);
    return true;
  }
  async function destinations(id: string) {
    const n = ++seq;
    bins = [];
    draft.site = id;
    draft.bin = "";
    note = "";
    if (!id) {
      loading = false;
      emit();
      return;
    }
    loading = true;
    emit();
    try {
      const result = online ? await client.bins(id) : cache.get(id);
      if (n === seq && result) {
        bins = result;
        cache.set(id, result);
      }
    } catch (e) {
      if (n === seq && !disposed) {
        if (denied(e)) redact();
        else note = w.failed;
      }
    } finally {
      if (n === seq) {
        loading = false;
        emit();
      }
    }
  }
  function edit(key: Field, value: string) {
    if (saving || attempt || props.queue?.pending()) return;
    if (key === "site") {
      void destinations(value);
      return;
    }
    draft = { ...draft, [key]: value };
    note = "";
    if (key === "source") {
      draft.bin = "";
      void readSerials();
    }
    emit();
  }
  function choose(id: string | null) {
    if (saving || (attempt && id !== null)) return;
    active = id;
    note = "";
    draft = { ...blank };
    bins = [];
    serialRead++;
    serialOptions = null;
    chosenSerials = [];
    scanDraft = "";
    readingSerials = false;
    if (id === "new") {
      draft.source = flattenPartBins(part)[0]?.id ?? "";
      draft.site = site;
    }
    openedAt = typed();
    if (id === "new") {
      void destinations(site);
      void readSerials();
    } else emit();
  }
  function snapshot() {
    const source = flattenPartBins(part).find((b) => b.id === draft.source);
    const tracked = Boolean(part.tracks_serial_spares);
    const qty = tracked
      ? chosenSerials.length
      : transferQuantity(draft.quantity);
    const selected = rows.find((r) => r.id === active);
    const fields: {
      key: Field;
      label: string;
      value: string;
      options?: Choice[];
      /** What is wrong with it, in the words a refused submit uses. */
      problem?: string | undefined;
    }[] = [];
    const details: { label: string; value: string; serials?: string[] }[] = [];
    const detail = (label: string, value: string | number) =>
      details.push({ label, value: String(value) });
    let primary = "",
      valid = false;
    const queue = props.queue;
    const pending = queue?.pending() ?? false;
    const amount = (n: number) =>
      tracked
        ? t(n === 1 ? "session.transfer.oneUnit" : "session.transfer.units", {
            count: n,
          })
        : n + " " + part.stock_unit;
    if (active === "new" && rights.dispatch) {
      const targets = bins.filter((b) => b.id !== source?.bin_id);
      fields.push(
        {
          key: "source",
          label: w.from,
          value: draft.source,
          options: flattenPartBins(part).map((b) => ({
            id: b.id,
            label: [
              session.sites.find((s) => s.id === site)?.name,
              b.storeroom_name,
              b.bin_name,
            ].join(" / "),
          })),
        },
        {
          key: "site",
          label: w.site,
          value: draft.site,
          options: session.sites
            .filter((s) => part.scope === "shared" || s.id === site)
            .map((s) => ({ id: s.id, label: s.name })),
        },
        { key: "bin", label: w.bin, value: draft.bin, options: targets },
      );
      if (!tracked)
        fields.push({
          key: "quantity",
          label: w.qty,
          value: draft.quantity,
          problem:
            !source || (qty && qty <= source.on_hand) ? undefined : w.invalid,
        });
      valid =
        !!source &&
        !!qty &&
        qty <= source.on_hand &&
        targets.some((b) => b.id === draft.bin);
      if (source && qty && !pending) {
        detail(w.balance, source.on_hand + " → " + round(source.on_hand - qty));
        detail(w.transit, amount(qty));
        const dest = targets.find((b) => b.id === draft.bin);
        if (draft.bin)
          detail(w.unchanged, String(dest?.onHand ?? w.unavailable));
      }
      primary = qty
        ? t("session.transfer.send", { amount: amount(qty) })
        : w.new;
    } else if (selected) {
      const r = selected;
      detail(w.heading, t("session.transfer.record", { id: r.id }));
      detail(w.from, path(r.source));
      detail(w.to, path(r.destination));
      detail(w.date, intervalDay(r.shipment_date));
      detail(r.serial_numbers?.length ? w.expected : w.qty, amount(r.quantity));
      if (r.serial_numbers?.length)
        details.push({ label: w.serial, value: "", serials: r.serial_numbers });
      const cost = r.cost;
      if (cost) {
        detail(w.original, cost.original_currency + " " + cost.original_value);
        const direction = t("session.transfer.direction", {
          from: cost.original_currency,
          to: cost.receiving_currency,
        });
        if (cost.rate) detail(direction, cost.rate);
        if (cost.converted_value)
          detail(
            w.preview,
            cost.receiving_currency + " " + cost.converted_value,
          );
        if (
          r.needs_rate &&
          rights.rate &&
          r.destination.site_id === site &&
          online
        ) {
          valid = transferRate(draft.rate);
          fields.push({
            key: "rate",
            label: direction,
            value: draft.rate,
            problem: valid ? undefined : w.rateInvalid,
          });
          if (valid)
            detail(
              w.preview,
              cost.receiving_currency +
                " " +
                receiptPreview(cost.original_value, draft.rate),
            );
          primary = w.rate;
        }
      }
      if (r.status === "received") detail(w.received, r.received_at ?? "");
      else if (r.needs_rate && !primary) detail(w.transit, w.await);
      else if (
        !r.needs_rate &&
        !props.record &&
        rights.receive &&
        r.destination.site_id === site
      ) {
        const current = arrivalBalance(part, r);
        if (!pending) {
          detail(w.onHand, current + " → " + round(current + r.quantity));
          detail(w.transit, r.quantity + " → 0");
        }
        primary = t("session.transfer.take", { amount: amount(r.quantity) });
        valid = true;
      }
    }
    return {
      fields,
      details,
      serialPicker:
        active === "new" && tracked && source
          ? {
              options: serialOptions,
              selected: chosenSerials,
              reading: readingSerials,
              scanDraft,
            }
          : null,
      primary,
      active,
      online,
      loading,
      saving,
      loaded,
      pending,
      /** Leaving would drop something typed and not sent. */
      changed: !!active && !pending && !attempt && typed() !== openedAt,
      valid:
        valid &&
        !loading &&
        !saving &&
        !pending &&
        !attempt &&
        (online || !!queue),
      note: pending ? w.pending : note || (!online ? w.offline : ""),
      canStart:
        loaded &&
        !props.record &&
        rights.dispatch &&
        (online || (!!queue && cache.size > 0)) &&
        !pending &&
        !attempt,
      retry: !!attempt,
      rows: rows.map((r) => {
        const row = {
          state: r.status === "received" ? w.received : w.transit,
          amount: amount(r.quantity),
          path: path(r.source) + " → " + path(r.destination),
          date: intervalDay(r.shipment_date),
        };
        return { id: r.id, ...row, label: Object.values(row).join(" · ") };
      }),
    };
  }
  async function submit() {
    if (saving || loading || disposed) return;
    const selected = rows.find((r) => r.id === active);
    if (!attempt && !snapshot().valid) {
      note = selected?.needs_rate ? w.rateInvalid : w.invalid;
      emit();
      return;
    }
    const source = flattenPartBins(part).find((b) => b.id === draft.source);
    const intent =
      attempt ??
      (selected
        ? selected.needs_rate
          ? client.rate(selected.id, draft.rate)
          : client.receive(selected.id, arrivalBalance(part, selected))
        : source
          ? client.dispatch(
              source.id,
              draft.site,
              draft.bin,
              part.tracks_serial_spares
                ? chosenSerials.length
                : Number(draft.quantity),
              source.on_hand,
              part.tracks_serial_spares ? chosenSerials : undefined,
            )
          : null);
    if (!intent) return;
    saving = true;
    note = "";
    emit();
    let refresh = false;
    try {
      if (!online) {
        if (!attempt && props.queue?.enqueue(intent, selected)) {
          note = w.pending;
          openedAt = typed();
          if (!selected?.serial_numbers?.length && !part.tracks_serial_spares)
            active = null;
        } else note = w.offline;
        return;
      }
      const result = await client.send(intent);
      if (disposed || !result) return;
      attempt = null;
      active = result.id;
      openedAt = typed();
      rows = [result, ...rows.filter((x) => x.id !== result.id)];
      refresh = true;
    } catch (e) {
      if (disposed) return;
      if (denied(e)) {
        redact();
        attempt = null;
      } else if (
        e instanceof Error &&
        [
          "unreachable",
          "no_connection",
          "server_error",
          "invalid_shipment",
        ].includes(e.message)
      ) {
        attempt = intent;
        note = w.unknown;
      } else if (
        e instanceof Error &&
        [
          "transfer_serials_changed",
          "transfer_review_required",
          "insufficient_stock",
        ].includes(e.message) &&
        part.tracks_serial_spares &&
        active === "new"
      ) {
        attempt = null;
        saving = false;
        const source = draft.source;
        chosenSerials = [];
        await load();
        if (!disposed && active === "new" && draft.source === source)
          await readSerials(w.serialsChanged);
      } else {
        attempt = null;
        refresh = true;
        active = null;
        note = w.review;
      }
    } finally {
      saving = false;
      if (!disposed && refresh) void load(note === w.review);
      emit();
    }
  }
  return {
    snapshot,
    choose,
    edit,
    selectSerials,
    scanSerial,
    editScan,
    readSerials,
    submit,
    load,
    subscribe(f: () => void) {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    version: () => version,
    connect(value: boolean) {
      disposed = false;
      online = value;
      if (value) {
        void load();
        if (active === "new" && !attempt && !saving && !props.queue?.pending())
          void readSerials();
      } else {
        seq++;
        serialRead++;
        readingSerials = false;
        loading = false;
        rows = rows.map((r) => ({ ...r, cost: null }));
        emit();
      }
    },
    dispose() {
      disposed = true;
      seq++;
      serialRead++;
    },
  };
}
