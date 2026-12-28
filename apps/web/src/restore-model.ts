import { t } from "@hum/i18n/web";
import { fileSizeText } from "@hum/session";
import { clockText, dateText } from "./audit-model.ts";
import { authCopy, setupProblemMessage } from "./auth-copy.ts";
import type { SetupStep } from "./auth-model.ts";
import { contentsRows } from "./full-export-model.ts";
import type { DamagedFile, RestoreExport } from "./restore-api.ts";
import type {
  AdminProblem,
  ChooseProblem,
  RestoreRefusal,
  RestoreStep,
  RestoringProgress,
  StoppedProgress,
} from "./restore-flow.ts";

/** What the restore sheet shows (#1487). Words follow DESIGN.md › Full export and restore. */

const count = (n: number): string => n.toLocaleString("en-US");

/** Which of the three steps the step line names; null where there is none. */
export function restoreStepNumber(step: RestoreStep): SetupStep | null {
  switch (step.at) {
    case "choose":
    case "uploading":
    case "checking":
    case "checked":
      return 1;
    case "admin":
      return 2;
    case "confirm":
      return 3;
    default:
      return null;
  }
}

/** What opens as a new sheet: a change within one of them moves no focus. */
export const restoreSheetKey = (step: RestoreStep): string =>
  String(restoreStepNumber(step) ?? step.at);

/**
 * The room a restore takes or finds. Its units are those of
 * HUM_RESTORE_DATABASE_LIMIT, 1,000 to the next, and not a file's. It rounds
 * what is needed up and what is free down, so that a refusal never names two
 * numbers alike.
 */
function roomText(bytes: number, round: "ceil" | "floor"): string {
  const mb = Math[round](bytes / 1e6);
  return mb < 1000
    ? t("web.restore.room.mb", { value: mb })
    : t("web.restore.room.gb", { value: Math[round](bytes / 1e8) / 10 });
}

export function chooseProblemText(problem: ChooseProblem): string {
  if (problem.kind === "gone") return t("web.restore.file.gone");
  if (problem.kind === "unreadable") return t("web.restore.file.unreadable");
  return problem.needed === null || problem.free === null
    ? t("web.restore.file.roomUnknown")
    : t("web.restore.file.roomLeast", {
        needed: roomText(problem.needed, "ceil"),
        free: roomText(problem.free, "floor"),
      });
}

const UNITS = [1024 ** 3, 1024 ** 2, 1024];

/** `Uploading, 1.6 of 4.2 GB`: the first number is in the second one's unit. */
export function uploadLine(
  received: number,
  size: number,
  waiting: boolean,
): string {
  const unit = UNITS.find((u) => size >= u) ?? 1024;
  const done = received / unit;
  const words = {
    done:
      unit === 1024 || Number.isInteger(done)
        ? String(Math.round(done))
        : done.toFixed(1),
    total: fileSizeText(size),
  };
  return waiting
    ? t("web.restore.upload.waiting", words)
    : t("web.restore.upload.sending", words);
}

export const percent = (completed: number, total: number): number =>
  total > 0 ? Math.min(100, Math.floor((completed / total) * 100)) : 0;

export function checkedRows(
  found: RestoreExport,
  timeZone: string,
): { label: string; lines: string[] }[] {
  const { version, current_version: current } = found;
  return [
    {
      label: t("web.restore.check.from"),
      lines: [found.organisation, found.sites.join(", ")],
    },
    {
      label: t("web.restore.check.made"),
      lines: [
        t("web.restore.check.madeBy", {
          day: dateText(found.made_at, timeZone),
          time: clockText(found.made_at, timeZone),
          name: found.made_by,
        }),
      ],
    },
    {
      label: t("web.restore.check.holds"),
      lines: [
        t("web.restore.check.all", {
          records: t("web.restore.check.records", {
            count: found.records,
            total: count(found.records),
          }),
          files: t("web.restore.check.files", {
            count: found.files,
            total: count(found.files),
          }),
          size: fileSizeText(found.bytes),
        }),
      ],
    },
    {
      label: t("web.restore.check.hum"),
      lines: [
        found.older
          ? t("web.restore.check.older", { version, current })
          : t("web.restore.check.version", { version, current }),
      ],
    },
  ];
}

export function adminProblemText(
  problem: AdminProblem | null,
  field: AdminProblem["field"],
): string | null {
  if (problem?.field !== field) return null;
  if (problem.field === "password")
    return setupProblemMessage("admin.password", problem.problem);
  return problem.problem === "blank"
    ? t("web.restore.admin.blank")
    : t("web.restore.admin.notEligible");
}

/** Step 3's title and the four things a restore means. */
export function meansView(found: RestoreExport, timeZone: string) {
  const day = dateText(found.made_at, timeZone);
  const time = clockText(found.made_at, timeZone);
  return {
    title: t("web.restore.means.title", { day, time }),
    points: [
      {
        icon: "history",
        name: t("web.restore.means.work"),
        body: t("web.restore.means.workBody", { day, time }),
      },
      {
        icon: "phone",
        name: t("web.restore.means.phones"),
        body: t("web.restore.means.phonesBody", { time }),
      },
      {
        icon: "key",
        name: t("web.restore.means.passwords"),
        body: t("web.restore.means.passwordsBody"),
      },
      {
        icon: "power",
        name: t("web.restore.means.off"),
        body: t("web.restore.means.offBody"),
      },
    ],
  } as const;
}

