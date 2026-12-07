export type SyncState =
  | { kind: "saved-on-device" }
  | { kind: "queued"; count: number }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "synced"; ago: "just-now" | { seconds: number } }
  | { kind: "needs-review"; count: number };

/** `slate` is a decision, not a sync: a file marked Missing (WO rule 20). */
export type Tone = "amber" | "focus" | "clear" | "redline" | "slate";

export interface SyncPill {
  label: string;
  /** The label without its suffix, for a bar too narrow for `label` (#263). */
  word: string;
  tone: Tone;
  spokenLabel: string;
}

const changes = (n: number) => (n === 1 ? "1 change" : `${n} changes`);

function agoShort(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
}

function agoSpoken(seconds: number): string {
  const [n, unit] =
    seconds < 60
      ? [seconds, "second"]
      : seconds < 3600
        ? [Math.floor(seconds / 60), "minute"]
        : [Math.floor(seconds / 3600), "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

export function syncPill(state: SyncState): SyncPill {
  const pill = (
    label: string,
    word: string,
    tone: Tone,
    spoken: string,
  ): SyncPill => ({ label, word, tone, spokenLabel: `Sync: ${spoken}` });
  switch (state.kind) {
    case "saved-on-device":
      return pill(
        "Saved on device",
        "Saved on device",
        "amber",
        "Saved on device",
      );
    case "queued":
      return pill(
        `Queued · ${state.count}`,
        "Queued",
        "amber",
        `Queued, ${changes(state.count)}`,
      );
    case "uploading":
      return pill(
        `Uploading · ${state.done} of ${state.total}`,
        "Uploading",
        "focus",
        `Uploading, ${state.done} of ${changes(state.total)} sent`,
      );
    case "synced":
      return state.ago === "just-now"
        ? pill("Synced · Just now", "Synced", "clear", "Synced, just now")
        : pill(
            `Synced · ${agoShort(state.ago.seconds)}`,
            "Synced",
            "clear",
            `Synced, ${agoSpoken(state.ago.seconds)}`,
          );
    case "needs-review": {
      const verb = state.count === 1 ? "needs" : "need";
      const count = state.count.toLocaleString("en-US");
      return pill(
        `${count} ${verb} review`,
        "Needs review",
        "redline",
        `${count} record${state.count === 1 ? "" : "s"} ${verb} review`,
      );
    }
  }
}

export type Connection = "online" | "offline";

export interface ShellStatus {
  sync: SyncState;
  connection: Connection;

  syncError: null | { failureId: number; queued: number };
}

export const sampleStatus: ShellStatus = {
  sync: { kind: "synced", ago: "just-now" },
  connection: "online",
  syncError: null,
};

export function liveStatus(input: {
  pending: number;
  saved?: number;
  uploading: { done: number; total: number } | null;
  connection: Connection;
  syncedAt: number | null;
  failureId: number | null;
  needsReview?: number;
  now: number;
}): ShellStatus {
  const seconds =
    input.syncedAt === null
      ? 0
      : Math.max(0, Math.floor((input.now - input.syncedAt) / 1000));
  const needsReview = input.needsReview ?? 0;
  return {
    sync: input.uploading
      ? { kind: "uploading", ...input.uploading }
      : (input.saved ?? 0) > 0
        ? { kind: "saved-on-device" }
        : input.pending > 0
          ? { kind: "queued", count: input.pending }
          : needsReview > 0
            ? { kind: "needs-review", count: needsReview }
            : input.syncedAt === null
              ? { kind: "saved-on-device" }
              : { kind: "synced", ago: seconds < 5 ? "just-now" : { seconds } },
    connection: input.connection,
    syncError:
      input.failureId === null || input.connection === "offline"
        ? null
        : { failureId: input.failureId, queued: input.pending },
  };
}

export function shownSyncError(
  status: ShellStatus,
  dismissed: number | null,
): ShellStatus["syncError"] {
  return status.syncError?.failureId === dismissed ? null : status.syncError;
}

export interface Preview {
  name: string;
  status: ShellStatus;
}

export const previewStatuses: readonly [Preview, ...Preview[]] = [
  { name: "Synced", status: sampleStatus },
  {
    name: "Saved on device",
    status: { ...sampleStatus, sync: { kind: "saved-on-device" } },
  },
  {
    name: "Queued",
    status: { ...sampleStatus, sync: { kind: "queued", count: 3 } },
  },
  {
    name: "Uploading",
    status: {
      ...sampleStatus,
      sync: { kind: "uploading", done: 2, total: 3 },
    },
  },
  {
    name: "Needs review",
    status: { ...sampleStatus, sync: { kind: "needs-review", count: 1 } },
  },
  {
    name: "Offline",
    status: {
      sync: { kind: "queued", count: 3 },
      connection: "offline",
      syncError: null,
    },
  },
  {
    name: "Sync error",
    status: {
      sync: { kind: "queued", count: 2 },
      connection: "online",
      syncError: { failureId: 0, queued: 2 },
    },
  },
];
