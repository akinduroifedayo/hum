import { t } from "@hum/i18n/mobile";
import {
  creditedWords,
  type FindingResponseInput,
  findingAnswerProblem,
  findingWords as words,
} from "@hum/session";
import { useState } from "react";
import { FormSheet, OptionSheet } from "../asset-types/ui";
import { ChoiceField, Field, FieldGroup } from "../auth/ui";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import type { WorkOrderNode } from "./store.ts";

/**
 * The two answers to a finding beside `Raise a follow-up` (#1701; DESIGN
 * "Checklists (#148)"): link work that exists, or say why a failed step needs
 * none. Both are kept on the phone with or without signal.
 */
export function FindingSheet({
  kind,
  number,
  work,
  onSave,
  onClose,
}: {
  kind: FindingResponseInput["kind"];
  number: number;
  /** What it can be linked to, nearest first. */
  work: readonly WorkOrderNode[];
  /** The problem to show, or null once it is kept. */
  onSave: (answer: FindingResponseInput) => string | null;
  onClose: () => void;
}) {
  return kind === "link" ? (
    <WorkSheet
      title={words.linkTitle(number)}
      intro={words.linkIntro}
      confirm={words.link}
      gone={words.workGone}
      work={work}
      onConfirm={(id) => onSave({ kind, linked_work_order_id: id })}
      onClose={onClose}
    />
  ) : (
    <ReasonSheet
      title={words.noActionTitle(number)}
      onSave={(reason) => onSave({ kind, reason })}
      onClose={onClose}
    />
  );
}

/** A title an iPhone's bar would cut, whole in the body; an Android bar wraps it. */
function BodyTitle({ children }: { children: string }) {
  const { colors } = useShell();
  return (
    <HumText
      type="title-section"
      color={colors.textPrimary}
      accessibilityRole="header"
    >
      {children}
    </HumText>
  );
}

/**
 * Chooses one work order for something: a link to a finding, or what was
 * recorded on a follow-up Hum refused. Nothing is chosen to start with.
 */
export function WorkSheet({
  title,
  intro,
  confirm,
  gone: goneWords,
  work,
  onConfirm,
  onClose,
}: {
  title: string;
  intro: string;
  confirm: string;
  /** Why the chosen one can't be used any more, by its code. */
  gone: (code: string) => string;
  /** What can be chosen now, nearest first. */
  work: readonly WorkOrderNode[];
  /** The problem to show, or null once it is kept. */
  onConfirm: (id: string) => string | null;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const titleInBody = platform === "ios";
  const [chosen, setChosen] = useState<WorkOrderNode | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Closed, cancelled or gone while the sheet was open: it stays in view, and
  // only another choice can be confirmed.
  const gone = chosen !== null && !work.some((w) => w.id === chosen.id);
  // A job that is gone is no longer theirs to lose.
  const leaveForm = useLeaveForm(chosen !== null && !gone, null);
  const nothing = work.length === 0 && chosen === null;
  const nameOf = (w: WorkOrderNode) =>
    `${w.code} · ${creditedWords(w.title, w.title_by)}`;
  return (
    <FormSheet
      title={title}
      titleInBody={titleInBody}
      confirm={{
        label: confirm,
        disabled: chosen === null || gone,
        busy: false,
        onPress: () => {
          if (chosen && !gone) setError(onConfirm(chosen.id));
        },
      }}
      onClose={() => leaveForm(onClose)}
    >
      {titleInBody ? <BodyTitle>{title}</BodyTitle> : null}
      <HumText type="body" color={colors.textPrimary}>
        {nothing ? words.noWork : intro}
      </HumText>
      {nothing ? null : (
        <FieldGroup>
          <ChoiceField
            label={words.work}
            value={chosen ? nameOf(chosen) : t("mobile.option.find")}
            error={
              (gone && chosen
                ? goneWords(chosen.code ?? t("mobile.finding.thisWork"))
                : error) ?? undefined
            }
            onPress={() => setChoosing(true)}
          />
        </FieldGroup>
      )}
      {choosing ? (
        <OptionSheet
          title={words.work}
          selected={chosen?.id ?? ""}
          options={work.map((w) => ({
            id: w.id,
            label: w.code ?? "",
            detail: creditedWords(w.title, w.title_by),
          }))}
          onPick={(id) => {
            setChosen(work.find((w) => w.id === id) ?? null);
            setError(null);
            setChoosing(false);
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </FormSheet>
  );
}

function ReasonSheet({
  title,
  onSave,
  onClose,
}: {
  title: string;
  onSave: (reason: string) => string | null;
  onClose: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const titleInBody = platform === "ios";
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const leaveForm = useLeaveForm(reason !== "", null);
  const problem = findingAnswerProblem({ kind: "no_action", reason });
  return (
    <FormSheet
      title={title}
      titleInBody={titleInBody}
      confirm={{
        label: words.saveReason,
        disabled: problem !== null,
        busy: false,
        onPress: () => setError(onSave(reason)),
      }}
      onClose={() => leaveForm(onClose)}
    >
      {titleInBody ? <BodyTitle>{title}</BodyTitle> : null}
      <HumText type="body" color={colors.textPrimary}>
        {words.noActionIntro}
      </HumText>
      <FieldGroup>
        <Field
          label={words.reason}
          value={reason}
          onChangeText={(value) => {
            setReason(value);
            setError(null);
          }}
          error={(reason.trim() === "" ? null : problem) ?? error ?? undefined}
          multiline
          // At large text the keyboard would cover the field it opens for.
          autoFocus={fontScale < largeTextScale}
        />
      </FieldGroup>
    </FormSheet>
  );
}
