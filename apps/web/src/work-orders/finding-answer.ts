import type { ChecklistFinding, FindingResponseInput } from "@hum/session";
import { useEffect, useRef } from "react";

/** What the open dialog holds: a link may not be chosen yet. */
export type AnswerDraft =
  | { kind: "link"; linked_work_order_id: string | null }
  | { kind: "no_action"; reason: string };

/** An answer this dialog sent, under the one id it is always sent with. */
export interface SentAnswer {
  id: string;
  answer: string;
}

/** What Hum last said answers the finding. */
export type AnswerNow = Pick<
  ChecklistFinding,
  "decision" | "work_order_id" | "answer_id"
>;

/** Hum trims a reason, so spaces around it make no other answer. */
const keyOf = (input: AnswerDraft) =>
  JSON.stringify([
    input.kind,
    input.kind === "link" ? input.linked_work_order_id : input.reason.trim(),
  ]);

/**
 * The id to send this answer with: the one it was sent with before, so a try
 * whose reply was lost lands once, or a new one for another answer.
 */
export function sendAs(
  sent: readonly SentAnswer[],
  input: AnswerDraft,
  makeId: () => string,
): { sent: SentAnswer[]; id: string } {
  const answer = keyOf(input);
  const before = sent.find((s) => s.answer === answer);
  if (before) return { sent: [...sent], id: before.id };
  const id = makeId();
  return { sent: [...sent, { id, answer }], id };
}

/**
 * How the finding stands for the open dialog: still to answer, saved by this
 * dialog, saved by it before the answer was changed, answered by someone
 * else, or no longer this person's to answer.
 */
export function answerStanding(
  now: AnswerNow,
  {
    sent,
    input,
    mayAnswer,
    answered = now.decision !== null || now.work_order_id !== null,
  }: {
    sent: readonly SentAnswer[];
    input: AnswerDraft;
    mayAnswer: boolean;
    /** From the page's work order list too, which can be newer. */
    answered?: boolean;
  },
): "open" | "saved" | "earlier" | "decided" | "linked" | "not_yours" {
  const mine = sent.find((s) => s.id === now.answer_id);
  if (mine) return mine.answer === keyOf(input) ? "saved" : "earlier";
  if (!mayAnswer) return "not_yours";
  if (!answered) return "open";
  return now.decision ? "decided" : "linked";
}

/**
 * Moves focus once a dialog opened for `open` has gone. React runs the
 * dialog's own return of focus first, as it unmounts, so this has the last
 * word without waiting for a frame.
 */
export function useFocusBack(
  open: string | null,
  focus: (last: string) => void,
) {
  const last = useRef<string | null>(null);
  const move = useRef(focus);
  move.current = focus;
  useEffect(() => {
    if (open === null && last.current !== null) move.current(last.current);
    last.current = open;
  }, [open]);
}
