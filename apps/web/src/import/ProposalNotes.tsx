import { t } from "@hum/i18n/web";
import type { ImportSystemHint } from "@hum/session";
import { aiCopy } from "../ai-copy.ts";
import { importFileProblem } from "../import-copy.ts";
import type { Draft } from "../import-model.ts";
import { type Disclosure, sentHeadings } from "../import-proposals-model.ts";
import { sentDates } from "../import-review-model.ts";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { ImportNote } from "./ImportParts.tsx";
import type { Proposals } from "./useProposals.ts";
import type { Review } from "./useReview.ts";

/** Before any file is chosen: what goes to the AI, in the words AI settings uses. */
export function SentToAi({
  disclosed,
  onAi,
}: {
  disclosed: Disclosure;
  onAi: (() => void) | undefined;
}) {
  return (
    <section className="form-panel">
      <h2>{aiCopy.dataSent(disclosed.provider)}</h2>
      <p>{disclosed.sends}</p>
      <p>{aiCopy.noTraining}</p>
      <p>{t("web.import.ai.sentTo")}</p>
      {onAi ? (
        <button type="button" className="ai-text-button" onClick={onAi}>
          {t("web.import.ai.settings")}
        </button>
      ) : null}
    </section>
  );
}

/** The AI's own words: plain text that can't turn the line around it. */
export function AiReason({ children }: { children: string }) {
  return (
    <p className="import-ai-reason">
      <AiMark>{t("web.import.ai.mark")}</AiMark> <bdi>{children}</bdi>
    </p>
  );
}

/** Which system the file may come from. It sets nothing. */
export function SystemHint({ hint }: { hint: ImportSystemHint | null }) {
  if (!hint) return null;
  return (
    <div>
      <p>{t("web.import.ai.system", { name: hint.name })}</p>
      <AiReason>{hint.reason}</AiReason>
    </div>
  );
}

/** One line about asking the AI, with `Try again` where asking again can help. */
export function ProposalStatus({ proposals }: { proposals: Proposals }) {
  const { state, provider, again } = proposals;
  if (!state || state.is === "answered") return null;
  if (state.is === "waiting")
    return (
      <p className="import-ai-waiting" role="status">
        {t("web.import.ai.waiting", { provider })}
      </p>
    );
  const [title, body] =
    state.is === "file"
      ? [t("web.import.ai.changedTitle"), importFileProblem(state.problem)]
      : state.is === "off"
        ? [t("web.import.ai.offTitle"), t("web.import.ai.offBody")]
        : state.is === "changed"
          ? [t("web.import.ai.changedTitle"), t("web.import.ai.changedBody")]
          : state.is === "misfit"
            ? [
                t("web.import.ai.misfitTitle"),
                t("web.import.ai.misfitBody", { provider }),
              ]
            : state.is === "down"
              ? [
                  t("web.import.ai.downTitle"),
                  t("web.import.ai.downBody", { provider }),
                ]
              : [
                  t("web.import.ai.changedTitle"),
                  state.is === "nothing"
                    ? t("web.import.ai.nothingBody", { provider })
                    : state.is === "saved"
                      ? t("web.import.ai.savedBody", { provider })
                      : t("web.import.ai.preparedBody", { provider }),
                ];
  return (
    <ImportNote
      title={title}
      actions={
        again ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={again}
          >
            {t("web.import.ai.again")}
          </button>
        ) : undefined
      }
    >
      {body}
    </ImportNote>
  );
}

/** The same line about asking which way round the dates are. */
export function DatesStatus({ review }: { review: Review }) {
  const { state, provider, again } = review;
  // With nothing to ask, the question by hand says it all.
  if (!state || state.is === "answered" || state.is === "nothing") return null;
  if (state.is === "waiting")
    return (
      <p className="import-ai-waiting" role="status">
        {t("web.import.ai.dates.waiting", { provider })}
      </p>
    );
  const [title, body] =
    state.is === "off"
      ? [t("web.import.ai.offTitle"), t("web.import.ai.dates.off")]
      : state.is === "down"
        ? [
            t("web.import.ai.downTitle"),
            t("web.import.ai.dates.down", { provider }),
          ]
        : state.is === "misfit"
          ? [
              t("web.import.ai.misfitTitle"),
              t("web.import.ai.dates.misfit", { provider }),
            ]
          : [
              t("web.import.ai.changedTitle"),
              state.is === "changed"
                ? t("web.import.ai.dates.changed")
                : t("web.import.ai.dates.unprepared", { provider }),
            ];
  return (
    <ImportNote
      title={title}
      actions={
        again ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={again}
          >
            {t("web.import.ai.again")}
          </button>
        ) : undefined
      }
    >
      {body}
    </ImportNote>
  );
}

/** On `Whole import`: which headings went to the AI. */
export function WhatWasSent({
  proposals: { set, provider, sends },
  review,
  drafts,
}: {
  proposals: Proposals;
  review: Review;
  drafts: readonly Draft[];
}) {
  const sent = sentHeadings(set, drafts, sentDates(review.set, drafts));
  if (!sent.length) return null;
  return (
    <section className="form-panel">
      <h2>{t("web.import.ai.sentTitle", { provider })}</h2>
      <p>{sends}</p>
      <ul className="import-list">
        {sent.map(({ file, headings }) => (
          <li key={file}>
            {t("web.import.ai.sentSheet", {
              file,
              headings: headings.join(", "),
            })}
          </li>
        ))}
      </ul>
      <p>{t("web.import.ai.sentBody")}</p>
    </section>
  );
}

/** What the last answer did, until the next one. */
export function LastAnswer({
  last,
  onUndo,
}: {
  last: string | null;
  onUndo: () => void;
}) {
  if (last === null) return null;
  return (
    <p className="import-ai-last">
      <span>{last}</span>{" "}
      <button type="button" className="ai-text-button" onClick={onUndo}>
        {t("web.import.ai.undo")}
      </button>
    </p>
  );
}

/** Proposals were shown, and importing now leaves no trace of what became of them. */
export function Unrecorded({ waiting }: { waiting: boolean }) {
  return (
    <ImportNote title={t("web.import.ai.unrecordedTitle")}>
      {t(
        waiting
          ? "web.import.ai.unrecordedWaiting"
          : "web.import.ai.unrecordedBody",
      )}
    </ImportNote>
  );
}
