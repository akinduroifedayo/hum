import { t } from "@hum/i18n/web";
import type { RulePreviewView } from "@hum/session";
import { useEffect, useRef, useState } from "react";
import type {
  AutomationRulesApi,
  RulesRefused,
} from "../automation-rules-api.ts";
import {
  EXAMPLES,
  exampleText,
  previewTexts,
  type RuleDraft,
  type RulePreviewAsk,
} from "../automation-rules-model.ts";
import { TryAgain } from "../shell/States.tsx";
import { Warning } from "./RuleFields.tsx";

/**
 * What the rule on screen would have matched. `key` is null unless the answer
 * shown is for exactly this event, these conditions and these actions.
 */
export function useRulePreview({
  api,
  site,
  ask,
  waiting,
  onRefusal,
}: {
  api: AutomationRulesApi;
  site: string;
  /** Null while part of it is missing. */
  ask: RulePreviewAsk | null;
  /** While words are typed, or with no connection. */
  waiting: boolean;
  /** Told of every answer that wasn't a preview. */
  onRefusal: (refusal: RulesRefused) => void;
}) {
  const refusal = useRef(onRefusal);
  refusal.current = onRefusal;
  const wanted = ask && JSON.stringify(ask);
  const [shown, setShown] = useState<{
    wanted: string;
    view: RulePreviewView;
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
      .preview(site, JSON.parse(wanted) as RulePreviewAsk, request.signal)
      .then((answer) => {
        if (request.signal.aborted) return;
        if (answer.ok) setShown({ wanted, view: answer.value });
        else {
          setFailed(wanted);
          refusal.current(answer.error);
        }
      });
    return () => request.abort();
  }, [api, site, wanted, waiting, answered, broke, round]);

  return {
    /** The last answer, kept while the next is worked out. */
    view: shown?.view ?? null,
    key: answered && !waiting ? shown.view.key : null,
    failed: broke,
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
  const texts =
    view && !failed && !missing ? previewTexts(view, timeZone, draft) : null;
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
      <div className="automation-outcome" role="status">
        <p className="automation-answer">
          {failed
            ? t("web.automationRules.preview.failed")
            : (texts?.answer ?? t("web.automationRules.preview.waits"))}
        </p>
        {texts?.tooOften ? <Warning text={texts.tooOften} /> : null}
      </div>
      {progress ? <p className="automation-quiet">{progress}</p> : null}
      {failed ? <TryAgain onClick={again} disabled={!online} /> : null}
      {texts ? (
        <>
          {texts.raised ? <p>{texts.raised}</p> : null}
          {texts.suggested ? <p>{texts.suggested}</p> : null}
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
            {t("web.automationRules.preview.judgedOnly")}
          </p>
        </>
      ) : null}
    </section>
  );
}
