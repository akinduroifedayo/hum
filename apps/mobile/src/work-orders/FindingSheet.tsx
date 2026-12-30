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
  const { colors, platform, fontScale } = useShell();
  // An iPhone's bar cuts a long title; an Android one wraps it.
  const titleInBody = platform === "ios";
  const [chosen, setChosen] = useState<WorkOrderNode | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const links = kind === "link";
  // Closed, cancelled or gone while the sheet was open: it stays in view, and
  // only another choice can be linked.
  const gone = chosen !== null && !work.some((w) => w.id === chosen.id);
  // A job that is gone is no longer theirs to lose.
  const leaveForm = useLeaveForm(
    (chosen !== null && !gone) || reason !== "",
    null,
  );
  const answer = links
    ? ({ kind, linked_work_order_id: chosen?.id ?? null } as const)
    : ({ kind, reason } as const);
  const problem =
    gone && chosen
      ? words.workGone(chosen.code ?? t("mobile.finding.thisWork"))
      : findingAnswerProblem(answer);
  const nothing = links && work.length === 0 && chosen === null;
  const nameOf = (w: WorkOrderNode) =>
    `${w.code} · ${creditedWords(w.title, w.title_by)}`;
  const title = links ? words.linkTitle(number) : words.noActionTitle(number);
  return (
    <FormSheet
      title={title}
      titleInBody={titleInBody}
      confirm={{
        label: links ? words.link : words.saveReason,
        disabled: problem !== null,
        busy: false,
        onPress: () => setError(onSave(answer as FindingResponseInput)),
      }}
      onClose={() => leaveForm(onClose)}
    >
      {titleInBody ? (
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {title}
        </HumText>
      ) : null}
      <HumText type="body" color={colors.textPrimary}>
        {nothing ? words.noWork : links ? words.linkIntro : words.noActionIntro}
      </HumText>
      {nothing ? null : (
        <FieldGroup>
          {links ? (
            <ChoiceField
              label={words.work}
              value={chosen ? nameOf(chosen) : t("mobile.option.find")}
              error={(gone ? problem : error) ?? undefined}
              onPress={() => setChoosing(true)}
            />
          ) : (
            <Field
              label={words.reason}
              value={reason}
              onChangeText={(value) => {
                setReason(value);
                setError(null);
              }}
              error={
                (reason.trim() === "" ? null : problem) ?? error ?? undefined
              }
              multiline
              // At large text the keyboard would cover the field it opens for.
              autoFocus={fontScale < largeTextScale}
            />
          )}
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
