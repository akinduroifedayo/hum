import { t } from "@hum/i18n/web";
import {
  type CloseOutValues,
  type DraftEdits,
  type CloseOutValueField as Field,
  failedComponentLabel,
  proposalFieldLabels,
} from "@hum/session";
import { Fragment, type ReactNode } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { keepArrowKeys, Radio, RadioGroup } from "@/radio.tsx";
import { authCopy } from "../auth-copy.ts";
import { closeOutCopy as words } from "../close-out-copy.ts";
import type { CloseOutDraft } from "../close-out-model.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  choose,
  duplicates,
  omissions,
  outstanding,
  type Press,
  type Review,
  reviewFields,
} from "./close-out-choices.ts";

const label = (key: Field) =>
  key === "component"
    ? failedComponentLabel()
    : key === "note"
      ? words.note
      : proposalFieldLabels[key];
const list = (items: string[]) =>
  items.length < 2
    ? items.join("")
    : t("web.close-out-copy.listOf", {
        join: items.slice(0, -1).join(", "),
        at: items.at(-1) ?? "",
      });
export function dismissHelp(removed: (keyof DraftEdits)[], kept: Field[]) {
  const names = list(kept.map(label));
  return removed.length
    ? t("web.guestChoice.dismiss", {
        removed: list(removed.map((k) => proposalFieldLabels[k])),
        kept: names,
      })
    : t("web.guestChoice.dismissEmpty", { kept: names });
}
function focus(id: string) {
  const node = document.getElementById(id);
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: "center" });
}

// Keep the input at the same keyed React path when comparison appears.
// The inactive wrappers generate no boxes, and with nothing to choose this is
// a plain named group: no radio role, and arrow keys stay with the input.
export function plainChoice(key: Field, children: ReactNode) {
  return (
    <RadioGroup
      aria-label={label(key)}
      className="co-choice-plain"
      render={({ ref, className, children }) => (
        // biome-ignore lint/a11y/useSemanticElements: React Aria needs the element it would draw
        <div
          ref={ref}
          role="group"
          className={className}
          aria-label={label(key)}
        >
          {children}
        </div>
      )}
    >
      <div key="columns">
        <div key="mine">
          <div key="control">
            <Fragment key="input">{children}</Fragment>
          </div>
        </div>
      </div>
    </RadioGroup>
  );
}

export function checkedMessage(press: Press, noteOnly?: boolean) {
  if (press === "complete") return t("web.guestChoice.partial");
  if (press === "confirm_draft")
    return noteOnly
      ? t("web.guestChoice.confirmPartial")
      : t("web.guestChoice.somePartial");
  return words.savedForLater;
}

function message(review: Review, single: boolean, unsent: boolean) {
  const a = review.action;
  if (review.check)
    return [
      review.lostDraft
        ? authCopy.serverErrorTitle
        : t("web.guestChoice.unanswered"),
      t("web.guestChoice.checkBody"),
    ];
  if (!a || review.unanswered) {
    const title = single
      ? t("web.guestChoice.passive")
      : t("web.guestChoice.changedFields");
    if (!a)
      return [
        title,
        unsent ? t("web.guestChoice.unsent") : t("web.guestChoice.beforeSave"),
      ];
    return [
      title,
      a.press === "complete"
        ? t("web.guestChoice.retryComplete")
        : a.press === "confirm_draft"
          ? t("web.guestChoice.retryConfirm")
          : t("web.guestChoice.retrySave"),
    ];
  }
  if (a.press === "complete")
    return a.partial
      ? [checkedMessage(a.press), t("web.guestChoice.partialBody")]
      : [
          t("web.guestChoice.complete"),
          single
            ? t("web.guestChoice.completeOne")
            : t("web.guestChoice.completeBody"),
        ];
  if (a.press === "confirm_draft")
    return a.partial
      ? [
          checkedMessage(a.press, a.noteOnly),
          single
            ? t("web.guestChoice.confirmPartialOne")
            : t("web.guestChoice.confirmPartialBody"),
        ]
      : [
          t("web.guestChoice.confirm"),
          single
            ? t("web.guestChoice.confirmOne")
            : t("web.guestChoice.confirmBody"),
        ];
  return [
    t("web.guestChoice.save"),
    single ? t("web.guestChoice.saveOne") : t("web.guestChoice.saveBody"),
  ];
}

