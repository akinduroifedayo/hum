import {
  type AssetState,
  addDays,
  assetStateLabels,
  dayLabel,
  dayWithYear,
  type IntervalDecisionRefusal,
  intervalDecisionRefusal,
  PM_DEFAULT_SHARE,
  type PmAnyOpenOrder,
  type PmCapabilities,
  type PmCarriesRefusal,
  type PmCycleOutcome,
  type PmDraft,
  type PmDraftCheck,
  type PmDueView,
  type PmField,
  type PmList,
  type PmListAsset,
  type PmMeterField,
  type PmMeterInfo,
  type PmNext,
  type PmOutcome,
  type PmPreview,
  type PmRow,
  type PmRowOpenOrder,
  type PmRowSkipTarget,
  type PmScheduleRow,
  type PmShownState,
  type PmSkipTarget,
  type PmStateFilter,
  type PmTolerance,
  type PmView,
  pmDraftOf,
  pmDueView,
  pmFlagText,
  pmHasTime,
  pmHistory,
  pmList,
  pmPausedText,
  pmPercent,
  pmPlannerFlag,
  pmRowFlagText,
  pmRowOpenOrderOf,
  pmRowSkipTarget,
  pmShareOf,
  pmShownState,
  pmSkipTitle,
  pmSwitchedOff,
  pmSwitchedOffText,
  pmView,
  sitePhotoTime,
  urgencyLabels,
  type WorkOrder,
} from "@hum/session";
import type { IconName } from "../shell/icons";
import type { Tone } from "../shell/sync.ts";
import { pmCopy } from "./copy.ts";
import { withMeterFacts } from "./meter-facts.ts";
import type { PmNode, PmSkipState } from "./store.ts";

export interface PmAsset extends PmListAsset {
  state: AssetState;
}

export interface PmFacts {
  nodes: readonly PmNode[];
  outcomes: readonly PmOutcome[];
  orders: readonly WorkOrder[];
  assets: readonly PmAsset[];
  /** The site's default share; null when the phone doesn't hold it yet. */
  siteShare: number | null;
  /** The meters behind meter and combined PMs (`pmMetersOf`). */
  meters?: ReadonlyMap<string, PmMeterInfo>;
  /** The site's calendar day. */
  today?: string;
}

export interface PmEntry {
  awaitingStatus?: boolean;
  node: PmNode;
  view: PmView<PmRow>;
  asset: PmAsset;
  /** Newest cycle first, as last synced. */
  history: PmOutcome[];
  open: PmRowOpenOrder | null;
  due: PmDueView;
}

function assetFor(pm: PmRow, assets: ReadonlyMap<string, PmAsset>): PmAsset {
  return (
    assets.get(pm.asset_id) ?? {
      id: pm.asset_id,
      name: pm.asset_name ?? pmCopy.unknownAsset,
      code: pm.asset_code ?? null,
      location: pm.location_name ?? null,
      state: pm.asset_state ?? "in_service",
    }
  );
}

/**
 * Every PM at the site as last synced. A pending skip never changes these:
 * the dates and outcome stay Hum's until the pull confirms the skip.
 */
export function pmEntries(facts: PmFacts): PmEntry[] {
  const assets = new Map(facts.assets.map((a) => [a.id, a]));
  const byPm = new Map<string, PmOutcome[]>();
  for (const outcome of facts.outcomes) {
    if (!outcome.pm_id) continue;
    const list = byPm.get(outcome.pm_id) ?? [];
    list.push(outcome);
    byPm.set(outcome.pm_id, list);
  }
  const share = facts.siteShare ?? PM_DEFAULT_SHARE;
  const now = new Date().toISOString();
  const today = facts.today ?? now.slice(0, 10);
  return facts.nodes.map((node) => {
    const asset = assetFor(node.pm, assets);
    const history = pmHistory(byPm.get(node.pm.id) ?? []);
    const open = pmRowOpenOrderOf(node.pm, facts.orders);
    // Keep the actual revision for edits. Even an older Off is stale:
    // a second replacement may have followed a manual switch-on.
    const status = node.status;
    const awaitingStatus =
      !!node.statusPending || (!!status && status.version > node.pm.version);
    const row =
      awaitingStatus && status
        ? {
            ...node.pm,
            state: pmShownState(status.switched_off, asset.state),
            switched_off: status.switched_off,
            switched_off_by_import: false,
            switched_off_reason: null,
            switched_off_by_name: null,
            switched_off_at: null,
          }
        : node.pm;
    const pm = row.meter_id
      ? withMeterFacts(row, {
          state: pmShownState(row.switched_off, asset.state),
          siteShare: share,
          meters: facts.meters ?? new Map(),
          open,
          today,
        })
      : row;
    return {
      awaitingStatus,
      node,
      asset,
      history,
      open,
      due: pmDueView(pm, now, today),
      view: pmView(pm, {
        assetState: asset.state,
        siteShare: share,
        open,
        last: history[0] ?? null,
      }),
    };
  });
}

