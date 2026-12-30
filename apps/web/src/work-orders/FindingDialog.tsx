import {
  creditedWords,
  type FindingResponseInput,
  findingAnswerProblem,
  type WorkOrder,
  findingWords as words,
} from "@hum/session";
import { type FormEvent, useRef, useState } from "react";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import { workOrdersCopy } from "../work-orders-copy.ts";

/**
 * The two answers to a finding beside `Raise a follow-up` (#1701; DESIGN
 * "Checklists (#148)"): link work that exists, or say why a failed step needs
 * none. The web never queues, so with no connection what was chosen or typed
 * stays and Save waits.
 */
export function FindingDialog({
  kind,
  number,
  work,
  online,
  answeredBy,
  onSend,
  onClose,
}: {
  kind: FindingResponseInput["kind"];
  number: number;
  /** What it can be linked to, nearest first. */
  work: readonly Pick<WorkOrder, "id" | "code" | "title" | "title_by">[];
  online: boolean;
  /** How someone else answered it while this was open, or null. */
  answeredBy: "checklist_finding_linked" | "checklist_finding_decided" | null;
  /** Null once saved; otherwise why Hum refused it. */
  onSend: (
    input: FindingResponseInput & { id: string },
  ) => Promise<string | null>;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // One id for one answer: a try whose reply was lost lands once, and a
  // changed answer is a new one.
  const sent = useRef({ answer: "", id: "" });
  const links = kind === "link";
  const input = links
    ? ({ kind, linked_work_order_id: chosen } as const)
    : ({ kind, reason } as const);
  const blank = findingAnswerProblem(input);
  const error = tried ? blank : null;
  const nothing = links && work.length === 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (blank || busy || !online || answeredBy) return;
    const answer = JSON.stringify(input);
    if (sent.current.answer !== answer)
      sent.current = { answer, id: crypto.randomUUID() };
    setBusy(true);
    setProblem(null);
    const refused = await onSend({
      ...(input as FindingResponseInput),
      id: sent.current.id,
    });
    setBusy(false);
    setProblem(refused);
  };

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
            options={work.map((w) => ({
              id: w.id,
              code: w.code,
              name: creditedWords(w.title, w.title_by),
            }))}
            value={chosen}
            disabled={busy}
            error={error ?? undefined}
            onChange={(id) => {
              setChosen(id);
              setProblem(null);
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
        problem ??
        (answeredBy
          ? words.refused[answeredBy]
          : online
            ? ""
            : workOrdersCopy.noConnectionNote)
      }
      actions={
        <>
          <Secondary
            busy={busy}
            label={workOrdersCopy.cancel}
            onClick={onClose}
          />
          {nothing ? null : (
            <Primary
              busy={busy}
              online={online}
              disabled={answeredBy !== null}
              label={links ? words.link : words.saveReason}
              busyLabel={workOrdersCopy.saving}
            />
          )}
        </>
      }
    />
  );
}