const MANY: Record<number, () => string> = {
  2: () => t("web.restore.many.2"),
  3: () => t("web.restore.many.3"),
  4: () => t("web.restore.many.4"),
  5: () => t("web.restore.many.5"),
  6: () => t("web.restore.many.6"),
  7: () => t("web.restore.many.7"),
  8: () => t("web.restore.many.8"),
  9: () => t("web.restore.many.9"),
};
const many = (n: number): string => MANY[n]?.() ?? count(n);

export interface RefusalView {
  title: string;
  /** Before the list of files, and after it. */
  before: string;
  after: string | null;
  files: DamagedFile[];
  /** The one filled button. */
  action: "another" | "sign_in";
}

export function refusalView(
  refusal: RestoreRefusal,
  fileName: string | null,
): RefusalView {
  const view = (
    title: string,
    before: string,
    more: Partial<RefusalView> = {},
  ): RefusalView => ({
    title,
    before,
    after: null,
    files: [],
    action: "another",
    ...more,
  });
  switch (refusal.error) {
    case "damaged": {
      const files = refusal.files ?? [];
      const of = (problem: DamagedFile["problem"]) =>
        files.filter((file) => file.problem === problem).length;
      const changed = of("changed");
      const missing = of("missing");
      const reasons = [
        changed > 0
          ? t("web.restore.refused.changed", {
              count: changed,
              many: many(changed),
            })
          : null,
        missing > 0
          ? t("web.restore.refused.missing", {
              count: missing,
              many: many(missing),
            })
          : null,
      ].filter((reason) => reason !== null);
      return view(
        t("web.restore.refused.title"),
        reasons.join(" ") || t("web.restore.refused.damaged"),
        { files, after: t("web.restore.refused.after") },
      );
    }
    case "newer": {
      const { found, supported } = refusal;
      return view(
        t("web.restore.refused.newerTitle"),
        found && supported && found !== supported
          ? t("web.restore.refused.newer", { found, supported })
          : t("web.restore.refused.newerUnknown"),
      );
    }
    case "invalid":
      return view(
        t("web.restore.refused.notHumTitle"),
        fileName === null
          ? t("web.restore.refused.notHumUnnamed")
          : t("web.restore.refused.notHum", { file: fileName }),
      );
    case "limit":
      return view(
        t("web.restore.refused.title"),
        t("web.restore.refused.limit"),
      );
    case "already_set_up":
      return view(
        t("web.restore.refused.setUpTitle"),
        t("web.restore.refused.setUp"),
        { action: "sign_in" },
      );
  }
}

export interface RestoringRow {
  name: string;
  state: "done" | "now" | "next";
  text: string;
}

export function restoringView(progress: RestoringProgress | null): {
  title: string;
  /** Undefined until Hum knows how much there is. */
  percent: number | undefined;
  /** Under the bar. */
  left: string | null;
  /** For a screen reader: a change of kind or of phase, and not every number. */
  said: string | null;
  rows: RestoringRow[];
} {
  const details = progress?.details;
  const kinds = contentsRows(null);
  const groups = details?.groups ?? [];
  // They come back table by table, so several kinds can be under way at once.
  const rows = groups.map((group): RestoringRow => {
    const name =
      kinds.find((kind) => kind.group === group.name)?.label ?? group.name;
    if (group.completed >= group.total)
      return { name, state: "done", text: count(group.total) };
    return group.completed > 0
      ? {
          name,
          state: "now",
          text: t("web.restore.busy.of", {
            done: count(group.completed),
            total: count(group.total),
          }),
        }
      : { name, state: "next", text: t("web.restore.busy.next") };
  });
  const phase = progress && restoringPhase(progress);
  const seconds = progress?.remaining_seconds;
  return {
    // It names no company until the server has read the file again.
    title: details?.organisation
      ? t("web.restore.busy.title", { organisation: details.organisation })
      : t("web.restore.busy.titleOther"),
    percent: progress?.total
      ? percent(progress.completed, progress.total)
      : undefined,
    left:
      phase ??
      (seconds === undefined
        ? null
        : t("web.restore.busy.left", {
            count: Math.max(1, Math.round(seconds / 60)),
          })),
    said: phase ?? rows.find((row) => row.state === "now")?.name ?? null,
    rows,
  };
}

/** Before the first record and after the last, when no number moves. */
function restoringPhase({ completed, total }: RestoringProgress) {
  if (total === 0) return t("web.restore.check.busy");
  return completed >= total ? t("web.restore.busy.finishing") : null;
}

export function stoppedText(stopped: StoppedProgress): string {
  switch (stopped.reason) {
    case "no_room":
      return stopped.needed_bytes === undefined
        ? t("web.restore.stopped.noRoom")
        : t("web.restore.stopped.noRoomNeeds", {
            size: roomText(stopped.needed_bytes, "ceil"),
          });
    case "interrupted":
      return t("web.restore.stopped.interrupted");
    case "failed":
      return t("web.restore.stopped.failed");
  }
}

/** Why the filled button can't be pressed, or what the last press met. */
export function restoreNote(
  trouble: "waiting" | "server" | null,
  online: boolean,
  offlineBody: string,
) {
  if (!online || trouble === "waiting")
    return {
      icon: "wifi-off" as const,
      title: authCopy.noConnection,
      body: offlineBody,
    };
  return trouble === "server"
    ? {
        icon: undefined,
        title: authCopy.serverErrorTitle,
        body: authCopy.serverErrorBody,
      }
    : null;
}
