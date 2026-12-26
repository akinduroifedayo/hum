import { t } from "@hum/i18n/web";
import type { SimilarFix } from "@hum/session";
import { type MouseEvent, useEffect, useId, useState } from "react";
import { workOrderAddress } from "../links.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { SectionLoadFailed } from "../shell/States.tsx";
import {
  closedWithoutNotes,
  completedDay,
  noSimilarFixes,
  type SimilarScope,
  similarFixRows,
} from "../similar-fixes-model.ts";
import { statesCopy } from "../states-copy.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

type Load =
  | { kind: "loading" }
  | { kind: "loaded"; fixes: SimilarFix[] }
  | { kind: "failed" };

/** A press the browser gives no meaning of its own, such as a new tab. */
const isPlainClick = (event: MouseEvent) =>
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/** Similar past fixes (#1470). Key it by what the work is on, so another work order's list never shows. */
export function SimilarFixes({
  api,
  workOrderId,
  siteId,
  scope,
  timeZone,
  online,
  onOpen,
}: {
  api: Pick<WorkOrdersApi, "similarFixes">;
  workOrderId: string;
  siteId: string;
  scope: SimilarScope;
  timeZone: string;
  online: boolean;
  onOpen: (id: string) => void;
}) {
  const headingId = useId();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    void tries;
    let live = true;
    void api.similarFixes(workOrderId).then((result) => {
      if (live)
        setLoad(
          result.ok
            ? { kind: "loaded", fixes: result.value }
            : { kind: "failed" },
        );
    });
    return () => {
      live = false;
    };
  }, [api, workOrderId, tries]);

  const fixes = load.kind === "loaded" ? load.fixes : [];
  return (
    <section
      className="nq-similar"
      aria-labelledby={headingId}
      aria-busy={load.kind === "loading" || undefined}
    >
      <div className="wo-plan-head">
        <h2 id={headingId}>{t("web.similarFixes.title")}</h2>
        {fixes.length > 0 ? (
          <span className="nq-count">{fixes.length}</span>
        ) : null}
      </div>
      {load.kind === "loading" ? (
        <div role="status">
          <span className="sr-only">{t("web.similarFixes.loading")}</span>
          <span className="hum-skeleton" aria-hidden="true" />
        </div>
      ) : load.kind === "failed" ? (
        <SectionLoadFailed
          title={t("web.similarFixes.failed")}
          body={statesCopy.serverBody}
          offlineBody={t("web.similarFixes.offline")}
          offline={!online}
          onRetry={() => {
            setLoad({ kind: "loading" });
            setTries((n) => n + 1);
          }}
        />
      ) : fixes.length === 0 ? (
        <div className="nq-similar-none">
          <p>{t("web.similarFixes.none")}</p>
          <p>{noSimilarFixes(scope)}</p>
        </div>
      ) : (
        <ul>
          {fixes.map((fix) => (
            <li key={fix.id}>
              <div className="nq-similar-head">
                <h3>{fix.problem}</h3>
                <WordsBy by={fix.problem_by} />
                <a
                  className="nq-link"
                  href={workOrderAddress(siteId, fix.id)}
                  onClick={(event) => {
                    if (!isPlainClick(event)) return;
                    event.preventDefault();
                    onOpen(fix.id);
                  }}
                >
                  {fix.code}
                </a>
                <time dateTime={fix.completed_at}>
                  {completedDay(fix, timeZone)}
                </time>
              </div>
              {closedWithoutNotes(fix) ? (
                <p>{t("web.similarFixes.noNotes")}</p>
              ) : null}
              <dl>
                {similarFixRows(fix, scope).map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
