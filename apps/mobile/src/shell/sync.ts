import { t } from "@hum/i18n/mobile";
import { header } from "./copy.ts";

export type SyncState =
  | { kind: "no-connection" }
  | { kind: "saved-on-device" }
  | { kind: "queued"; count: number }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "synced"; ago: "just-now" | { seconds: number } }
  | { kind: "needs-review"; count: number };

/** `slate` marks neutral states such as offline and a file marked Missing. */
export type Tone = "amber" | "focus" | "clear" | "redline" | "slate";

export interface SyncPill {
  label: string;
  /** The label without its suffix, for a bar too narrow for `label` (#263). */
  word: string;
  tone: Tone;
  spokenLabel: string;
}

const countText = (n: number) => n.toLocaleString("en-US");
const changes = (n: number) =>
  n === 1
    ? "1 change"
    : t("mobile.shell.sync.changes", { countText: countText(n) });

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

/**
 * One of each state the sync pill shows, at the counts it shows most: a bar
 * that fits its title beside the widest of their labels keeps the title put
 * while the state changes (#717, bar title by fit).
 */
export const barSyncStates: readonly SyncState[] = [
  { kind: "synced", ago: "just-now" },
  { kind: "saved-on-device" },
  { kind: "no-connection" },
  { kind: "uploading", done: 0, total: 2 },
  { kind: "queued", count: 2 },
  { kind: "needs-review", count: 1 },
];

export function syncPill(state: SyncState): SyncPill {
  const pill = (
    label: string,
    word: string,
    tone: Tone,
    spoken: string,
  ): SyncPill => ({
    label,
    word,
    tone,
    spokenLabel: t("mobile.shell.sync.syncPill.pill.spokenLabel", { spoken }),
  });
  switch (state.kind) {
    case "no-connection":
      return pill(
        header.noConnection,
        header.noConnection,
        "slate",
        header.noConnection,
      );
    case "saved-on-device":
      return pill(
        t("mobile.shell.sync.syncPill"),
        t("mobile.shell.sync.syncPill"),
        "amber",
        t("mobile.shell.sync.syncPill"),
      );
    case "queued":
      return pill(
        t("mobile.shell.sync.syncPill.2", {
          countText: countText(state.count),
        }),
        t("mobile.shell.sync.syncPill.3"),
        "amber",
        t("mobile.shell.sync.syncPill.4", { changes: changes(state.count) }),
      );
    case "uploading":
      return pill(
        t("mobile.shell.sync.syncPill.5", {
          countText: countText(state.done),
          countText2: countText(state.total),
        }),
        t("mobile.shell.sync.syncPill.6"),
        "focus",
        t("mobile.shell.sync.syncPill.7", {
          countText: countText(state.done),
          changes: changes(state.total),
        }),
      );
    case "synced":
      return state.ago === "just-now"
        ? pill(
            t("mobile.shell.sync.syncPill.8"),
            t("mobile.shell.sync.syncPill.9"),
            "clear",
            t("mobile.shell.sync.syncPill.10"),
          )
        : pill(
            t("mobile.shell.sync.syncPill.11", {
              agoShort: agoShort(state.ago.seconds),
            }),
            t("mobile.shell.sync.syncPill.9"),
            "clear",
            t("mobile.shell.sync.syncPill.12", {
              agoSpoken: agoSpoken(state.ago.seconds),
            }),
          );
    case "needs-review": {
      const verb = state.count === 1 ? "needs" : "need";
      const count = countText(state.count);
      return pill(
        t("mobile.shell.sync.syncPill.13", { countText: count, verb }),
        t("mobile.shell.sync.syncPill.14"),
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
  const saved = input.saved ?? 0;
  // Pending includes changes still in their Saved on device interval.
  const queued = input.pending - saved;
  return {
    sync:
      needsReview > 0
        ? { kind: "needs-review", count: needsReview }
        : input.connection === "offline"
          ? { kind: "no-connection" }
          : input.uploading
            ? { kind: "uploading", ...input.uploading }
            : queued > 0
              ? { kind: "queued", count: queued }
              : saved > 0 || input.syncedAt === null
                ? { kind: "saved-on-device" }
                : {
                    kind: "synced",
                    ago: seconds < 5 ? "just-now" : { seconds },
                  },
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
  { name: t("mobile.shell.sync.previewStatuses.name"), status: sampleStatus },
  {
    name: t("mobile.shell.sync.previewStatuses.name.2"),
    status: { ...sampleStatus, sync: { kind: "saved-on-device" } },
  },
  {
    name: t("mobile.shell.sync.previewStatuses.name.3"),
    status: { ...sampleStatus, sync: { kind: "queued", count: 3 } },
  },
  {
    name: t("mobile.shell.sync.previewStatuses.name.4"),
    status: {
      ...sampleStatus,
      sync: { kind: "uploading", done: 2, total: 3 },
    },
  },
  {
    name: t("mobile.shell.sync.previewStatuses.name.5"),
    status: { ...sampleStatus, sync: { kind: "needs-review", count: 1 } },
  },
  {
    name: t("mobile.shell.sync.previewStatuses.name.6"),
    status: {
      sync: { kind: "no-connection" },
      connection: "offline",
      syncError: null,
    },
  },
  {
    name: t("mobile.shell.sync.previewStatuses.name.7"),
    status: {
      sync: { kind: "queued", count: 2 },
      connection: "online",
      syncError: { failureId: 0, queued: 2 },
    },
  },
];
