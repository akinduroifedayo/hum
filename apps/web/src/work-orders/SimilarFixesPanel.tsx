import { t } from "@hum/i18n/web";
import { useId } from "react";
import { orderLink } from "../links.ts";
import { SectionLoadFailed } from "../shell/States.tsx";
import {
  closedWithoutNotes,
  completedDay,
  noSimilarFixes,
  type SimilarRecord,
  type SimilarScope,
  similarFixRows,
} from "../similar-fixes-model.ts";
import { statesCopy } from "../states-copy.ts";

/** `Similar past fixes` as a panel, on a work order and on its approval. */
export function SimilarFixesPanel({
  level,
  className,
  load,
  siteId,
  scope,
  timeZone,
  online,
  onOpen,
  onRetry,
}: {
  /** The panel's own heading level. Each fix is one below it. */
  level: 2 | 3;
  className?: string;
  load: "loading" | "failed" | readonly SimilarRecord[];
  siteId: string;
  scope: SimilarScope;
  timeZone: string;
  online: boolean;
  onOpen: (id: string) => void;
  onRetry: () => void;
}) {
  const headingId = useId();
  const Title = level === 2 ? "h2" : "h3";
  const Problem = level === 2 ? "h3" : "h4";
  const fixes = typeof load === "string" ? [] : load;
  return (
    <section
      className={className ? `nq-similar ${className}` : "nq-similar"}
      aria-labelledby={headingId}
      aria-busy={load === "loading" || undefined}
    >
      <div className="wo-plan-head">
        <Title
          id={headingId}
          className={level === 3 ? "hum-type-title-section" : undefined}
        >
          {t("web.similarFixes.title")}
        </Title>
        {fixes.length > 0 ? (
          <span className="nq-count">{fixes.length}</span>
        ) : null}
      </div>
      {load === "loading" ? (
        <div role="status">
          <span className="sr-only">{t("web.similarFixes.loading")}</span>
          <span className="hum-skeleton" aria-hidden="true" />
        </div>
      ) : load === "failed" ? (
        <SectionLoadFailed
          title={t("web.similarFixes.failed")}
          body={statesCopy.serverBody}
          offlineBody={t("web.similarFixes.offline")}
          offline={!online}
          onRetry={onRetry}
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
                <Problem>{fix.problem}</Problem>
                <a className="nq-link" {...orderLink(siteId, fix.id, onOpen)}>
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
