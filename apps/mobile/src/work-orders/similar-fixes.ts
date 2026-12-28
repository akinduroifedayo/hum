import { t } from "@hum/i18n/mobile";
import {
  creditedWords,
  parseSimilarFixes,
  partsCountForCloseOut,
  type SimilarFix,
  type WorkOrder,
  type WorkOrderEvent,
  workOrderEventOf,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { formatPhoneDuration } from "./hold-model.ts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";

export function similarReader(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, () => null, options);
  return (id: string, signal: AbortSignal) =>
    call(
      `/api/work-orders/${encodeURIComponent(id)}/similar-fixes`,
      { method: "GET", secret: true, token, signal },
      parseSimilarFixes,
    );
}

// The lane emits status before each pull and again just before onSynced.
// A queued rerun starts before the next timer turn, superseding that success.
export function fixSync(start: () => void) {
  const waiting = new Set<(success: boolean) => void>();
  let settle: ReturnType<typeof setTimeout> | undefined;
  let failure: number | null = null;
  function notify(success: boolean) {
    if (!waiting.size) return;
    clearTimeout(settle);
    settle = setTimeout(() => {
      for (const done of waiting) done(success);
    }, 0);
  }
  return {
    status(id: number | null) {
      clearTimeout(settle);
      if (id !== null && id !== failure) notify(false);
      failure = id;
    },
    synced: () => notify(true),
    sync(signal: AbortSignal) {
      return new Promise<boolean>((resolve) => {
        const abort = () => done(false);
        const limit = setTimeout(abort, 30000);
        function done(success: boolean) {
          clearTimeout(limit);
          waiting.delete(done);
          if (!waiting.size) clearTimeout(settle);
          signal.removeEventListener("abort", abort);
          resolve(success);
        }
        signal.addEventListener("abort", abort);
        waiting.add(done);
        start();
      });
    },
  };
}

type Source = Pick<
  PhoneWorkOrders,
  | "orders"
  | "guest"
  | "personId"
  | "may"
  | "closeOut"
  | "timeSheetOf"
  | "partIssueAccess"
  | "similar"
>;

export function visibleOrders(data: Source, order: WorkOrder) {
  const siteReader = !data.guest && data.may("readSiteRecords");
  return new Map(
    data.orders
      .filter(
        (w) =>
          w.site_id === order.site_id &&
          (data.guest ? w.assignee_ids.includes(data.personId) : siteReader),
      )
      .map((w) => [w.id, w]),
  );
}

export function liveFixes(data: Source, order: WorkOrder, fixes: SimilarFix[]) {
  const visible = visibleOrders(data, order);
  if (!visible.has(order.id)) return [];
  return fixes
    .filter((f) => f.id !== order.id && visible.has(f.id))
    .slice(0, 3);
}

type Completion = Pick<
  WorkOrderEvent,
  "work_order_id" | "created_at" | "made_at" | "id" | "kind" | "to_status"
>;

export function completionDates(
  store: Pick<DeviceStore, "records">,
  pending: readonly WorkOrderEvent[],
) {
  const events = store
    .records("work_order_event")
    .flatMap(({ data }) =>
      data.to_status === "complete" ? (workOrderEventOf(data) ?? []) : [],
    );
  return latestCompletions([...events, ...pending]);
}

export function latestCompletions(events: readonly Completion[]) {
  const last = new Map<string, Completion>();
  for (const event of events) {
    if (event.kind !== "moved" || event.to_status !== "complete") continue;
    const prev = last.get(event.work_order_id);
    if (
      !prev ||
      (Date.parse(event.created_at) - Date.parse(prev.created_at) ||
        event.id.localeCompare(prev.id)) > 0
    )
      last.set(event.work_order_id, event);
  }
  return new Map(
    [...last].map(([id, e]) => [
      id,
      e.made_at && Date.parse(e.made_at) < Date.parse(e.created_at)
        ? e.made_at
        : e.created_at,
    ]),
  );
}

