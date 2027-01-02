import { t } from "@hum/i18n/mobile";
import {
  failedChoices,
  failedComponentLabel,
  failedLabel,
  failedQuestion,
  plannedChoices,
  plannedLabel,
  siteDayTime,
  stopReasonLabel,
  stopStart,
  unknownReasonLabel,
} from "@hum/session";
import type { DeviceStore, RefusedChange } from "@hum/sync/device";
import { stopRights } from "../assets/stops.ts";
import type { RecordRef } from "./model.ts";

type Fields = Record<string, unknown>;
type Action = "new" | "answer" | "correct";
export function stopAction({ change }: RefusedChange): Action | null {
  if (change.table !== "asset_downtime") return null;
  return change.op === "create"
    ? "new"
    : change.fields.kind
      ? stopEntryAction(change.fields)
      : null;
}

export function stopEntryAction({ kind }: Fields): Action | null {
  if (!kind) return "new";
  if (kind === "downtime_classify") return "answer";
  if (kind === "downtime_correct") return "correct";
  return null;
}

export function stopTitle(action: Action) {
  if (action === "new") return t("mobile.stopReview.newTitle");
  return action === "answer"
    ? t("mobile.stopReview.answerTitle")
    : t("mobile.stopReview.correctTitle");
}

function object(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : {};
}

function label(value: unknown, reason = false) {
  const { text, key } = object(value);
  return reason && key === "unknown"
    ? unknownReasonLabel()
    : typeof text === "string"
      ? text
      : null;
}

function permission(action: Action) {
  if (action === "new") return t("mobile.stopReview.recordPermission");
  return action === "answer"
    ? t("mobile.stopReview.answerPermission")
    : t("mobile.stopReview.correctPermission");
}

function guidance(
  action: Action,
  { detail, change: { fields } }: RefusedChange,
  canFix: boolean,
) {
  if (
    detail === "downtime_restart_before_stop" ||
    detail === "downtime_times_invalid"
  )
    return t("mobile.stops.refused.before_stop");
  if (action !== "answer" && !canFix) return permission(action);
  if (detail === "downtime_reason_invalid") {
    const name = label(fields.stop_reason, true);
    if (!name) return t("mobile.stops.refused.reason_invalid");
    if (action === "new") return t("mobile.stopReview.newReason", { name });
    if (action === "correct")
      return t("mobile.stopReview.correctReason", { name });
    return canFix
      ? t("mobile.stopReview.fixReason", { name })
      : t("mobile.stopReview.answerReason", { name });
  }
  if (detail === "downtime_component_invalid") {
    const name = label(fields.component);
    if (!name) return t("mobile.stops.refused.component_invalid");
    if (action === "new") return t("mobile.stopReview.newComponent", { name });
    if (action === "correct")
      return t("mobile.stopReview.correctComponent", { name });
    return canFix
      ? t("mobile.stopReview.fixComponent", { name })
      : t("mobile.stopReview.answerComponent", { name });
  }
  if (detail === "downtime_already_stopped")
    return action === "correct"
      ? t("mobile.stopReview.concurrent")
      : t("mobile.stops.refused.already_stopped");
  if (action === "answer")
    return canFix
      ? t("mobile.stopReview.conflict")
      : t("mobile.stops.refused.already_answered");
  if (action === "correct")
    return Array.isArray(fields.evidence)
      ? t("mobile.stopReview.evidence")
      : t("mobile.stops.refused.changed");
  return t("mobile.stops.refused.before_stop");
}

