import { t } from "@hum/i18n/web";
import {
  FULL_EXPORT_GROUPS,
  type FullExport,
  type FullExportContents,
  type FullExportGroup,
  type FullExportPage,
  fileSizeText,
  mayHere,
  type Session,
} from "@hum/session";
import type { Failure } from "./api-call.ts";
import { clockText, dateText, siteDate } from "./audit-model.ts";
import { type FullExportError, fullExportFile } from "./full-export-api.ts";
import type { IconId } from "./shell-model.ts";

/** Settings › Full export (#1466). Words follow DESIGN.md › Full export and restore. */

/** Company-level Admins only: the file holds every site. The server decides again. */
export function mayMakeFullExport(session: Session): boolean {
  return mayHere(session, "makeFullExport");
}

const GROUP_LABELS: Record<FullExportGroup, () => string> = {
  people: () => t("web.fullExport.group.people"),
  assets: () => t("web.fullExport.group.assets"),
  work: () => t("web.fullExport.group.work"),
  pms: () => t("web.fullExport.group.pms"),
  parts: () => t("web.fullExport.group.parts"),
  files: () => t("web.fullExport.group.files"),
  audit: () => t("web.fullExport.group.audit"),
};

export const count = (n: number): string => n.toLocaleString("en-US");

export interface ContentsRow {
  group: FullExportGroup;
  label: string;
  /** Null until the server has counted. */
  count: string | null;
}

export function contentsRows(
  contents: FullExportContents | null,
): ContentsRow[] {
  return FULL_EXPORT_GROUPS.map((group) => ({
    group,
    label: GROUP_LABELS[group](),
    count: contents && count(contents[group]),
  }));
}

/**
 * Whose counts the page lists: the export's own while it is built or its file
 * is kept, else Hum's of today. `live` says whether to ask for today's.
 */
export function contentsShown(
  page: FullExportPage | null,
  counted: FullExportContents | null,
): { contents: FullExportContents | null; live: boolean } {
  if (!page) return { contents: null, live: false };
  const { latest } = page;
  return latest?.state === "building" || latest?.state === "ready"
    ? { contents: latest.contents, live: false }
    : { contents: counted, live: true };
}

export interface Clock {
  timeZone: string;
  now: Date;
}

/** `at 09:40` today, else `on 24 Dec at 09:40`. */
export function moment(iso: string, { timeZone, now }: Clock): string {
  const time = clockText(iso, timeZone);
  return siteDate(new Date(iso), timeZone) === siteDate(now, timeZone)
    ? t("web.fullExport.atTime", { time })
    : onDay(iso, timeZone);
}

export const onDay = (iso: string, timeZone: string): string =>
  t("web.fullExport.onDay", {
    day: dateText(iso, timeZone),
    time: clockText(iso, timeZone),
  });

export interface PanelAction {
  label: string;
  /** Where a download goes; null for a button that starts an export. */
  href: string | null;
}

export interface PanelView {
  tone: "plain" | "building" | "ready" | "failed" | "expired";
  icon: IconId;
  title: string;
  body: string;
  /** While it is built. */
  progress?: {
    /** 0 to 100. */
    percent: number;
    /** The kind being written, for a screen reader; null between kinds. */
    group: string | null;
    line: string | null;
    started: string;
  };
  /** While the file is kept. */
  deadline?: { by: string; after: string };
  /** Filled first, then outlined. */
  actions: PanelAction[];
}

const start = (label: string): PanelAction => ({ label, href: null });

function builtBody(made: FullExport, clock: Clock, emails: boolean): string {
  const at = moment(made.snapshot_at ?? made.started_at, clock);
  return emails
    ? t("web.fullExport.building.bodyEmail", { moment: at })
    : t("web.fullExport.building.body", { moment: at });
}

function failedBody(made: FullExport, clock: Clock): string {
  const when = moment(made.finished_at ?? made.started_at, clock);
  if (made.failure === "access")
    return t("web.fullExport.failed.access", {
      name: made.started_by.name,
      moment: when,
    });
  if (made.failure !== "no_room")
    return t("web.fullExport.failed.unknown", { moment: when });
  return made.needed_bytes === null
    ? t("web.fullExport.failed.noRoom", { moment: when })
    : t("web.fullExport.failed.noRoomNeeds", {
        moment: when,
        size: fileSizeText(made.needed_bytes),
      });
}

