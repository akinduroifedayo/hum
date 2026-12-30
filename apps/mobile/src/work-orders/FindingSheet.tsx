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
  const { colors, fontScale } = useShell();
  const [chosen, setChosen] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const leaveForm = useLeaveForm(chosen !== null || reason !== "", null);
  const links = kind === "link";
  // Work cancelled while the sheet was open leaves nothing chosen.
  const picked = work.find((w) => w.id === chosen);
  const answer = links
    ? ({ kind, linked_work_order_id: picked?.id ?? null } as const)
    : ({ kind, reason } as const);
  const problem = findingAnswerProblem(answer);
  const nothing = links && work.length === 0;
  const nameOf = (w: WorkOrderNode) =>
    `${w.code} · ${creditedWords(w.title, w.title_by)}`;
  return (
    <FormSheet
      title={links ? words.linkTitle(number) : words.noActionTitle(number)}
      confirm={{
        label: links ? words.link : words.saveReason,
        disabled: problem !== null,
        busy: false,
        onPress: () => setError(onSave(answer as FindingResponseInput)),
      }}
      onClose={() => leaveForm(onClose)}
    >
      <HumText type="body" color={colors.textPrimary}>
        {nothing ? words.noWork : links ? words.linkIntro : words.noActionIntro}
      </HumText>
      {nothing ? null : (
        <FieldGroup>
          {links ? (
            <ChoiceField
              label={words.work}
              value={picked ? nameOf(picked) : t("mobile.option.find")}
              error={error ?? undefined}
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
          selected={picked?.id ?? ""}
          options={work.map((w) => ({
            id: w.id,
            label: w.code ?? "",
            detail: creditedWords(w.title, w.title_by),
          }))}
          onPick={(id) => {
            setChosen(id);
            setError(null);
            setChoosing(false);
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </FormSheet>
  );
}