type PmListScreen =
  | { kind: "loading" }
  | { kind: "failed" }
  /** Offline with nothing saved: no `Try again`; it loads on reconnect. */
  | { kind: "uncached" }
  | { kind: "empty"; mayCreate: boolean }
  | { kind: "no_matches"; query: string; state: PmStateFilter }
  | { kind: "list"; list: PmList<PmRow> };

interface PmListInput {
  /** The phone holds the site's synced records. */
  held: boolean;
  online: boolean;
  /** The last sync failed while online. */
  failed: boolean;
  entries: readonly PmEntry[];
  filter: { query: string; state: PmStateFilter; dueFirst?: boolean };
  may: PmCapabilities;
}

export function pmListScreen(input: PmListInput): {
  screen: PmListScreen;
  notice: "offline" | "failed" | null;
} {
  if (!input.held)
    return {
      screen: !input.online
        ? { kind: "uncached" }
        : input.failed
          ? { kind: "failed" }
          : { kind: "loading" },
      notice: null,
    };
  const notice = !input.online ? "offline" : input.failed ? "failed" : null;
  if (input.entries.length === 0)
    return {
      screen: { kind: "empty", mayCreate: input.may.build && input.online },
      notice,
    };
  const byPm = new Map(input.entries.map((e) => [e.view.pm.id, e.asset]));
  const list = pmList(
    input.entries.map((e) => e.view),
    (pm) => byPm.get(pm.id) ?? assetFor(pm, new Map()),
    input.filter,
  );
  if (list.shown === 0)
    return {
      screen: { kind: "no_matches", ...input.filter },
      notice,
    };
  return { screen: { kind: "list", list }, notice };
}

export function nextText(next: PmNext): string {
  switch (next.kind) {
    case "date":
      return pmCopy.due(dayLabel(next.due_on));
    case "after_completion":
      return pmCopy.afterCompletion;
    case "switched_off":
      return next.imported
        ? pmCopy.switchedOffImported
        : pmCopy.states.switched_off;
    case "ended":
      return pmCopy.endedRetired;
    case "not_scheduled":
      return pmCopy.notScheduled;
  }
}

/**
 * A list row's words on the next cycle, or null for a PM whose state or pause
 * line already says it is off.
 */
export function rowNextText(
  view: Pick<PmView<PmRow>, "state" | "next" | "pausedBy">,
): string | null {
  const { next } = view;
  const said = view.state === "switched_off" || view.pausedBy !== null;
  if (next.kind === "switched_off" && !next.imported && said) return null;
  return nextText(next);
}

/** Its last cycle went by because it is off, which its row already says. */
export const missedWhileOff = (
  next: PmNext,
  last: { outcome: PmOutcome["outcome"] } | null | undefined,
): boolean => next.kind === "switched_off" && last?.outcome === "switched_off";

export interface PmPill {
  label: string;
  tone: Tone;
  icon: IconName;
}

const stateIcons: Record<PmShownState, Pick<PmPill, "tone" | "icon">> = {
  on: { tone: "clear", icon: "check" },
  paused: { tone: "slate", icon: "pause" },
  switched_off: { tone: "slate", icon: "lock" },
  ended: { tone: "slate", icon: "archive" },
};

const outcomeIcons: Record<PmCycleOutcome, Pick<PmPill, "tone" | "icon">> = {
  on_time: { tone: "clear", icon: "check" },
  early: { tone: "focus", icon: "timer" },
  late: { tone: "amber", icon: "timer" },
  overdue: { tone: "redline", icon: "alert" },
  skipped: { tone: "slate", icon: "ban" },
  paused: { tone: "slate", icon: "pause" },
  switched_off: { tone: "slate", icon: "lock" },
};