export interface StopLine {
  label: string;
  value: string;
  muted?: boolean;
}
const classifications = {
  planned: () => t("mobile.stops.planned"),
  stop_reason: stopReasonLabel,
  failed: failedQuestion,
  component: failedComponentLabel,
};
function time(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/** Render only supplied fields. Picks carry their original words, even after a rename. */
function facts(fields: Fields, zone: string, correction: boolean) {
  const result = new Map<string, StopLine>();
  const { stopped_at, restarted_at } = fields;
  if (time(stopped_at))
    result.set("stopped_at", {
      label: t("mobile.assets.DowntimePanel.DowntimeForm.2"),
      value: stopStart(
        { stopped_at, start_uncertain: fields.start_uncertain === true },
        zone,
      ),
    });
  if (time(restarted_at) || restarted_at === null)
    result.set("restarted_at", {
      label: t("mobile.assets.DowntimePanel.DowntimeForm.3"),
      value:
        restarted_at === null
          ? t("mobile.stopReview.notYet")
          : siteDayTime(restarted_at, zone),
    });
  for (const [key, title] of Object.entries(classifications)) {
    const raw = fields[key];
    if (raw === undefined) continue;
    if (raw === null) {
      const cleared =
        correction || object(object(fields.answered)[key]).corrected === true;
      result.set(key, {
        label: title(),
        value: cleared
          ? t("mobile.stopReview.cleared")
          : t("mobile.stopReview.blank"),
        muted: !cleared,
      });
      continue;
    }
    const plan = plannedChoices.find((p) => p === raw);
    const failure = failedChoices.find((f) => f === raw);
    const value =
      key === "planned"
        ? plan && plannedLabel(plan)
        : key === "failed"
          ? failure && failedLabel(failure)
          : label(raw, key === "stop_reason");
    if (value) result.set(key, { label: title(), value });
  }
  return result;
}

export function stopPanels(
  action: Action,
  fields: Fields,
  zone: string,
  order: string | null,
  current?: Fields,
) {
  const given = facts(fields, zone, action === "correct");
  if (action === "new" && fields.restarted_at === null)
    given.delete("restarted_at");
  const entered = [...given.values()];
  if (order) entered.push({ label: t("mobile.stops.workOrder"), value: order });
  if (Array.isArray(fields.evidence))
    entered.push({
      label: t("mobile.stopReview.other"),
      value: fields.evidence.length
        ? String(fields.evidence.length)
        : t("mobile.stopReview.none"),
    });
  if (action === "correct" && typeof fields.reason === "string")
    entered.push({
      label: t("mobile.stopReview.reason"),
      value: fields.reason,
    });
  const omitted =
    action === "correct"
      ? Object.entries(classifications).flatMap(([key, title]) =>
          fields[key] === undefined ? [title()] : [],
        )
      : [];
  const different: StopLine[] = [];
  if (current && action !== "new") {
    for (const [key, row] of facts(current, zone, false)) {
      const original = given.get(key);
      if (!original || original.value === row.value) continue;
      // A rename is still the same selected answer.
      if (key === "component" || key === "stop_reason") {
        const id = (pick: Fields) => pick.asset_id ?? pick.key;
        const was = id(object(fields[key]));
        if (was && was === id(object(current[key]))) continue;
      }
      different.push(row);
    }
  }
  return {
    entered,
    different,
    left: omitted.length
      ? t("mobile.stopReview.left", { fields: omitted.join(" · ") })
      : undefined,
  };
}

type Reader = Parameters<typeof stopRights>[0] & {
  assets: readonly {
    id: string;
    code: string | null;
    name: string;
    state: string;
  }[];
  guest?: boolean;
};

export function stopReview(
  store: DeviceStore,
  reader: Reader,
  refusal: RefusedChange,
  zone: string,
) {
  const action = stopAction(refusal);
  if (!action) return null;
  const { change, reason, detail } = refusal;
  const { site_id: site, record_id: id, fields } = change;
  const siteLost = reason === "not_a_member";
  const readable =
    !siteLost &&
    !reader.guest &&
    reader.may("readSiteRecords") &&
    !store.redownloading(site);
  function held(table: string, key: unknown) {
    if (
      !readable ||
      typeof key !== "string" ||
      store.isRefusedRecord(site, table, key)
    )
      return;
    const record = store.confirmedRecord(table, key);
    return record?.site_id === site ? record.data : undefined;
  }
  const unavailable =
    reason === "unknown_record" ||
    reason === "wrong_site" ||
    detail === "wrong_site" ||
    detail === "not_found";
  const denied =
    reason === "not_allowed" ||
    detail === "downtime_not_assigned" ||
    detail === "role_refused";
  const subject =
    action === "answer" ? store.stopSubject(id, change.change_id).id : id;
  const current =
    action === "new" || unavailable
      ? undefined
      : held("asset_downtime", subject);
  const assetId = action === "new" ? fields.asset_id : current?.asset_id;
  const confirmedAsset = unavailable ? undefined : held("asset", assetId);
  const asset = confirmedAsset && reader.assets.find((a) => a.id === assetId);
  const record: RecordRef | null = asset
    ? { table: "asset", id: asset.id, code: asset.code, name: asset.name }
    : null;
  const rights = asset && stopRights(reader, asset);
  const retired =
    detail === "downtime_asset_retired" ||
    asset?.state === "retired" ||
    confirmedAsset?.state === "retired";
  const canOpen =
    !!rights &&
    !retired &&
    !unavailable &&
    !denied &&
    (action === "new"
      ? rights.granted || rights.mine.length > 0
      : reader.may("correctAssetDowntime"));
  const why = siteLost
    ? t("mobile.stopReview.site")
    : retired
      ? t("mobile.stops.refused.asset_retired")
      : denied
        ? permission(action)
        : unavailable || !asset
          ? t("mobile.stopReview.gone")
          : guidance(action, refusal, canOpen);
  const work =
    !denied &&
    !unavailable &&
    asset &&
    reader.orders.some(
      (o) => o.id === fields.work_order_id && o.asset_id === asset.id,
    )
      ? held("work_order", fields.work_order_id)
      : undefined;
  const order =
    work &&
    work.undone_at == null &&
    work.asset_id === assetId &&
    typeof work.title === "string"
      ? [typeof work.code === "string" ? work.code : null, work.title]
          .filter(Boolean)
          .join(" · ")
      : null;
  const start =
    action === "new"
      ? undefined
      : (store.stopStartAtEntry(change.change_id) ??
        fields.stopped_at ??
        current?.stopped_at);
  const subtitle =
    action === "new"
      ? canOpen
        ? t("mobile.stopReview.open")
        : null
      : time(start)
        ? t("mobile.stopReview.stopped", { time: siteDayTime(start, zone) })
        : null;
  return {
    title: stopTitle(action),
    record,
    why,
    canOpen,
    subtitle,
    ...stopPanels(
      action,
      fields,
      zone,
      order,
      asset && !denied ? current : undefined,
    ),
  };
}

export type StopReview = NonNullable<ReturnType<typeof stopReview>>;