/** The export panel: one for the company, in one of its five states. */
export function panelView(page: FullExportPage, clock: Clock): PanelView {
  const { latest } = page;
  const { timeZone } = clock;
  if (!latest)
    return {
      tone: "plain",
      icon: "download",
      title: t("web.fullExport.none.title"),
      body:
        page.last_minutes === null
          ? t("web.fullExport.none.body")
          : t("web.fullExport.none.bodyLast", { count: page.last_minutes }),
      actions: [start(t("web.fullExport.make"))],
    };
  switch (latest.state) {
    case "building": {
      const { step } = latest;
      const group = step && GROUP_LABELS[step.group]();
      return {
        tone: "building",
        icon: "refresh",
        title: t("web.fullExport.building.title"),
        body: builtBody(latest, clock, page.emails),
        progress: {
          percent: Math.floor(latest.progress * 100),
          group,
          line:
            step &&
            t("web.fullExport.building.step", {
              group: GROUP_LABELS[step.group](),
              done: count(step.done),
              total: count(step.total),
            }),
          started: t("web.fullExport.building.started", {
            time: clockText(latest.started_at, timeZone),
            name: latest.started_by.name,
          }),
        },
        actions: [],
      };
    }
    case "ready": {
      const size = fileSizeText(latest.byte_size ?? 0);
      const by = latest.expires_at ?? latest.started_at;
      return {
        tone: "ready",
        icon: "check-circle",
        title: t("web.fullExport.ready.title"),
        body: t("web.fullExport.ready.body", {
          moment: onDay(latest.snapshot_at ?? latest.started_at, timeZone),
          size,
          name: latest.started_by.name,
        }),
        deadline: {
          by: t("web.fullExport.ready.by", {
            day: dateText(by, timeZone),
            time: clockText(by, timeZone),
          }),
          after: t("web.fullExport.ready.after"),
        },
        actions: [
          {
            label: t("web.fullExport.downloadSize", { size }),
            href: fullExportFile(latest.id),
          },
          start(t("web.fullExport.makeNew")),
        ],
      };
    }
    case "failed":
      return {
        tone: "failed",
        icon: "alert",
        title: t("web.fullExport.failed.title"),
        body: failedBody(latest, clock),
        actions: [start(t("web.fullExport.tryAgain"))],
      };
    case "expired":
      return {
        tone: "expired",
        icon: "clock",
        title: t("web.fullExport.expired.title"),
        body: t("web.fullExport.expired.body", {
          moment: onDay(latest.file_deleted_at ?? latest.started_at, timeZone),
        }),
        actions: [start(t("web.fullExport.makeNew"))],
      };
  }
}

export interface EarlierRow {
  id: string;
  when: string;
  name: string;
  size: string | null;
  /** While the file is kept. */
  download: { href: string; label: string } | null;
  /** `Deleted 1 Oct`, once it isn't. */
  deleted: string | null;
}

export function earlierRows(
  page: FullExportPage,
  timeZone: string,
): EarlierRow[] {
  return page.earlier.map((made) => {
    const at = made.snapshot_at ?? made.started_at;
    const when = t("web.fullExport.earlier.when", {
      day: dateText(at, timeZone),
      time: clockText(at, timeZone),
    });
    return {
      id: made.id,
      when,
      name: made.started_by.name,
      size: made.byte_size === null ? null : fileSizeText(made.byte_size),
      download:
        made.state === "ready"
          ? {
              href: fullExportFile(made.id),
              label: t("web.fullExport.earlier.downloadOf", { when }),
            }
          : null,
      deleted: made.file_deleted_at
        ? t("web.fullExport.earlier.deleted", {
            day: dateText(made.file_deleted_at, timeZone),
          })
        : null,
    };
  });
}

/**
 * What to tell this person when an export they started was being built a
 * moment ago and no longer is, or came and went before Hum answered the
 * start that follows `sent.after`. Nothing for another Admin, who didn't ask.
 */
export function finishedToast(
  was: FullExportPage | null,
  now: FullExportPage,
  personId: string,
  sent?: { after: FullExport | null },
): { text: string; done: boolean } | null {
  const all = [now.latest, ...now.earlier];
  const before =
    was?.latest?.state === "building"
      ? was.latest
      : sent &&
        all.find(
          (e) =>
            e?.started_by.id === personId &&
            (!sent.after || e.started_at > sent.after.started_at),
        );
  if (before?.started_by.id !== personId) return null;
  const after = all.find((e) => e?.id === before.id);
  if (after?.state === "building") return null;
  return after?.state === "ready"
    ? { text: t("web.fullExport.toast.ready"), done: true }
    : { text: t("web.fullExport.toast.failed"), done: false };
}

/** Whether a start that failed may be under way all the same: only a refusal says it isn't. */
export function mayHaveStarted(failure: Failure<FullExportError>): boolean {
  const effect = failureEffect(failure);
  return (
    failure.error !== "bad_request" &&
    effect !== "signed_out" &&
    effect !== "refused"
  );
}

export function failureEffect(
  failure: Failure<FullExportError>,
): "signed_out" | "refused" | "offline" | "failed" {
  if (failure.error === "server_error" && failure.status === 401)
    return "signed_out";
  if (failure.error === "not_found") return "refused";
  return failure.error === "no_connection" ? "offline" : "failed";
}