/** Web's state badge, in its words and icons (apps/web/src/pms-model.ts). */
export function statePill(view: Pick<PmView<PmRow>, "state">): PmPill {
  return { label: pmCopy.states[view.state], ...stateIcons[view.state] };
}

/** Web's outcome badge: the word and its icon, never the tone alone. */
export function outcomePill(outcome: PmCycleOutcome): PmPill {
  return { label: pmCopy.outcomes[outcome], ...outcomeIcons[outcome] };
}

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** Without an interval yet, the days each side mean nothing: percent only. */
export function toleranceText(
  tolerance: PmTolerance,
  hasInterval = true,
): string {
  if (!hasInterval)
    return pmCopy.tolerancePercentOnly(pmPercent(tolerance.share));
  return pmCopy.toleranceValue(
    pmPercent(tolerance.share),
    pmCopy.days(oneDecimal(tolerance.days)),
  );
}

export function toleranceSource(tolerance: PmTolerance): string {
  return tolerance.source === "site" ? pmCopy.sourceSite : pmCopy.sourcePm;
}

/**
 * The site default typed in `Site settings`, read as the PM form reads its
 * own percent. A share stored with more decimals than the field shows is
 * unchanged while the field still shows it.
 */
export function siteToleranceEdit(
  typed: string,
  saved: number,
): { share: number | null; changed: boolean } {
  const share = pmShareOf(typed);
  return {
    share,
    changed: share === null || pmPercent(share) !== pmPercent(saved),
  };
}

/**
 * The site form's one Save (#518): nothing is sent until the site's details
 * and the tolerance are both valid, and an unchanged tolerance isn't sent.
 */
export function siteSaveSteps(
  siteValid: boolean,
  tolerance: { share: number | null; changed: boolean } | null,
): { kind: "invalid" } | { kind: "send"; share: number | null } {
  const changed = tolerance?.changed ?? false;
  if (!siteValid || (changed && tolerance?.share === null))
    return { kind: "invalid" };
  return { kind: "send", share: changed ? (tolerance?.share ?? null) : null };
}

const shortDay = (withMonth: boolean) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    ...(withMonth && { month: "short" }),
    timeZone: "UTC",
  });

const at = (day: string) => new Date(`${day}T00:00:00Z`);

/** Two site days as one range, as web writes it: `11–17 Dec`, `28 Nov–4 Dec`. */
export function rangeText(from: string, through: string): string {
  const sameMonth = from.slice(0, 7) === through.slice(0, 7);
  return `${shortDay(!sameMonth).format(at(from))}–${shortDay(true).format(at(through))}`;
}

/** The scheduler's week band: one asset's PMs due in the week from `start`. */
export function weekBandText(start: string): string {
  return pmCopy.weekBand(rangeText(start, addDays(start, 6)));
}

export function openOrderText(open: PmAnyOpenOrder): string | null {
  if (open.due_on === null) return null;
  return open.on_time_from && open.on_time_through
    ? pmCopy.openDue(
        dayLabel(open.due_on),
        rangeText(open.on_time_from, open.on_time_through),
      )
    : pmCopy.due(dayLabel(open.due_on));
}

export function happenedText(outcome: PmOutcome): string {
  const code = outcome.work_order_code;
  switch (outcome.outcome) {
    case "on_time":
    case "early":
    case "late": {
      const text = pmCopy.happenedCompleted(dayLabel(outcome.ended_on));
      return code ? pmCopy.withOrder(text, code) : text;
    }
    case "skipped":
    case "paused": {
      const text =
        outcome.reason ??
        (outcome.outcome === "skipped"
          ? pmCopy.happenedSkipped
          : pmCopy.happenedPaused);
      return code ? pmCopy.happenedCancelled(text, code) : text;
    }
    case "overdue":
      return pmCopy.happenedOverdue;
    case "switched_off":
      return pmCopy.happenedSwitchedOff;
  }
}

