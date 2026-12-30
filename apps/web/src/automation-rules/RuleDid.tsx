import { t } from "@hum/i18n/web";
import type {
  AutomationRule,
  AutomationRuleRun,
  AutomationRuleRuns,
  Site,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Modal, Secondary } from "../asset-types/TypeDialogs.tsx";
import type {
  AutomationRulesApi,
  RulesRefused,
} from "../automation-rules-api.ts";
import { runText, shownRuns } from "../automation-rules-model.ts";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";

/** What a rule did, newest first. Hum lists only what this person may open. */
export function RuleDid({
  rule,
  site,
  online,
  api,
  onOpen,
  onRefused,
  onClose,
}: {
  rule: Pick<AutomationRule, "id" | "name">;
  site: Pick<Site, "id" | "time_zone">;
  online: boolean;
  api: AutomationRulesApi;
  onOpen: (run: AutomationRuleRun) => void;
  /** Any answer but a failure to load. */
  onRefused: (refused: RulesRefused) => void;
  onClose: () => void;
}) {
  const [read, setRead] = useState<AutomationRuleRuns | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const live = useRef(true);
  const refused = useRef(onRefused);
  refused.current = onRefused;
  const list = useRef<HTMLUListElement>(null);
  /** The place in the list of the first line that `Show more` adds. */
  const landing = useRef<number | null>(null);

  const load = useCallback(
    async (after: AutomationRuleRuns | null) => {
      setBusy(true);
      setFailed(false);
      const answer = await api.runs(site.id, rule.id, after?.next ?? null);
      if (!live.current) return;
      setBusy(false);
      if (answer.ok) {
        const { runs, next } = answer.value;
        setRead({ runs: [...(after?.runs ?? []), ...runs], next });
        return;
      }
      const { error } = answer;
      if (
        error.error === "no_connection" ||
        (error.error === "server_error" && error.status !== 401)
      )
        setFailed(true);
      else refused.current(error);
    },
    [api, site.id, rule.id],
  );
  useEffect(() => {
    live.current = true;
    void load(null);
    return () => {
      live.current = false;
    };
  }, [load]);

  const shown = read && shownRuns(read, all);
  useLayoutEffect(() => {
    if (landing.current === null) return;
    const line = list.current?.querySelectorAll("button")[landing.current];
    if (!line) return;
    landing.current = null;
    line.focus();
  });
  const more = () => {
    if (busy || !read || !shown) return;
    landing.current = shown.runs.length;
    setAll(true);
    if (shown.more === "page") void load(read);
  };

  return (
    <Modal
      width={560}
      title={t("web.automationRules.did.title", { name: rule.name })}
      intro=""
      busy={false}
      onClose={onClose}
      onSubmit={onClose}
      body={
        !shown ? (
          failed ? (
            <LoadFailed
              title={t("web.automationRules.did.loadFailed")}
              body={
                online
                  ? statesCopy.serverBody
                  : t("web.automationRules.did.loadOffline")
              }
              offline={!online}
              onRetry={() => void load(null)}
            />
          ) : (
            <SkeletonLines
              rows={5}
              label={t("web.automationRules.did.loading")}
            />
          )
        ) : shown.runs.length === 0 ? (
          <p className="automation-did-none">
            {t("web.automationRules.did.none")}
          </p>
        ) : (
          <>
            <ul className="automation-did" ref={list}>
              {shown.runs.map((run) => (
                <li key={run.id}>
                  <button
                    type="button"
                    className="at-link"
                    onClick={() => onOpen(run)}
                  >
                    {runText(run, site.time_zone)}
                  </button>
                </li>
              ))}
            </ul>
            {shown.more ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary automation-did-more"
                aria-busy={busy || undefined}
                disabled={!online && shown.more === "page"}
                onClick={more}
              >
                {t("web.automationRules.did.more")}
              </button>
            ) : null}
          </>
        )
      }
      note={
        read && failed
          ? t("web.automationRules.did.moreFailed")
          : read && !online && shown?.more === "page"
            ? t("web.automationRules.did.loadOffline")
            : null
      }
      actions={
        <Secondary
          busy={false}
          label={t("web.automationRules.close")}
          onClick={onClose}
        />
      }
    />
  );
}
