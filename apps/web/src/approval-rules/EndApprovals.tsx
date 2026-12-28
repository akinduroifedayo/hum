import { t } from "@hum/i18n/web";
import { type ApprovalWaiting, estimatedCostText } from "@hum/session";
import { useState } from "react";
import { type Ending, endingWords } from "../approval-rules-model.ts";
import { Modal, Primary, Secondary } from "../asset-types/TypeDialogs.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { codeOf } from "../work-orders-model.ts";

const SHOWN = 3;

/** Asks before a switch or a removal ends approvals that wait, and lists their work. */
export function EndApprovals({
  ending,
  waiting,
  currency,
  busy,
  online,
  onClose,
  onEnd,
}: {
  ending: Ending;
  waiting: readonly ApprovalWaiting[];
  currency: string;
  busy: boolean;
  online: boolean;
  onClose: () => void;
  onEnd: () => void;
}) {
  const [all, setAll] = useState(false);
  const words = endingWords(ending, waiting);
  const more = waiting.length - SHOWN;
  return (
    <Modal
      width={480}
      className="at-confirm-sheet"
      title={words.title}
      intro={words.body}
      busy={busy}
      onClose={onClose}
      onSubmit={onEnd}
      body={
        <>
          <ul className="approval-ends">
            {(all ? waiting : waiting.slice(0, SHOWN)).map((work, index) => (
              <li
                key={work.id}
                // The row that opened the rest takes the focus its button had.
                ref={(row) => {
                  if (all && index === SHOWN) row?.focus();
                }}
                tabIndex={-1}
              >
                <span className="hum-tag-id">{codeOf(work)}</span>
                <span className="approval-ends-title">
                  {work.title} <WordsBy by={work.title_by} />
                </span>
                <span>
                  {work.estimated_cost === null
                    ? t("web.approvalRules.noEstimate")
                    : estimatedCostText(currency, work.estimated_cost)}
                </span>
              </li>
            ))}
          </ul>
          {more > 0 && !all ? (
            <button
              type="button"
              className="wo-link"
              onClick={() => setAll(true)}
            >
              {t("web.approvalRules.endsMore", { count: more })}
            </button>
          ) : null}
          <p className="approval-quiet approval-ends-keeps">{words.keeps}</p>
        </>
      }
      note={null}
      actions={
        <>
          <Secondary busy={busy} label={words.cancel} onClick={onClose} />
          <Primary
            busy={busy}
            online={online}
            destructive={ending.kind === "remove"}
            label={words.confirm}
            busyLabel={words.busy}
          />
        </>
      }
    />
  );
}
