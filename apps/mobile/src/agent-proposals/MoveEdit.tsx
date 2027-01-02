import {
  type AgentProposalField,
  type AgentProposalView,
  proposalFieldLabel,
  proposalMoveTargetLabel,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Field } from "../auth/ui";
import { Choice } from "../work-orders/WorkOrdersScreen";
import { blockCopy } from "./copy.ts";
import { type EditRaw, editProblem, moveNeeds } from "./model.ts";

type Raw = Partial<Record<AgentProposalField, EditRaw>>;

/** A proposed move in Edit: a status this person may pick, then what that status needs. */
export function MoveEdit({
  view,
  raw,
  busy,
  onChange,
}: {
  view: AgentProposalView;
  raw: Raw;
  busy: boolean;
  onChange: (raw: Raw) => void;
}) {
  const [left, setLeft] = useState<AgentProposalField | null>(null);
  const label = (field: AgentProposalField) =>
    proposalFieldLabel(field, view.kind);
  const picked = (field: AgentProposalField) => {
    const value = raw[field];
    return typeof value === "string" ? value : null;
  };
  const typed = (field: "note" | "move_reason", name: string) => (
    <Field
      key={field}
      label={name}
      value={picked(field) ?? ""}
      multiline
      editable={!busy}
      error={
        left === field
          ? (editProblem(view, field, picked(field)) ?? undefined)
          : undefined
      }
      onBlur={() => setLeft(field)}
      onChangeText={(text) => onChange({ ...raw, [field]: text })}
    />
  );
  const needs = moveNeeds(view, raw.status);
  return (
    <View style={styles.fields}>
      <Choice<string | null>
        label={label("status")}
        value={picked("status")}
        placeholder={blockCopy.chooseStatus}
        options={(view.move?.targets ?? []).map((to) => ({
          value: to,
          label: proposalMoveTargetLabel(view, to),
        }))}
        disabled={busy}
        onChange={(status) => {
          // Another status needs its own reason.
          if (status !== raw.status) onChange({ status });
        }}
      />
      {needs === "hold" ? (
        <>
          <Choice<string | null>
            label={label("reason_key")}
            value={picked("reason_key")}
            placeholder={blockCopy.chooseHold}
            options={(view.move?.reasons ?? [])
              .filter((r) => r.active)
              .map((r) => ({ value: r.key, label: r.name }))}
            disabled={busy}
            onChange={(reason_key) => onChange({ ...raw, reason_key })}
          />
          {typed("note", blockCopy.noteLabel)}
        </>
      ) : needs === "reason" ? (
        typed("move_reason", label("move_reason"))
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ fields: { gap: spacing.md } });
