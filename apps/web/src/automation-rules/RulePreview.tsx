import { t } from "@hum/i18n/web";
import type { RulePreviewView } from "@hum/session";
import { useEffect, useState } from "react";
import type { AutomationRulesApi } from "../automation-rules-api.ts";
import {
  EXAMPLES,
  exampleText,
  previewTexts,
  type RuleDraft,
  type RuleTrigger,
} from "../automation-rules-model.ts";
import { TryAgain } from "../shell/States.tsx";

/** As long as Hum counts a preview as current when a draft is confirmed. */
const PREVIEW_LIFE_MS = 60 * 60 * 1000;

/**
 * What the rule on screen would have matched. `key` is null unless the answer
 * shown is for exactly this event and these conditions.
 */
export function useRulePreview({
  api,
  site,
  trigger,
  waiting,
}: {
  api: AutomationRulesApi;
  site: string;
  /** Null while part of it is missing. */
  trigger: RuleTrigger | null;
  /** While words are typed, or with no connection. */
  waiting: boolean;
}) {
  const wanted = trigger && JSON.stringify(trigger);
  const [shown, setShown] = useState<{
    wanted: string;
    view: RulePreviewView;
    at: number;
  } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const answered = shown !== null && shown.wanted === wanted;
  const broke = failed !== null && failed === wanted;

  // biome-ignore lint/correctness/useExhaustiveDependencies(round): Another round asks again for the same rule.
  useEffect(() => {
    if (!wanted || waiting || answered || broke) return;
    const request = new AbortController();
    void api
      .preview(site, JSON.parse(wanted) as RuleTrigger, request.signal)
      .then((answer) => {
        if (request.signal.aborted) return;
        if (answer.ok) setShown({ wanted, view: answer.value, at: Date.now() });
        else setFailed(wanted);
      });
    return () => request.abort();
  }, [api, site, wanted, waiting, answered, broke, round]);

  return {
    /** The last answer, kept while the next is worked out. */
    view: shown?.view ?? null,
    key: answered && !waiting ? shown.view.key : null,
    failed: broke,
    /** Whether the answer shown is older than Hum takes with a draft. */
    old: () => shown !== null && Date.now() - shown.at > PREVIEW_LIFE_MS,
    /** An answer that came with a draft, so it isn't asked for again. */
    seed: (of: RuleTrigger | null, view: RulePreviewView | null) => {
      setFailed(null);
      setShown(
        of && view
          ? { wanted: JSON.stringify(of), view, at: Date.now() }
          : null,
      );
    },
    working: wanted !== null && !waiting && !answered && !broke,
    again: () => {
      setShown(null);
      setFailed(null);
      setRound((n) => n + 1);
    },
  };
}

export function RulePreviewPanel({
  preview: { view, failed, working, again },
  draft,
  missing,
  online,
  timeZone,
}: {
  preview: ReturnType<typeof useRulePreview>;
  draft: RuleDraft;
  missing: string | null;
  online: boolean;
  timeZone: string;
}) {
  const [all, setAll] = useState(false);
  const texts = view && !failed && !missing ? previewTexts(view) : null;
  const matches = texts && view ? view.matches : [];
  const progress =
    missing ??
    (online
      ? working
        ? t("web.automationRules.preview.working")
        : null
      : t("web.automationRules.preview.offline"));
  return (
    <section
      className="automation-preview"
      aria-label={t("web.automationRules.preview")}
      aria-busy={working || undefined}
    >
      <h2>{t("web.automationRules.preview")}</h2>
      <p className="automation-answer" role="status">
        {failed
          ? t("web.automationRules.preview.failed")
          : (texts?.answer ?? t("web.automationRules.preview.waits"))}
      </p>
      {progress ? <p className="automation-quiet">{progress}</p> : null}
      {failed ? <TryAgain onClick={again} disabled={!online} /> : null}
      {texts ? (
        <>
          {texts.days ? <p>{texts.days}</p> : null}
          {matches.length > 0 ? (
            <ul>
              {(all ? matches : matches.slice(0, EXAMPLES)).map((match) => (
                <li key={match.event_id}>
                  {exampleText(match, draft, timeZone)}
                </li>
              ))}
            </ul>
          ) : null}
          {matches.length > EXAMPLES ? (
            <button
              type="button"
              className="at-link"
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all
                ? t("web.automationRules.preview.showFewer")
                : t("web.automationRules.preview.showAll", {
                    count: matches.length,
                  })}
            </button>
          ) : null}
          {texts.unknown ? <p>{texts.unknown}</p> : null}
          <p className="automation-quiet">
            {t("web.automationRules.preview.judged")}
          </p>
        </>
      ) : null}
    </section>
  );
}
