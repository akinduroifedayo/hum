import {
  type CheckpointResult,
  type Role,
  type RouteProgress,
  roleName,
  roles,
  routeDoneOf,
  type StepState,
  siteDayTime,
} from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import { rowPill } from "../locations/copy.ts";
import { readingText } from "../meters/copy.ts";
import { routeCopy } from "../pms/route-copy.ts";
import type { IconName } from "../shell/icons";
import type { Tone } from "./checklist.ts";
import { routeRunCopy as words } from "./route-copy.ts";
import type { LateCheckpoint } from "./route-rows.ts";
import {
  nextCheckpoint,
  type RouteCheckpoint,
  type RouteRun,
} from "./route-run.ts";

// What a route's run says on its work order (#522, DESIGN.md "Running a
// route"): words, icons and tones from the run, with no drawing in it.

/** The asset of a checkpoint as this phone names it. */
export interface CheckpointAsset {
  name: string;
  code: string | null;
  /** `Packaging › Line 3 · Compressor bay`, or null when it isn't known here. */
  place: string | null;
}

export const assetText = (asset: CheckpointAsset) =>
  [asset.name, asset.code].filter(Boolean).join(" ");

export const stepsIn = (checkpoint: RouteCheckpoint): StepState[] =>
  checkpoint.steps.sections.flatMap((section) => section.steps);

export type SegmentLook = "done" | "current" | "to_do" | "skipped" | "left_out";

/** One segment per checkpoint in walk order; the open one is drawn current while it is to do. */
export function segmentsOf(
  run: RouteRun,
  current: string | null,
): { id: string; look: SegmentLook }[] {
  return run.checkpoints.map(({ id, shown }) => ({
    id,
    look:
      shown === "to_do"
        ? id === current
          ? "current"
          : "to_do"
        : shown === "dropped"
          ? "left_out"
          : shown,
  }));
}