/** The latest recorded due point, from which an edited schedule restarts. */
export function lastRecordedDue(history: readonly PmOutcome[]): string | null {
  let last: string | null = null;
  for (const { due_on } of history)
    if (due_on && (!last || due_on > last)) last = due_on;
  return last;
}

export interface PmStateNote {
  key: "ended" | "paused" | "switched_off" | "flag" | "after_completion";
  tone: "neutral" | "amber";
  icon: IconName;
  title?: string;
  body: string;
  order?: { id: string; code: string | null };
}

export function stateNotes(
  entry: { view: PmView<PmScheduleRow>; asset: { name: string } },
  timeZone: string,
): PmStateNote[] {
  const { view, asset } = entry;
  if (view.state === "ended")
    return [
      {
        key: "ended",
        tone: "neutral",
        icon: "archive",
        body: pmCopy.endedNote(asset.name),
      },
    ];
  const notes: PmStateNote[] = [];
  if (view.pausedBy)
    notes.push({
      key: "paused",
      tone: "amber",
      icon: "pause",
      ...pmPausedText(view.pausedBy),
    });
  const off = pmSwitchedOff(view.pm);
  if (off)
    notes.push({
      key: "switched_off",
      tone: "neutral",
      icon: "lock",
      ...pmSwitchedOffText(
        off,
        off.kind === "person" && off.at
          ? sitePhotoTime(off.at, timeZone)
          : null,
      ),
    });
  if (view.open && pmPlannerFlag(view))
    notes.push({
      key: "flag",
      tone: "amber",
      icon: "flag",
      ...pmFlagText(view.open.code),
      order: { id: view.open.id, code: view.open.code },
    });
  if (
    notes.length === 0 &&
    view.next.kind === "after_completion" &&
    pmHasTime(view.pm)
  )
    notes.push({
      key: "after_completion",
      tone: "neutral",
      icon: "clock",
      body: pmCopy.afterCompletionNote,
    });
  return notes;
}

