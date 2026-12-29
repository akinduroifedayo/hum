import { t } from "@hum/i18n/web";
import type { SimilarFix } from "@hum/session";
import {
  type MouseEvent,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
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
type Load =
  | { kind: "loading" }
  | { kind: "loaded"; fixes: SimilarFix[] }
  | { kind: "failed" };

/** A press the browser gives no meaning of its own, such as a new tab. */
const isPlainClick = (event: MouseEvent) =>
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

function fixLink(
  fix: SimilarFix,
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

/** Similar past fixes (#1470). Key it by what the work is on, so another work order's list never shows. */
export function SimilarFixes({
  api,
  workOrderId,
  siteId,
  scope,
  timeZone,
  online,
  onReady,
  onOpen,
}: {
  api: SimilarApi;
  workOrderId: string;
  siteId: string;
  scope: SimilarScope;
  timeZone: string;
  online: boolean;
  onReady?: (section: HTMLElement) => void;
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

  const section = useRef<HTMLElement>(null);
  const ready = useEffectEvent(() => {
    if (section.current) onReady?.(section.current);
  });
  useEffect(() => {
    if (load.kind !== "loading") ready();
  }, [load.kind]);

  const fixes = load.kind === "loaded" ? load.fixes : [];
  return (
    <section
      ref={section}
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
        <>
          <SimilarSummary
            key={workOrderId}
            api={api}
            workOrderId={workOrderId}
            siteId={siteId}
            fixes={fixes}
            timeZone={timeZone}
            onOpen={onOpen}
          />
          <ul>
            {fixes.map((fix) => (
              <li key={fix.id}>
                <div className="nq-similar-head">
                  <h3>{fix.problem}</h3>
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
        </>
      )}
    </section>
  );
}
