import { t } from "@hum/i18n/web";
import type { RaisedByRule as Raised } from "@hum/session";
import { useLayoutEffect, useRef, useState } from "react";
import { placeLink, placeOfLink } from "../activity-return-dom.ts";
import type { RecordActivityState } from "../audit/RecordActivity.tsx";
import { MATCHES_SHOWN, raisedTexts } from "./raised-by-rule.ts";

/** The rule that raised a work order, the reading that started it, and its matches since. */
export function RaisedByRule({
  raised,
  activity,
  timeZone,
}: {
  raised: Raised;
  /** Leads to the rules and back again (#768). */
  activity: RecordActivityState | null;
  timeZone: string;
}) {
  const [all, setAll] = useState(false);
  const name = useRef<HTMLButtonElement>(null);
  const texts = raisedTexts(raised, timeZone, new Date());
  const returning = activity?.returning;
  useLayoutEffect(() => {
    if (!name.current || returning?.anchor.kind !== "raised") return;
    placeLink(name.current, returning.offset);
    activity?.onReturned(returning.id);
  });
  const open = activity?.onOpenRules;
  return (
    <div className="wo-raised">
      <p>
        {texts.before}
        {open ? (
          <button
            ref={name}
            type="button"
            className="rule-way-in"
            aria-label={t("web.automationRules.wayIn", { rule: texts.rule })}
            onClick={({ currentTarget }) =>
              open({
                kind: activity.kind,
                anchor: { kind: "raised" },
                ...placeOfLink(currentTarget),
              })
            }
          >
            <span>{texts.rule}</span>
          </button>
        ) : (
          texts.rule
        )}
        {texts.after}
      </p>
      {texts.reading ? <p>{texts.reading}</p> : null}
      {texts.spoken ? (
        <ol aria-label={texts.spoken}>
          {(all ? texts.again : texts.again.slice(0, MATCHES_SHOWN)).map(
            ({ id, text }) => (
              <li key={id}>{text}</li>
            ),
          )}
        </ol>
      ) : null}
      {all && texts.newest ? <p>{texts.newest}</p> : null}
      {texts.again.length > MATCHES_SHOWN ? (
        <button
          type="button"
          className="wo-link"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? t("web.automationRules.preview.showFewer")
            : t("web.automationRules.preview.showAll", { count: raised.again })}
        </button>
      ) : null}
    </div>
  );
}