export function choiceControls(
  review: Review,
  draft: CloseOutDraft,
  saved: CloseOutValues,
  base: string,
  busy: boolean,
  update: (next: Review) => void,
  check: () => void,
  canCheck: boolean,
  hasProposal: boolean,
  canSave: boolean,
  unsent: boolean,
) {
  const keys = reviewFields(review);
  const missing = outstanding(review, draft);
  const repeated = duplicates(draft);
  const omitted = omissions(saved.parts_used, draft);
  // The warning belongs beside the press that went unanswered.
  const press =
    (review.lostDraft
      ? review.lostDraft.press === "dismiss_draft"
      : review.action?.press === "confirm_draft") && hasProposal
      ? "confirm_draft"
      : !canSave || review.action?.press === "complete"
        ? "complete"
        : "save";
  const action =
    press === "confirm_draft"
      ? words.draft.confirmAll
      : press === "complete"
        ? words.complete
        : words.saveForLater;
  const summaryId = `${base}-review`;
  // Apart on purpose: an unresolved check holds every write, a choice not
  // made yet only Save for later, Complete and Confirm all.
  const unresolvedCheck = review.check;
  const incompleteChoices = missing.length > 0;
  const locked = unresolvedCheck || incompleteChoices;
  const chosen = keys.some((k) => review.fields[k]?.choice);
  const instruction = review.check
    ? t("web.guestChoice.first")
    : missing.length === 1 && missing[0]
      ? t("web.guestChoice.chooseOne", { field: label(missing[0]) })
      : t("web.guestChoice.choose", { count: missing.length });
  const state = (key: Field) => {
    const field = review.fields[key];
    if (missing.includes(key))
      return field?.again
        ? t("web.guestChoice.againStatus")
        : t("web.guestChoice.pending");
    if (field?.choice === "saved") return t("web.guestChoice.saved");
    if (key !== "parts_used") return t("web.guestChoice.mine");
    return repeated.length === 1 && repeated[0]?.rows.length === 2
      ? t("web.guestChoice.both", { name: repeated[0].name })
      : t("web.guestChoice.list");
  };
  const [title, body] = message(review, keys.length === 1, unsent);
  const progress =
    missing.length === 0
      ? keys.length === 1
        ? t("web.guestChoice.chosen")
        : t("web.guestChoice.all", { count: keys.length })
      : missing.length === 1
        ? t("web.guestChoice.oneLeft")
        : t("web.guestChoice.remaining", { count: missing.length });
  const hint = !locked
    ? null
    : review.check
      ? instruction
      : t("web.guestChoice.instruction", { instruction });
  const summary = (
    <div
      className="co-choice-summary"
      data-component={review.fields.component ? true : undefined}
      id={summaryId}
      tabIndex={-1}
      role={locked ? "alert" : "status"}
    >
      <strong className="co-choice-line">
        <Icon id={locked ? "warning" : "check-circle"} size={18} />
        {!review.check && chosen ? progress : title}
      </strong>
      {review.check || !chosen ? <p>{body}</p> : null}
      {review.check ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!canCheck || busy}
          id={`${base}-check`}
          onClick={check}
        >
          {t("web.guestChoice.check")}
        </button>
      ) : (
        keys.map((k) => (
          <div className="co-choice-jump" key={k}>
            <button
              type="button"
              className="co-goto"
              onClick={() => focus(`${base}-choice-${k}`)}
            >
              {words.goTo(label(k))}
            </button>
            <span
              className={
                review.fields[k]?.again ? "co-choice-again" : undefined
              }
            >
              {state(k)}
            </span>
          </div>
        ))
      )}
      {hint && !review.check && press !== "confirm_draft" ? (
        <p className="co-choice-instruction">{hint}</p>
      ) : null}
    </div>
  );
  const field = (key: Field, children: ReactNode) => {
    const item = review.fields[key];
    if (!item) return plainChoice(key, children);
    const parts = key === "parts_used";
    const unresolved = missing.includes(key);
    const radio = (side: "saved" | "mine", text: string) => (
      <Radio className="co-choice-label" data-field={key} value={side}>
        {text}
      </Radio>
    );
    const savedValue =
      key === "note"
        ? saved.note
        : key === "parts_used"
          ? null
          : saved[key]?.text;
    return (
      <RadioGroup
        className="co-choice"
        optionsClassName="co-choice-options"
        id={`${base}-choice-${key}`}
        aria-label={label(key)}
        name={`${base}-keep-${key}`}
        value={item.choice ?? null}
        isDisabled={busy || review.check}
        onChange={(side) =>
          update(choose(review, key, side as "saved" | "mine"))
        }
        // Links and Hum move the focus here. The answer's own controls sit
        // inside, so only a radio's arrow keys may move the choice.
        // While a check is due, each radio says it's off. The group mustn't:
        // that would cover the answer, which stays open.
        render={({ "aria-disabled": _, ...props }) => (
          <div
            {...props}
            role="radiogroup"
            tabIndex={-1}
            onKeyDown={(event) =>
              (event.target as HTMLInputElement).type === "radio" &&
              props.onKeyDown?.(event)
            }
          />
        )}
      >
        <strong
          className={unresolved ? "co-choice-line" : "co-choice-line co-chosen"}
        >
          <Icon id={unresolved ? "warning" : "check-circle"} size={16} />
          {!unresolved
            ? t("web.guestChoice.keeping", { choice: state(key) })
            : item.choice === "mine"
              ? t("web.guestChoice.verify")
              : item.again
                ? t("web.guestChoice.changedAgain")
                : t("web.guestChoice.changed")}
        </strong>
        <div
          key="columns"
          className={parts ? "co-choice-stack" : "co-choice-columns"}
        >
          <div>
            {radio("saved", t("web.guestChoice.current"))}
            <div key="control" className="co-choice-indent">
              {parts ? (
                saved.parts_used?.length ? (
                  saved.parts_used.map((p, i) => (
                    <div key={i}>{words.partLine(p.name, p.quantity)}</div>
                  ))
                ) : saved.parts_used ? (
                  words.noPartsUsed
                ) : (
                  t("web.guestChoice.empty")
                )
              ) : (
                <div
                  className={
                    savedValue
                      ? "co-choice-value"
                      : "co-choice-value co-choice-empty"
                  }
                >
                  {savedValue ||
                    (key === "note"
                      ? t("web.guestChoice.cleared")
                      : t("web.guestChoice.empty"))}
                </div>
              )}
            </div>
          </div>
          <div key="mine">
            {radio(
              "mine",
              parts
                ? draft.noParts
                  ? t("web.guestChoice.none")
                  : t("web.guestChoice.thisList")
                : t("web.guestChoice.yours"),
            )}
            <div key="control" className="co-choice-indent co-choice-edit">
              {parts ? (
                <p className="co-choice-replace">
                  {draft.noParts
                    ? t("web.guestChoice.replaceNone")
                    : t("web.guestChoice.replace")}
                </p>
              ) : null}
              {parts && omitted.length ? (
                <div>
                  <strong>
                    {draft.noParts
                      ? t("web.guestChoice.omissionsNone")
                      : t("web.guestChoice.omissions")}
                  </strong>
                  {omitted.map((p, i) => (
                    <div key={i}>{words.partLine(p.name, p.quantity)}</div>
                  ))}
                </div>
              ) : null}
              {key === "note" && !draft.note ? (
                <p>{t("web.guestChoice.youCleared")}</p>
              ) : null}
              <Fragment key="input">{children}</Fragment>
              {key === "note" ? (
                <p className="co-choice-combine">
                  {t("web.guestChoice.combine")}
                </p>
              ) : null}
              {parts
                ? repeated.map(({ name, rows, id }) => (
                    <div className="co-choice-repeat" key={id}>
                      <strong>
                        {rows.length === 2
                          ? t("web.guestChoice.twice", { name })
                          : t("web.guestChoice.many", {
                              name,
                              count: rows.length,
                            })}
                      </strong>
                      <p>{t("web.guestChoice.remove")}</p>
                      <Checkbox
                        className="co-choice-label"
                        isDisabled={
                          busy || review.check || item.choice === "saved"
                        }
                        isSelected={review.consent.includes(id)}
                        onChange={(on) =>
                          update({
                            ...review,
                            consent: on
                              ? [...review.consent, id]
                              : review.consent.filter((k) => k !== id),
                          })
                        }
                      >
                        {rows.length === 2
                          ? t("web.guestChoice.right", {
                              quantities: list(rows),
                            })
                          : t("web.guestChoice.allRight", {
                              quantities: list(rows),
                            })}
                      </Checkbox>
                    </div>
                  ))
                : null}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="co-goto"
          onKeyDown={keepArrowKeys}
          onClick={() => focus(locked ? summaryId : `${base}-${press}`)}
        >
          {t("web.guestChoice.back", { action })}
        </button>
      </RadioGroup>
    );
  };
  return {
    field,
    summary,
    locked,
    inProposal: press === "confirm_draft",
    proposalInstruction:
      review.check || press === "confirm_draft" ? hint : null,
    link: locked ? (
      <button
        type="button"
        className="co-goto co-choice-link"
        onClick={() => focus(summaryId)}
      >
        {instruction}
      </button>
    ) : null,
  };
}
