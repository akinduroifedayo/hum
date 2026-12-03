export type SyncState =
  | { kind: "saved-on-device" }
  | { kind: "queued"; count: number }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "synced"; ago: "just-now" | { seconds: number } }
  | { kind: "needs-review"; count: number };

export type Tone = "amber" | "focus" | "clear" | "redline";

export interface SyncPill {
  label: string;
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
  const pill = (label: string, tone: Tone, spoken: string): SyncPill => ({
    label,
    tone,
    spokenLabel: `Sync state: ${spoken}`,
  });
  switch (state.kind) {
    case "saved-on-device":
      return pill("Saved on device", "amber", "Saved on device");
    case "queued":
      return pill(
        `Queued · ${state.count}`,
        "amber",
        `Queued, ${changes(state.count)}`,
      );
    case "uploading":
      return pill(
        `Uploading · ${state.done} of ${state.total}`,
        "focus",
        `Uploading, ${state.done} of ${changes(state.total)}`,
      );
    case "synced":
      return state.ago === "just-now"
        ? pill("Synced · Just now", "clear", "Synced, just now")
        : pill(
            `Synced · ${agoShort(state.ago.seconds)}`,
            "clear",
            `Synced, ${agoSpoken(state.ago.seconds)}`,
          );
    case "needs-review": {
      const verb = state.count === 1 ? "needs" : "need";
      return pill(
        `${state.count} ${verb} review`,
        "redline",
        `${changes(state.count)} ${verb} review`,
      );
    }
  }
}

export type Connection = "online" | "offline";

export interface ShellStatus {
  sync: SyncState;
  connection: Connection;
  syncError: null | { queued: number };
}

export const sampleStatus: ShellStatus = {
  sync: { kind: "synced", ago: "just-now" },
  connection: "online",
  syncError: null,
};

/**
 * The shell's status from the person's sync store: `Queued · N` while
 * changes wait, else when it last synced, plus `No connection` when the last
 * call to the server got no answer, and the sync error when the last sync
 * failed with an answer it could not get past.
 */
export function liveStatus(input: {
  pending: number;
  connection: Connection;
  syncedAt: number | null;
  failed: boolean;
  now: number;
}): ShellStatus {
  const seconds =
    input.syncedAt === null
      ? 0
      : Math.max(0, Math.floor((input.now - input.syncedAt) / 1000));
  return {
    sync:
      input.pending > 0
        ? { kind: "queued", count: input.pending }
        : { kind: "synced", ago: seconds < 5 ? "just-now" : { seconds } },
    connection: input.connection,
    syncError: input.failed ? { queued: input.pending } : null,
  };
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
      syncError: { queued: 2 },
    },
  },
];