export function pausedLine(
  view: Pick<PmView<PmRow>, "pm" | "open" | "pausedBy">,
): string | null {
  if (!view.pausedBy) return null;
  return [
    assetStateLabels[view.pausedBy],
    pmSwitchedOff(view.pm) ? pmCopy.states.switched_off : null,
    view.open && pmPlannerFlag(view) ? pmRowFlagText(view.open.code) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function workTypeText(subType: string | null): string {
  return subType ? pmCopy.preventiveSub(subType) : pmCopy.preventive;
}

export function urgencyText(pm: Pick<PmRow, "urgency">): string {
  return urgencyLabels[pm.urgency];
}

/**
 * `Skip cycle` when the role may skip, the cycle allows it, and no skip of
 * this person's is still on its way or waiting on review.
 */
export function skipOffer(
  entry: PmEntry,
  may: Pick<PmCapabilities, "skip">,
): PmRowSkipTarget | null {
  if (entry.awaitingStatus || !may.skip || entry.node.skip) return null;
  return pmRowSkipTarget(entry.view, entry.open);
}

/** Setup needs a connection; a Retired asset's PM keeps read-only history. */
export function mayEdit(
  entry: PmEntry,
  may: Pick<PmCapabilities, "build">,
  online: boolean,
): boolean {
  return may.build && online && entry.view.state !== "ended";
}

interface SkipWords {
  question: string;
  order: string;
}

export function skipWords(
  target: PmSkipTarget | PmRowSkipTarget,
  reading?: (value: number) => string,
): SkipWords {
  const due = "due_reading" in target ? target.due_reading : null;
  return {
    question:
      due !== null && reading
        ? (pmSkipTitle(target, {
            day: dayWithYear,
            days: pmCopy.days,
            reading,
          }) ?? pmCopy.skipQuestionNoDay)
        : target.due_on
          ? pmCopy.skipQuestion(dayWithYear(target.due_on))
          : pmCopy.skipQuestionNoDay,
    order: target.order
      ? target.order.code
        ? pmCopy.skipCancels(target.order.code)
        : pmCopy.skipCancelsOpen
      : pmCopy.skipNoOrder,
  };
}

/** `Undo` holds only until the skip starts uploading. */
export function skipUndoable(node: PmSkipState): boolean {
  return (
    node.skip !== null &&
    node.refusal === null &&
    (node.sync === "saved_on_device" || node.sync === "queued")
  );
}

/**
 * The PMs whose skip left the outbox since the last look without a refusal:
 * Hum took them, so the page says `Synced` until the pull shows the outcome.
 * `before` maps a PM to the skip it had; an undone skip is in `withdrawn`.
 */
export function settledSkips(
  before: ReadonlyMap<string, string>,
  nodes: readonly (PmSkipState & { pm: { id: string } })[],
  withdrawn: ReadonlySet<string>,
): { now: Map<string, string>; synced: string[] } {
  const now = new Map<string, string>();
  const present = new Set<string>();
  for (const node of nodes) {
    present.add(node.pm.id);
    if (node.skip) now.set(node.pm.id, node.skip.change_id);
  }
  const synced = [...before].flatMap(([pmId, changeId]) =>
    present.has(pmId) && now.get(pmId) !== changeId && !withdrawn.has(changeId)
      ? [pmId]
      : [],
  );
  return { now, synced };
}

export function refusalText(refusal: PmNode["refusal"]): string {
  if (!refusal) return pmCopy.refused.other;
  if (refusal.reason === "not_allowed") return pmCopy.refused.not_allowed;
  if (refusal.reason === "unknown_record") return pmCopy.refused.unknown_record;
  if (refusal.detail === "pm_cycle_changed")
    return pmCopy.refused.pm_cycle_changed;
  if (refusal.detail === "pm_asset_retired")
    return pmCopy.refused.pm_asset_retired;
  return pmCopy.refused.other;
}

/** A refusal from `POST`/`PATCH /pms` or the site tolerance. */
export interface PmApiError {
  error: string;
  field?: string;
  problem?: string;
  /** The step or part a checklist or parts refusal is about. */
  index?: number;
}

export function parsePmApiError(body: unknown): PmApiError | null {
  if (typeof body !== "object" || body === null) return null;
  const { error, field, problem, index } = body as Record<string, unknown>;
  if (typeof error !== "string") return null;
  return {
    error,
    ...(typeof field === "string" && { field }),
    ...(typeof problem === "string" && { problem }),
    ...(typeof index === "number" && { index }),
  };
}

export interface PmIntervalError extends PmApiError {
  refusal: IntervalDecisionRefusal | null;
}

export function parsePmIntervalError(body: unknown): PmIntervalError | null {
  const refused = parsePmApiError(body);
  if (!refused) return null;
  const { error } = refused;
  const status =
    error === "not_found"
      ? 404
      : error === "role_refused" || error === "not_yet_for_agents"
        ? 403
        : 409;
  return { ...refused, refusal: intervalDecisionRefusal(body, status) };
}

export type PmSaveFailure =
  | { kind: "field"; field: PmField | PmMeterField | null }
  /** A checklist step or planned part Hum refused, shown at that row. */
  | { kind: "contents"; refusal: PmCarriesRefusal }
  /** Someone saved first: show Hum's current PM beside the kept draft. */
  | { kind: "changed" }
  | { kind: "not_allowed" }
  | { kind: "gone" }
  | { kind: "retired" }
  | { kind: "unreachable" }
  | { kind: "signed_out" }
  | { kind: "failed" };

const FORM_FIELDS: readonly (PmField | PmMeterField)[] = [
  "asset_id",
  "title",
  "interval_days",
  "start_on",
  "lead_days",
  "estimated_hours",
  "tolerance_share",
  "meter_id",
  "meter_interval",
  "start_reading",
  "meter_lead_percent",
];

export function pmSaveFailure(
  answer: { kind: "refused"; error: PmApiError } | { kind: "unreachable" },
): PmSaveFailure {
  if (answer.kind === "unreachable") return { kind: "unreachable" };
  const { error, field, problem, index } = answer.error;
  switch (error) {
    case "bad_request":
      if ((field === "checklist" || field === "parts") && problem)
        return {
          kind: "contents",
          refusal: { field, problem, ...(index !== undefined && { index }) },
        };
      return {
        kind: "field",
        field: (FORM_FIELDS as readonly string[]).includes(field ?? "")
          ? (field as PmField | PmMeterField)
          : null,
      };
    case "pm_changed":
      return { kind: "changed" };
    case "role_refused":
      return { kind: "not_allowed" };
    case "not_found":
      return { kind: "gone" };
    case "pm_asset_retired":
      return { kind: "retired" };
    case "signed_out":
    case "session_ended":
      return { kind: "signed_out" };
    default:
      return { kind: "failed" };
  }
}

export function saveFailureText(failure: PmSaveFailure): string {
  switch (failure.kind) {
    case "field":
      return pmCopy.fieldRefused;
    case "contents":
      return failure.refusal.field === "checklist"
        ? pmCopy.checklistRefused
        : pmCopy.partsRefused;
    case "changed":
      return pmCopy.changedBody;
    case "not_allowed":
      return pmCopy.notAllowed;
    case "gone":
      return pmCopy.gone;
    case "retired":
      return pmCopy.retired;
    case "unreachable":
      return pmCopy.unreachable;
    case "signed_out":
      return pmCopy.signedOut;
    case "failed":
      return pmCopy.saveFailed;
  }
}

export function saveState(
  check: PmDraftCheck,
  online: boolean,
  busy: boolean,
): { enabled: boolean; offline: boolean } {
  return { enabled: online && !busy && check.ok, offline: !online };
}

interface PreviewRow {
  label: string;
  value: string;
}

/** The preview's lines, every date from the engine in the site's calendar. */
export function previewRows(preview: PmPreview): PreviewRow[] {
  if (preview.kind !== "ready") return [];
  const { first, following, current, tolerance } = preview;
  return [
    { label: pmCopy.previewFirstDue, value: dayWithYear(first.due_on) },
    {
      label: pmCopy.previewOrderOn,
      value: first.order_on
        ? dayWithYear(first.order_on)
        : pmCopy.previewOrderNow,
    },
    {
      label: pmCopy.previewWindow,
      value: pmCopy.windowValue(
        dayLabel(first.on_time_from),
        dayLabel(first.on_time_through),
      ),
    },
    { label: pmCopy.tolerance, value: toleranceText(tolerance) },
    {
      label: pmCopy.previewFollowing,
      value:
        following.kind === "date"
          ? dayWithYear(following.due_on)
          : pmCopy.afterCompletion,
    },
    ...(current
      ? [
          {
            label: pmCopy.previewCurrent,
            value:
              current.kind === "date"
                ? dayWithYear(current.due_on)
                : current.kind === "after_open_order"
                  ? pmCopy.previewAfterOpenOrder(dayWithYear(current.due_on))
                  : pmCopy.afterCompletion,
          },
        ]
      : []),
  ];
}

/** Whether a draft differs from where it started, so Back asks first. */
export function draftChanged(draft: PmDraft, start: PmDraft): boolean {
  return (Object.keys(draft) as (keyof PmDraft)[]).some((key) =>
    key === "checklist" || key === "parts"
      ? JSON.stringify(draft[key]) !== JSON.stringify(start[key])
      : draft[key] !== start[key],
  );
}

/**
 * The version a draft is saved over. An approval or a cycle makes a newer one
 * with the same fields, so the draft goes over that; where someone changed the
 * fields too, it stays the one the draft was made from, and Hum refuses it.
 */
export function saveBaseOf(
  made: PmRow | undefined,
  now: PmRow | undefined,
): PmRow | undefined {
  if (!made || !now || now.version <= made.version) return made;
  return draftChanged(pmDraftOf(now), pmDraftOf(made)) ? made : now;
}

export interface PmProvenance {
  pmId: string;
  name: string;
  number: number | null;
  version: string | null;
  due: string;
  window: string | null;
}

export const windowText = (from: string, through: string) =>
  pmCopy.windowValue(dayLabel(from), dayLabel(through));

export const provenanceName = (code?: string | null, title?: string | null) =>
  code && title
    ? pmCopy.pmLine(code, title)
    : (code ?? title ?? pmCopy.provenance);

/** A PM work order's PM line, from the version and window it was made with. */
export function pmProvenance(order: WorkOrder): PmProvenance | null {
  const pm = order.pm;
  if (!pm) return null;
  return {
    pmId: pm.id,
    name: provenanceName(pm.code, pm.title),
    number: pm.version,
    version: pmCopy.version(pm.version),
    due: dayWithYear(pm.due_on),
    window: windowText(pm.on_time_from, pm.on_time_through),
  };
}
