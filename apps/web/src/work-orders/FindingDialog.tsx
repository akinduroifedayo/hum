import {
  creditedWords,
  type FindingResponseInput,
  findingAnswerProblem,
  type WorkOrder,
  findingWords as words,
} from "@hum/session";
import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import { workOrdersCopy } from "../work-orders-copy.ts";
import {
  type AnswerNow,
  answerStanding,
  type SentAnswer,
  sendAs,
} from "./finding-answer.ts";

type Work = Pick<WorkOrder, "id" | "code" | "title" | "title_by">;

/** Why an answer wasn't taken, as the person reads it. */
export interface AnswerProblem {
  text: string;
  /** No reply came, so Hum may have saved it. */
  lost?: boolean;
  /** The work order chosen can't be linked any more. */
  workGone?: boolean;
}

/**
 * The two answers to a finding beside `Raise a follow-up` (#1701; DESIGN
 * "Checklists (#148)"): link work that exists, or say why a failed step needs
 * none. The web never queues, so with no connection what was chosen or typed
 * stays and Save waits. Nothing here drops it before it is saved or the
 * person cancels.
 */
export function FindingDialog({
  kind,
  number,
  work,
  online,
  mayAnswer,
  now,
  answered,
  onSend,
  onSaved,
  onClose,
}: {
  kind: FindingResponseInput["kind"];
  number: number;
  /** What it can be linked to, nearest first. */
  work: readonly Work[];
  online: boolean;
  mayAnswer: boolean;
  /** What answers the finding, as Hum last said. */
  now: AnswerNow;
  /** Something does, by the checklist or the page's newer list. */
  answered: boolean;
  /** Null once saved, which closes the dialog. */
  onSend: (
    input: FindingResponseInput & { id: string },
  ) => Promise<AnswerProblem | null>;
  /** Hum has this dialog's answer, though its reply never came. */
  onSaved: () => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<Work | null>(null);
  const [refusedWork, setRefusedWork] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AnswerProblem | null>(null);
  const [sent, setSent] = useState<readonly SentAnswer[]>([]);
  const cancel = useRef<HTMLButtonElement>(null);
  const links = kind === "link";
  const input = links
    ? ({ kind, linked_work_order_id: chosen?.id ?? null } as const)
    : ({ kind, reason } as const);
  const blank = findingAnswerProblem(input);
  const listed = work.some((w) => w.id === chosen?.id);
  const gone =
    links && chosen !== null && (!listed || refusedWork === chosen.id);
  const error =
    gone && chosen
      ? words.workGone(chosen.code ?? chosen.title)
      : tried
        ? blank
        : null;
  const nothing = links && work.length === 0 && chosen === null;
  const options = chosen && !listed ? [chosen, ...work] : work;
  const standing = answerStanding(now, { sent, input, mayAnswer, answered });
  const over = standing !== "open" && standing !== "saved";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (blank || gone || busy || !online || standing !== "open") return;
    const next = sendAs(sent, input, () => crypto.randomUUID());
    setSent(next.sent);
    setBusy(true);
    setProblem(null);
    const refused = await onSend({
      ...(input as FindingResponseInput),
      id: next.id,
    });
    setBusy(false);
    setProblem(refused);
    if (refused?.workGone) setRefusedWork(chosen?.id ?? null);
  };

  // The checklist can show the answer before, or without, its reply.
  const saved = standing === "saved" && !busy;
  useEffect(() => {
    if (saved) onSaved();
  }, [saved, onSaved]);

  // Save can't be pressed any more, so focus on it would fall to the page.
  useLayoutEffect(() => {
    if (!over || busy) return;
    const { activeElement: on, body } = document;
    if (on === null || on === body || on.matches(":disabled, [type=submit]"))
      cancel.current?.focus();
  }, [over, busy]);

  const stands = {
    open: null,
    saved: null,
    earlier: words.earlierSaved,
    decided: words.refused.checklist_finding_decided,
    linked: words.refused.checklist_finding_linked,
    not_yours: words.mayNotAnswer,
  }[standing];

  return (
    <Modal
      width={480}
      title={links ? words.linkTitle(number) : words.noActionTitle(number)}
      intro={links ? words.linkIntro : words.noActionIntro}
      busy={busy}
      onClose={onClose}
      onSubmit={(event) => void submit(event)}
      body={
        nothing ? (
          <p>{words.noWork}</p>
        ) : links ? (
          <RecordPicker
            label={words.work}
            placeholder={workOrdersCopy.findWork}
            options={options.map((w) => ({
              id: w.id,
              code: w.code,
              name: creditedWords(w.title, w.title_by),
            }))}
            value={chosen?.id ?? null}
            disabled={busy}
            error={error ?? undefined}
            onChange={(id) => {
              setChosen(options.find((w) => w.id === id) ?? null);
              setRefusedWork(null);
              if (!problem?.lost) setProblem(null);
            }}
          />
        ) : (
          <Row label={words.reason} error={error}>
            {(control) => (
              <textarea
                {...control}
                className="hum-input at-input asset-reason"
                value={reason}
                required
                disabled={busy}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Row>
        )
      }
      note={
        stands ??
        (problem && (problem.lost || (online && !gone))
          ? problem.text
          : online
            ? ""
            : workOrdersCopy.noConnectionNote)
      }
      actions={
        <>
          <Secondary
            ref={cancel}
            busy={busy}
            label={workOrdersCopy.cancel}
            onClick={onClose}
          />
          {nothing ? null : (
            <Primary
              busy={busy}
              online={online}
              disabled={over}
              label={links ? words.link : words.saveReason}
              busyLabel={workOrdersCopy.saving}
            />
          )}
        </>
      }
    />
  );
}