const joined = (parts: readonly (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" · ");

/** `2 of 7 done · 1 left out`, or once none is to do `All checkpoints handled · 6 done · …`. */
export function progressText(progress: RouteProgress): string {
  const { done, of } = routeDoneOf(progress);
  const rest = [
    progress.skipped > 0 && words.skippedCount(progress.skipped),
    progress.left_out > 0 && words.leftOutCount(progress.left_out),
  ];
  return progress.to_do === 0
    ? joined([words.allHandled, words.doneCount(done), ...rest])
    : joined([words.doneOf(done, of), ...rest]);
}

/** `3 steps · no readings`. */
export function workText(checkpoint: RouteCheckpoint): string {
  const steps = checkpoint.steps.total;
  const readings = checkpoint.readings.length;
  if (steps + readings === 0) return routeCopy.noWork;
  return words.work(
    steps ? routeCopy.steps(steps) : words.noSteps,
    readings ? routeCopy.readings(readings) : words.noReadings,
  );
}

export interface CheckpointLine {
  icon: IconName | null;
  tone: Tone;
  text: string;
}

/** How a result that Hum hasn't confirmed reads: the meter reading it holds, else its state. */
function pendingText(checkpoint: RouteCheckpoint): string | null {
  const state = checkpoint.pending;
  if (!state || state === "synced" || state === "needs_review") return null;
  const reading = checkpoint.readings.find(
    (r) => r.value !== null && r.value.sync !== "synced" && r.meter !== null,
  );
  return state === "saved_on_device" && reading?.value && reading.meter
    ? words.readingSaved(
        readingText(reading.value.value, reading.meter.meter.unit),
      )
    : rowPill[state];
}

/** A checkpoint's state in words, under its name in the list. */
export function checkpointLine(checkpoint: RouteCheckpoint): CheckpointLine {
  const { late, counted } = checkpoint;
  switch (checkpoint.shown) {
    case "done": {
      const flags = [
        checkpoint.failed > 0 && words.stepsFailed(checkpoint.failed),
        checkpoint.outside > 0 && words.readingsOutside(checkpoint.outside),
      ];
      const warned = flags.some(Boolean);
      return {
        icon: warned ? "warning" : "status-complete",
        tone: warned ? "amber" : "clear",
        text: joined([words.done, ...flags, pendingText(checkpoint)]),
      };
    }
    case "skipped":
      return {
        icon: "ban",
        tone: "amber",
        text: joined([words.skipped, counted?.reason, pendingText(checkpoint)]),
      };
    case "left_out":
      return { icon: "pause", tone: "secondary", text: routeCopy.leftOut };
    default:
  }
  if (late?.decision === "rejected")
    return { icon: "alert", tone: "redline", text: words.lateRejected };
  if (late?.decision === "waiting")
    return {
      icon: "clock",
      tone: "amber",
      text: joined([words.lateEntry, words.lateWaiting]),
    };
  if (checkpoint.refused)
    return { icon: "alert", tone: "redline", text: words.notSaved };
  return checkpoint.shown === "dropped"
    ? { icon: "ban", tone: "secondary", text: words.dropped }
    : {
        icon: null,
        tone: "secondary",
        text: joined([words.toDo, workText(checkpoint)]),
      };
}

/** Finished checkpoints this phone still has to send, the latest first. */
export function queuedCheckpoints(
  run: RouteRun,
  except: string | null = null,
): RouteCheckpoint[] {
  return run.checkpoints
    .filter((c) => c.id !== except && pendingText(c) !== null)
    .sort((a, b) =>
      (b.counted?.recorded_at ?? "").localeCompare(
        a.counted?.recorded_at ?? "",
      ),
    );
}

const roleText = (role: string | null | undefined) =>
  roles.includes(role as Role) ? roleName(role as Role) : null;

/** `Ravi Patel · Technician · Sat 12 Dec, 10:42`. */
export function skippedByText(
  result: Pick<
    CheckpointResult,
    "recorded_by" | "recorded_by_name" | "recorded_by_role" | "recorded_at"
  >,
  roleOf: (personId: string) => string | null,
  timeZone: string,
): string {
  return joined([
    result.recorded_by_name,
    roleText(result.recorded_by_role) ?? roleText(roleOf(result.recorded_by)),
    siteDayTime(result.recorded_at, timeZone),
  ]);
}

export interface LateCard {
  tone: "amber" | "redline";
  heading: string;
  title: string | null;
  quote: string | null;
  who: string | null;
  body: string;
  times: string;
}

/** A late entry in review, or rejected; an accepted one is the checkpoint's own result. */
export function lateCardOf(
  late: LateCheckpoint | null,
  viewer: {
    id: string;
    timeZone: string;
    roleOf: (personId: string) => string | null;
  },
): LateCard | null {
  if (!late || late.decision === "accepted") return null;
  const at = (instant: string) => siteDayTime(instant, viewer.timeZone);
  const times = joined([
    words.recordedAt(at(late.recorded_at)),
    late.sent_at && words.sentAt(at(late.sent_at)),
  ]);
  const mine = late.recorded_by === viewer.id;
  if (late.decision === "waiting")
    return {
      tone: "amber",
      heading: words.lateEntry,
      title: words.lateWaiting,
      quote: null,
      who: null,
      body:
        mine || !late.recorded_by_name
          ? words.lateBody
          : words.lateBodyOther(late.recorded_by_name),
      times,
    };
  return {
    tone: "redline",
    heading: words.lateRejected,
    title: null,
    quote: late.reject_reason ? words.rejectReason(late.reject_reason) : null,
    who:
      joined([
        late.decided_by,
        late.decided_by_id && roleText(viewer.roleOf(late.decided_by_id)),
        late.decided_at && at(late.decided_at),
      ]) || null,
    body: mine ? words.lateKept : words.lateKeptOther,
    times,
  };
}

export type RunAction = "complete" | "continue" | "completeOrder";

/** The filled action on a route's screens: finish this checkpoint, go on, or close out. */
export function runActionOf(input: {
  run: RouteRun;
  /** The open checkpoint, or null on `All checkpoints`. */
  checkpoint: RouteCheckpoint | null;
  canRecord: boolean;
  /** This person may complete the work order now. */
  canComplete: boolean;
}): RunAction | null {
  if (!input.canRecord) return null;
  if (input.checkpoint?.shown === "to_do") return "complete";
  if (nextCheckpoint(input.run)) return "continue";
  return input.canComplete ? "completeOrder" : null;
}

export const isPending = (state: SyncState | null | undefined) =>
  state !== null &&
  state !== undefined &&
  state !== "synced" &&
  state !== "needs_review";