function stock(data: Source, w: WorkOrder) {
  if (data.guest || data.partIssueAccess?.siteId !== w.site_id) return [];
  const issues =
    data.partIssueAccess.api.movements?.snapshot(w.site_id, {
      work_order_id: w.id,
    })?.issues ?? [];
  // The phone syncs movement quantities, but the catalogue needs signal.
  return issues
    .filter((i) => partsCountForCloseOut(i) && i.remaining_quantity > 0)
    .map((i) => ({
      quantity: i.remaining_quantity,
      name: t("mobile.similar.partUnknown"),
    }));
}

export type PhoneFix = Omit<SimilarFix, "completed_at"> & {
  completed_at: string | null;
};

export function heldFixes(
  data: Source,
  order: WorkOrder,
  now: string,
): PhoneFix[] {
  const visible = visibleOrders(data, order);
  if (!visible.has(order.id)) return [];
  const finished = (w: WorkOrder) =>
    w.status === "complete" || w.status === "closed";
  const dates = data.similar?.completions();
  const completedAt = (w: WorkOrder) => dates?.get(w.id) ?? w.status_since;
  // A guest's phone gets no history, so it holds closed work without its
  // completion. The closing date never dates that work, nor puts it among
  // dated work; it only orders the undated.
  const undated = (w: WorkOrder) =>
    data.guest && w.status === "closed" && !dates?.has(w.id);
  const own = finished(order) ? Date.parse(completedAt(order)) : Infinity;
  return [...visible.values()]
    .filter(
      (w) =>
        w.id !== order.id &&
        w.version > 0 &&
        w.code &&
        finished(w) &&
        w.asset_id === order.asset_id &&
        (order.asset_id !== null || w.location_id === order.location_id),
    )
    .map((w) => ({ w, at: completedAt(w), dated: !undated(w) }))
    .filter(
      ({ w, at }) =>
        Date.parse(at) < own || (Date.parse(at) === own && w.id < order.id),
    )
    .sort(
      (a, b) =>
        Number(b.dated) - Number(a.dated) ||
        Number(b.w.work_type === order.work_type) -
          Number(a.w.work_type === order.work_type) ||
        Date.parse(b.at) - Date.parse(a.at) ||
        b.w.id.localeCompare(a.w.id),
    )
    .slice(0, 3)
    .map(({ w, at, dated }) => {
      const notes = data.closeOut?.shown(w.id);
      const sheet = data.timeSheetOf(w.id, now);
      return {
        id: w.id,
        code: w.code ?? "",
        problem: notes?.problem?.text ?? w.title,
        ...(!notes?.problem && w.title_by ? { problem_by: w.title_by } : {}),
        cause: notes?.cause?.text ?? null,
        remedy: notes?.remedy?.text ?? null,
        parts: notes?.parts_used?.length
          ? notes.parts_used.map(({ name, quantity }) => ({ name, quantity }))
          : stock(data, w),
        worked_ms: data.guest
          ? (sheet.people.find((p) => p.person_id === data.personId)
              ?.total_ms ?? 0)
          : sheet.worked_ms,
        completed_at: dated ? at : null,
        other_asset: null,
      };
    });
}

export function fixText(fix: PhoneFix, here: string, zone: string) {
  const other = fix.other_asset;
  const where = other
    ? t("mobile.similar.same", { asset: other.code ?? other.name })
    : here;
  const date =
    fix.completed_at === null
      ? t("mobile.similar.dateUnknown")
      : new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: zone,
        }).format(new Date(fix.completed_at));
  const fields = [
    { label: t("mobile.similar.cause"), value: fix.cause },
    { label: t("mobile.similar.remedy"), value: fix.remedy },
    {
      label: t("mobile.similar.parts"),
      value: fix.parts
        .map(({ name, quantity }) =>
          t("mobile.similar.part", { name, quantity }),
        )
        .join(", "),
    },
    {
      label: t("mobile.similar.time"),
      value: fix.worked_ms > 0 ? formatPhoneDuration(fix.worked_ms) : null,
    },
  ].filter((row): row is { label: string; value: string } => !!row.value);
  const note =
    !fix.cause && !fix.remedy && !fix.parts.length
      ? t("mobile.similar.notes")
      : null;
  const label = [
    creditedWords(fix.problem, fix.problem_by),
    fix.code,
    where,
    date,
    note,
    ...fields.map((row) => `${row.label} ${row.value}`),
  ]
    .filter(Boolean)
    .join(". ");
  return { where, date, fields, note, label };
}
