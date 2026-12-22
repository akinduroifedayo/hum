import { t } from "@hum/i18n/web";
import {
  connectReportCharts,
  projectReportChart,
  type ReportEvidencePage,
  type ReportSnapshot,
  reportEvidencePage,
  startReportPages,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { momentText } from "../../audit-model.ts";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportSnapshotsApi } from "../../report-snapshots-api.ts";
import { LoadFailed, SkeletonLines } from "../../shell/States.tsx";
import { chartName } from "../builder/builder-words.ts";
import type { Answer } from "../delivery/follow.ts";
import { isSignedOut } from "../library/report-library-model.ts";
import { RecordsSheet } from "./RecordsSheet.tsx";
import { ReportBody } from "./ReportBody.tsx";
import { BackButton } from "./ReportPage.tsx";
import {
  createRecordsReader,
  isRefused,
  type RecordsAsk,
} from "./records-reader.ts";

const snapshots = createReportSnapshotsApi();

export interface SnapshotPlace {
  tab: string | null;
  records: RecordsAsk | null;
}

/** A report as it was kept. It is read again each time the page opens. */
export function ReportSnapshotPage({
  site,
  siteName,
  timeZone,
  id,
  place,
  online,
  onSignedOut,
  onBack,
  onOpenOrder,
}: {
  site: string;
  siteName: string;
  timeZone: string;
  id: string;
  place: SnapshotPlace;
  online: boolean;
  onSignedOut: () => void;
  onBack: () => void;
  onOpenOrder?: (orderId: string, place: SnapshotPlace) => void;
}) {
  const read = usePmRead(
    `snapshot:${site}:${id}`,
    true,
    online,
    useCallback(() => snapshots.open(site, id), [site, id]),
    onSignedOut,
  );
  const snapshot = read.saved?.value;
  const back = (
    <BackButton label={t("web.report-viewer.overview")} onClick={onBack} />
  );
  if (snapshot?.content && !(read.failed && isRefused(read.failed)))
    return (
      <OpenSnapshot
        key={snapshot.id}
        site={site}
        siteName={siteName}
        timeZone={timeZone}
        snapshot={snapshot}
        content={snapshot.content}
        place={place}
        back={back}
        onRefused={read.reload}
        onSignedOut={onSignedOut}
        onOpenOrder={onOpenOrder}
      />
    );
  const gone = read.failed !== null && isRefused(read.failed);
  return (
    <main className="shell-sheet pmc-sheet is-washed" aria-busy={read.busy}>
      <header className="pmc-head">
        <div className="pmc-head-titles">{back}</div>
      </header>
      <div className="pmc-body">
        {snapshot ? (
          <LoadFailed
            className="wash-card pmc-failed"
            level={1}
            title={t("web.report-viewer.snapshot.withheld")}
            body={t("web.report-viewer.snapshot.withheldBody")}
          />
        ) : read.failed || !online ? (
          <LoadFailed
            className="wash-card pmc-failed"
            level={1}
            title={
              gone
                ? t("web.report-viewer.snapshot.gone")
                : t("web.report-viewer.snapshot.failed")
            }
            body={
              gone
                ? t("web.report-viewer.goneBody")
                : online
                  ? t("web.report-viewer.failedBody")
                  : t("web.report-viewer.failedOffline")
            }
            offline={!online}
            onRetry={gone ? undefined : read.reload}
            busy={read.busy}
          />
        ) : (
          <div className="pmc-card wash-card">
            <SkeletonLines
              rows={4}
              label={t("web.report-viewer.snapshot.opening")}
            />
          </div>
        )}
      </div>
    </main>
  );
}

function OpenSnapshot({
  site,
  siteName,
  timeZone,
  snapshot,
  content: { definition, results },
  place,
  back,
  onRefused,
  onSignedOut,
  onOpenOrder,
}: {
  site: string;
  siteName: string;
  timeZone: string;
  snapshot: ReportSnapshot;
  content: NonNullable<ReportSnapshot["content"]>;
  place: SnapshotPlace;
  back: ReactNode;
  onRefused: () => void;
  onSignedOut: () => void;
  onOpenOrder?: (orderId: string, place: SnapshotPlace) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [pages] = useState(
    () =>
      definition.pages ??
      startReportPages(definition.charts, () => crypto.randomUUID()),
  );
  const [tab, setTab] = useState(place.tab ?? pages.tabs[0]?.id ?? null);
  const latest = useRef({ results, onRefused, onSignedOut });
  latest.current = { results, onRefused, onSignedOut };
  const records = useMemo(
    () =>
      createRecordsReader({
        read: async (chart, ask): Answer<ReportEvidencePage> => {
          const result = latest.current.results.find(
            (each) => each.chart.id === chart,
          );
          if (!result) return { ok: false, error: { error: "not_found" } };
          return result.source === "unavailable" || !result.page
            ? { ok: true, value: reportEvidencePage(result, ask) }
            : snapshots.evidence(site, snapshot.id, chart, ask);
        },
        refused: (error) =>
          isSignedOut(error)
            ? latest.current.onSignedOut()
            : latest.current.onRefused(),
      }),
    [site, snapshot.id],
  );
  const returning = useRef(place.records);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (returning.current) void records.open(returning.current);
    returning.current = null;
    return () => records.close();
  }, [records]);

  return (
    <main className="shell-sheet pmc-sheet is-washed rvw">
      <header className="pmc-head rvw-head">
        <div className="pmc-head-titles">
          {back}
          <p className="pmc-facts">{t("web.report-viewer.snapshot.kind")}</p>
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {snapshot.name}
          </h1>
          <p className="pmc-facts">
            {t("web.report-viewer.snapshot.facts", {
              site: siteName,
              time: momentText(snapshot.prepared_at, timeZone),
              name: snapshot.captured_by.name,
            })}
          </p>
          <p className="pmc-facts">{t("web.report-viewer.snapshot.note")}</p>
        </div>
      </header>
      <div className="pmc-body rvw-body">
        <div className="rvw-main">
          <ReportBody
            definition={definition}
            pages={pages}
            charts={connectReportCharts(pages, results, null)}
            tab={tab}
            timeZone={timeZone}
            waiting={false}
            onTab={setTab}
            actions={({ result }, name) =>
              projectReportChart(result).total.records ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary rvw-start"
                  aria-label={t("web.report-viewer.records.showFor", {
                    chart: name,
                  })}
                  onClick={() =>
                    void records.open({ chart: result.chart.id, group: null })
                  }
                >
                  {t("web.report-viewer.records.show")}
                </button>
              ) : null
            }
          />
        </div>
      </div>
      <RecordsSheet
        records={records}
        title={(id) => {
          const chart = definition.charts.find((each) => each.id === id);
          return chart ? chartName(chart) : snapshot.name;
        }}
        timeZone={timeZone}
        onOpenOrder={
          onOpenOrder &&
          ((orderId) =>
            onOpenOrder(orderId, {
              tab,
              records: records.current()?.ask ?? null,
            }))
        }
      />
    </main>
  );
}
