import { t } from "@hum/i18n/web";
import type { RulePreviewView } from "@hum/session";
import { useEffect, useRef, useState } from "react";
import type { DraftPreview } from "../automation-rule-draft-model.ts";
import type {
  AutomationRulesApi,
  DraftRefused,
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

/** As long as Hum counts a preview as current when a draft is confirmed. */
const PREVIEW_LIFE_MS = 60 * 60 * 1000;

/**
 * What the rule on screen would have matched and called. `key` is null unless the answer
 * shown is for exactly this event, these conditions and these actions.
 */
export function useRulePreview({
  api,
  site,
  ask,
  waiting,
  drafted = false,
  held = false,
  onRefusal,
}: {
  api: AutomationRulesApi;
  site: string;
  /** Null while part of it is missing. */
  ask: RulePreviewAsk | null;
  /** While words are typed, or with no connection. */
  waiting: boolean;
  /** For a draft, which only ever has a current answer beside it. */
  drafted?: boolean;
  /** While a draft misses a choice. Once it doesn't, the preview runs anew. */
  held?: boolean;
  /** Told of every answer that wasn't a preview. */
  onRefusal: (refusal: DraftRefused) => void;
}) {
  const refusal = useRef(onRefusal);
  refusal.current = onRefusal;
  const wanted = ask && JSON.stringify(ask);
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
    if (!wanted || waiting || held || answered || broke) return;
    const request = new AbortController();
    void api
      .preview(site, JSON.parse(wanted) as RulePreviewAsk, request.signal)
      .then((answer) => {
        if (request.signal.aborted) return;
        if (answer.ok) setShown({ wanted, view: answer.value, at: Date.now() });
        else {
          setFailed(wanted);
          refusal.current(answer.error);
        }
      });
    return () => request.abort();
  }, [api, site, wanted, waiting, held, answered, broke, round]);
  useEffect(() => {
    if (!held) return;
    setShown(null);
    setFailed(null);
  }, [held]);
  // A draft's answer is dropped, and asked for again, once Hum wouldn't take it.
  useEffect(() => {
    if (!drafted || !shown) return;
    const check = () => {
      if (Date.now() - shown.at > PREVIEW_LIFE_MS) setShown(null);
    };
    const timer = setTimeout(
      check,
      Math.max(0, shown.at + PREVIEW_LIFE_MS + 1 - Date.now()),
    );
    // A computer that slept runs the timer late.
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [drafted, shown]);

  return {
    /** The last answer, kept while the next is worked out. */
    view: shown?.view ?? null,
    key: answered && !waiting && !held ? shown.view.key : null,
    /** Whether that answer is for exactly the rule on screen. */
    current: answered,
    failed: broke,
    /** Whether the answer shown is older than Hum takes with a draft. */
    old: () => shown !== null && Date.now() - shown.at > PREVIEW_LIFE_MS,
    /** An answer that came with a draft, so it isn't asked for again. */
    seed: (of: RulePreviewAsk | null, view: RulePreviewView | null) => {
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
  drafted,
  missing,
  online,
  timeZone,
}: {
  preview: ReturnType<typeof useRulePreview>;
  draft: RuleDraft;
  /** What it says beside a draft; null for a rule built by hand or saved. */
  drafted: DraftPreview | null;
  missing: string | null;
  online: boolean;
  timeZone: string;
}) {
  const [all, setAll] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const shows = drafted
    ? drafted.kind === "answer"
    : view && !failed && !missing;
  const texts = view && shows ? previewTexts(view, timeZone, draft) : null;
  const matches = texts && view ? view.matches : [];
  const progress =
    missing ??
    (online
      ? working
        ? t("web.automationRules.preview.working")
        : null
      : t("web.automationRules.preview.offline"));
  const lines = drafted?.lines ?? (progress ? [progress] : []);
  return (
    <section
      ref={panel}
      tabIndex={drafted ? -1 : undefined}
      className="automation-preview"
      aria-label={t("web.automationRules.preview")}
      aria-busy={(drafted ? drafted.kind === "working" : working) || undefined}
    >
      <h2>{t("web.automationRules.preview")}</h2>
      <div className="automation-outcome" role="status">
        <p className="automation-answer">
          {drafted?.answer ??
            (failed
              ? t("web.automationRules.preview.failed")
              : (texts?.answer ?? t("web.automationRules.preview.waits")))}
        </p>
        {texts?.tooOften ? <Warning text={texts.tooOften} /> : null}
      </div>
      {lines.map((line) => (
        <p key={line} className="automation-quiet">
          {line}
        </p>
      ))}
      {(drafted ? drafted.kind === "failed" : failed) ? (
        <TryAgain
          onClick={() => {
            // The button goes while it is worked out, so the panel takes focus.
            if (drafted) panel.current?.focus();
            again();
          }}
          disabled={!online}
        />
      ) : null}
      {texts ? (
        <>
          {texts.raised ? <p>{texts.raised}</p> : null}
          {texts.suggested ? <p>{texts.suggested}</p> : null}
          {texts.calls.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {texts.days ? <p>{texts.days}</p> : null}
          {matches.length > 0 ? (
            <ul>
              {(all ? matches : matches.slice(0, EXAMPLES)).map((match) => (
                <li key={match.event_id}>
                  {exampleText(match, draft, timeZone, view?.calls)}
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
