import { t } from "@hum/i18n/web";
import type { FocusEventHandler, Ref } from "react";
import { clockText } from "../audit-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { TimeSheetSelection } from "../time-sheet-export-api.ts";
import type { TimeSheetExportView } from "../time-sheet-export-model.ts";
import type { TimeSheetExports } from "./useTimeSheetExport.ts";

export function exportStripCopy(
  view: TimeSheetExportView,
  site: string,
  timeZone: string,
  locale: string,
) {
  const { record, local } = view;
  switch (record?.state) {
    case "counting":
      break;
    case "preparing":
      return {
        icon: "ring" as const,
        chip: t("web.labour.exportPreparingChip"),
        title: t("web.labour.exportPreparingTitle", {
          entries: record.count.toLocaleString(locale),
        }),
        body: t("web.labour.exportPreparingBody", {
          time: clockText(record.startedAt, timeZone),
        }),
      };
    case "ready":
      return {
        icon: "check-circle" as const,
        title: t("web.labour.exportReadyTitle"),
        body: t("web.labour.exportReadyBody", {
          count: record.count,
          entries: record.count.toLocaleString(locale),
          time: clockText(record.finishedAt, timeZone),
        }),
      };
    case "empty":
      return {
        icon: "info" as const,
        title: t("web.labour.exportEmptyTitle"),
        body:
          record.people === "everyone"
            ? t("web.labour.exportEmptySite", { site })
            : t("web.labour.exportEmptyPeople"),
      };
    case "failed":
      return {
        icon: "alert" as const,
        title: t("web.labour.exportFailedTitle"),
        body: t("web.labour.exportFailedBody"),
      };
    case "expired":
      return {
        icon: "clock" as const,
        title: t("web.labour.exportExpiredTitle"),
        body: t("web.labour.exportExpiredBody"),
      };
  }
  if (record?.state === "counting" || local?.kind === "starting")
    return {
      icon: "ring" as const,
      chip: t("web.labour.exportStartingChip"),
      title: t("web.labour.exportStartingTitle"),
      body: t("web.labour.exportStartingBody"),
    };
  if (local?.kind === "refused")
    return {
      icon: "info" as const,
      title: t("web.labour.exportRefusedTitle"),
      body: t("web.labour.exportRefusedBody"),
    };
  if (local?.kind === "unconfirmed")
    return {
      icon: "info" as const,
      title: t("web.labour.exportUnconfirmedTitle"),
      body: t("web.labour.exportUnconfirmedBody"),
    };
  return null;
}

export function TimeSheetExportStrip({
  copy,
  titleRef,
  focus,
  exports,
  open,
  retry,
  online,
}: {
  copy: NonNullable<ReturnType<typeof exportStripCopy>>;
  titleRef: Ref<HTMLParagraphElement>;
  focus: {
    onFocus: FocusEventHandler<HTMLElement>;
    onBlur: FocusEventHandler<HTMLElement>;
  };
  exports: TimeSheetExports;
  open: (selection: TimeSheetSelection, trigger: HTMLButtonElement) => void;
  retry: () => void;
  online: boolean;
}) {
  const { record, local, downloaded, downloadFailed, downloading } =
    exports.view;
  const selection = record ?? local?.press;
  const ready = record?.state === "ready";
  const change = record?.state === "empty" || local?.kind === "refused";
  const prepare = record?.state === "expired";
  const reopen = record?.state === "failed" || prepare || change;
  const retryPress = local?.kind === "unconfirmed";
  const canReopen = change && !online ? true : exports.available;
  return (
    <div
      className={`audit-strip labour-export-strip${copy.icon === "alert" ? " is-failed" : ""}`}
    >
      {copy.icon === "ring" ? (
        <span className="audit-ring" aria-hidden="true" />
      ) : (
        <Icon id={copy.icon} size={16} />
      )}
      <div>
        <p
          className="audit-strip-title"
          tabIndex={-1}
          ref={titleRef}
          {...focus}
        >
          {copy.title}
        </p>
        <p className="audit-strip-body">{copy.body}</p>
        {ready && downloadFailed ? (
          <p className="audit-strip-body">
            {t("web.labour.exportDownloadFailed")}
          </p>
        ) : null}
      </div>
      {ready && !online ? (
        <p className="audit-strip-body">
          {t("web.labour.exportDownloadOffline")}
        </p>
      ) : ready && exports.available ? (
        <button
          {...focus}
          type="button"
          key={record.pressId}
          className="hum-btn hum-btn--primary"
          aria-disabled={downloading}
          onClick={() => void exports.download(record)}
        >
          {t(
            downloaded
              ? "web.labour.exportDownloadAgain"
              : "web.labour.exportDownloadCsv",
          )}
        </button>
      ) : reopen && selection && canReopen ? (
        <button
          {...focus}
          type="button"
          key={record?.state ?? local?.kind}
          className={
            record?.state === "failed"
              ? "hum-btn hum-btn--primary"
              : "hum-btn hum-btn--secondary"
          }
          onClick={(event) => open(selection, event.currentTarget)}
        >
          {t(
            change
              ? "web.labour.exportChange"
              : prepare
                ? "web.labour.exportPrepareAgain"
                : "web.labour.retry",
          )}
        </button>
      ) : retryPress && exports.available ? (
        <button
          {...focus}
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={retry}
        >
          {t("web.labour.retry")}
        </button>
      ) : null}
    </div>
  );
}
