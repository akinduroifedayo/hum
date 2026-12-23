import { t } from "@hum/i18n/web";
import { siteClock } from "@hum/session";
import { lookIsNext } from "../look.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  EmptyView,
  LoadFailed,
  OfflineNote,
  SkeletonLines,
  TryAgain,
} from "../shell/States.tsx";
import type { Pms } from "./usePms.ts";

export function PmListHead() {
  return (
    <thead>
      <tr>
        <th scope="col">{t("web.pms.colPm")}</th>
        <th scope="col">{t("web.pms.colInterval")}</th>
        <th scope="col">{t("web.pms.colNextDue")}</th>
        <th scope="col">{t("web.routes.colSchedule")}</th>
        <th scope="col">{t("web.pms.colLast")}</th>
        <th scope="col" className="pm-chevron-col">
          <span className="sr-only">{t("web.pms.crumbRecord")}</span>
        </th>
      </tr>
    </thead>
  );
}

export function PmListMissing({ pms }: { pms: Pms }) {
  if (pms.list.failed === "role_refused" || pms.list.failed === "not_found")
    return (
      <EmptyView
        className="pm-empty"
        title={t("web.pms.listAccessTitle")}
        body={t("web.pms.listAccessBody")}
      />
    );
  if (!pms.online)
    return (
      <LoadFailed
        className="pm-empty"
        offline
        title={t("web.pms.offlineNoneTitle")}
        body={t("web.pms.offlineNoneBody")}
        onRetry={pms.list.reload}
      />
    );
  if (pms.list.failed)
    return (
      <LoadFailed
        className="pm-empty"
        title={t("web.pms.loadFailedTitle")}
        body={t("web.pms.loadFailedBody")}
        onRetry={pms.list.reload}
        busy={pms.list.busy}
      />
    );
  return (
    <div className="pm-table-wrap wash-card pm-skeleton">
      {lookIsNext() ? (
        <table className="pm-table">
          <PmListHead />
        </table>
      ) : null}
      <SkeletonLines
        rows={6}
        widths={["88%", "72%", "80%", "64%", "76%", "58%"]}
        label={t("web.pms.loading")}
      />
    </div>
  );
}

export function PmListNotes({ pms, timeZone }: { pms: Pms; timeZone: string }) {
  const saved = pms.list.saved;
  if (!pms.online)
    return (
      <OfflineNote
        className="pm-note"
        body={
          saved
            ? t("web.pms.offlineSavedAt", {
                time: siteClock(saved.at, timeZone),
              })
            : t("web.pms.offlineSaved")
        }
      />
    );
  if (!pms.list.failed) return null;
  return (
    <div className="wo-note pm-note" role="status">
      <Icon id="alert" size={16} />
      <p>
        {t("web.pms.refreshFailed")}. {t("web.pms.refreshFailedBody")}
      </p>
      <TryAgain onClick={pms.list.reload} busy={pms.list.busy} />
    </div>
  );
}
