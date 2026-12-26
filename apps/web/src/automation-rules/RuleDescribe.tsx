import { t } from "@hum/i18n/web";
import { MAX_RULE_REQUEST } from "@hum/session";
import { type RefObject, useId } from "react";
import { Modal, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import {
  ruleDraftSends,
  wordsProblem,
} from "../automation-rule-draft-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { describedBy } from "./RuleFields.tsx";

/** `Say what should happen`: the box a rule is drafted from (#1505). */
export function RuleDescribe({
  words,
  field,
  drafting,
  waits,
  can,
  said,
  open,
  left,
  onWords,
  onDraft,
}: {
  words: string;
  field: RefObject<HTMLTextAreaElement | null>;
  drafting: boolean;
  /** Why a draft on screen has to be decided first, or null without one. */
  waits: string | null;
  /** The words can be sent now. */
  can: boolean;
  /** What came of the last press, read out as it changes. */
  said: { text: string; ai: boolean } | null;
  /** What the draft left open in the words themselves, and what it leaves out. */
  open: readonly string[];
  left: readonly string[];
  onWords: (words: string) => void;
  onDraft: () => void;
}) {
  const id = useId();
  const problem = wordsProblem(words);
  return (
    <section
      className="form-panel automation-describe"
      aria-label={t("web.ruleDraft.describe")}
    >
      <Row
        label={t("web.ruleDraft.say")}
        error={problem}
        help={`${ruleDraftSends()} ${t("web.ruleDraft.limit", { max: MAX_RULE_REQUEST.toLocaleString("en") })}`}
      >
        {(control) => (
          <textarea
            {...control}
            aria-describedby={describedBy(
              control["aria-describedby"],
              open.length > 0 && `${id}-open`,
            )}
            ref={field}
            className="hum-input"
            rows={3}
            value={words}
            readOnly={drafting}
            onChange={(event) => onWords(event.target.value)}
          />
        )}
      </Row>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-busy={drafting || undefined}
        aria-disabled={drafting || !can || undefined}
        aria-describedby={describedBy(
          waits && `${id}-waits`,
          said && `${id}-said`,
        )}
        // With a draft it stays in reach, so its reason can be read there.
        disabled={!drafting && !waits && (problem !== null || !words.trim())}
        onClick={onDraft}
      >
        <Icon id="sparkles" size={14} />
        {drafting ? t("web.ruleDraft.drafting") : t("web.ruleDraft.draftIt")}
      </button>
      {waits ? (
        <p id={`${id}-waits`} className="at-help">
          {waits}
        </p>
      ) : null}
      <div role="status" className="automation-said">
        {said ? (
          <p id={`${id}-said`}>
            <Icon id={said.ai ? "sparkles" : "info"} size={16} />
            {said.text}
          </p>
        ) : null}
        {open.length > 0 ? (
          <div id={`${id}-open`}>
            {open.map((text) => (
              <p key={text} className="at-help">
                {text}
              </p>
            ))}
          </div>
        ) : null}
        {left.map((text) => (
          <p key={text}>
            <Icon id="info" size={16} />
            {text}
          </p>
        ))}
      </div>
    </section>
  );
}

/** Asks before a draft takes the place of what the person entered. */
export function ReplaceDialog({
  onKeep,
  onReplace,
}: {
  onKeep: () => void;
  onReplace: () => void;
}) {
  return (
    <Modal
      width={480}
      className="at-confirm-sheet"
      title={t("web.ruleDraft.replaceTitle")}
      intro={t("web.ruleDraft.replaceHelp")}
      busy={false}
      onClose={onKeep}
      onSubmit={(event) => {
        event.preventDefault();
        onReplace();
      }}
      body={null}
      note={null}
      actions={
        <>
          <Secondary
            busy={false}
            label={t("web.ruleDraft.replaceKeep")}
            onClick={onKeep}
          />
          <button type="submit" className="hum-btn hum-btn--primary">
            {t("web.ruleDraft.draftIt")}
          </button>
        </>
      }
    />
  );
}
