import { t } from "@hum/i18n/web";
import type { SimilarFix } from "@hum/session";
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";
import { workOrderAddress } from "../links.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { SectionLoadFailed } from "../shell/States.tsx";
import {
  closedWithoutNotes,
  completedDay,
  followSummary,
  noSimilarFixes,
  type SimilarScope,
  type SummaryShown,
  similarFixRows,
  writtenLine,
} from "../similar-fixes-model.ts";
import { statesCopy } from "../states-copy.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

type SimilarApi = Pick<
  WorkOrdersApi,
  "similarFixes" | "similarFixSummary" | "writeSimilarFixSummary"
>;
export type SimilarLoad<Fix extends SimilarFix = SimilarFix> =
  | { kind: "loading" }
  | { kind: "loaded"; fixes: Fix[] }
  | { kind: "failed" };

/** A press the browser gives no meaning of its own, such as a new tab. */
const isPlainClick = (event: MouseEvent) =>
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

export function fixLink(
  fix: Pick<SimilarFix, "id" | "code">,
  siteId: string,
  onOpen: (id: string) => void,
) {
  return (
    <a
      key={fix.id}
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
  );
}

/** The AI lines over the list (#1477). The list never waits for them. */
export function SimilarSummary({
  api,
  workOrderId,
  siteId,
  fixes,
  timeZone,
  onOpen,
}: {
  api: SimilarApi;
  workOrderId: string;
  siteId: string;
  fixes: SimilarFix[];
  timeZone: string;
  onOpen: (id: string) => void;
}) {
  const [found, setFound] = useState<{
    of: SimilarFix[];
    shown: SummaryShown;
  } | null>(null);
  useEffect(
    () =>
      followSummary(api, workOrderId, fixes, (shown) =>
        setFound({ of: fixes, shown }),
      ),
    [api, workOrderId, fixes],
  );
  const shown = found?.of === fixes ? found.shown : null;
  if (!shown) return null;
  if (shown === "writing")
    return (
      <div className="nq-similar-ai" aria-hidden="true">
        <span className="hum-skeleton" />
        <span className="hum-skeleton" />
      </div>
    );
  return (
    <div className="nq-similar-ai">
      <p>
        <AiMark>{t("web.similarFixes.ai")}</AiMark> {shown.text}
      </p>
      <div className="nq-similar-from">
        <span>{t("web.similarFixes.from")}</span>
        {fixes.map((fix) => fixLink(fix, siteId, onOpen))}
        <time dateTime={shown.at}>
          {writtenLine(shown.at, timeZone, new Date())}
        </time>
      </div>
    </div>
  );
}

/** Similar past fixes (#1470). Key it by what the work is on and its recorded problem, so another list never shows. */
export function SimilarFixes({
  api,
  workOrderId,
  siteId,
  scope,
  timeZone,
  online,
  onOpen,
}: {
  api: SimilarApi;
  workOrderId: string;
  siteId: string;
  scope: SimilarScope;
  timeZone: string;
  online: boolean;
  onOpen: (id: string) => void;
}) {
  const headingId = useId();
  const [load, setLoad] = useState<SimilarLoad>({ kind: "loading" });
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
  return similarPanel({
    headingId,
    load,
    scope,
    siteId,
    timeZone,
    online,
    onOpen,
    onRetry: () => {
      setLoad({ kind: "loading" });
      setTries((n) => n + 1);
    },
    summary: (
      <SimilarSummary
        key={workOrderId}
        api={api}
        workOrderId={workOrderId}
        siteId={siteId}
        fixes={fixes}
        timeZone={timeZone}
        onOpen={onOpen}
      />
    ),
  });
}

/** The list in each of its states, on a work order and on an approval (#1492). */
export function similarPanel<Fix extends SimilarFix>({
  headingId,
  load,
  scope,
  siteId,
  timeZone,
  online,
  onOpen,
  onRetry,
  summary = null,
  took,
  className = "nq-similar",
  level = 2,
}: {
  headingId: string;
  load: SimilarLoad<Fix>;
  scope: SimilarScope;
  siteId: string;
  timeZone: string;
  online: boolean;
  onOpen: (id: string) => void;
  onRetry: () => void;
  summary?: ReactNode;
  /** What each took, where that says more than its time. */
  took?: (fix: Fix) => string | null;
  className?: string;
  level?: 2 | 3;
}) {
  const [Heading, FixHeading] =
    level === 2 ? (["h2", "h3"] as const) : (["h3", "h4"] as const);
  const fixes = load.kind === "loaded" ? load.fixes : [];
  return (
    <section
      className={className}
      aria-labelledby={headingId}
      aria-busy={load.kind === "loading" || undefined}
    >
      <div className="wo-plan-head">
        <Heading id={headingId}>{t("web.similarFixes.title")}</Heading>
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
          onRetry={onRetry}
        />
      ) : fixes.length === 0 ? (
        <div className="nq-similar-none">
          <p>{t("web.similarFixes.noEarlier")}</p>
          <p>{noSimilarFixes(scope)}</p>
        </div>
      ) : (
        <>
          {summary}
          <ul>
            {fixes.map((fix) => (
              <li key={fix.id}>
                <div className="nq-similar-head">
                  <FixHeading>{fix.problem}</FixHeading>
                  <WordsBy by={fix.problem_by} />
                  {fixLink(fix, siteId, onOpen)}
                  <time dateTime={fix.completed_at}>
                    {completedDay(fix, timeZone)}
                  </time>
                </div>
                {closedWithoutNotes(fix) ? (
                  <p>{t("web.similarFixes.noNotes")}</p>
                ) : null}
                <dl>
                  {similarFixRows(fix, scope, took?.(fix)).map(
                    ({ label, value }) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                  )}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
