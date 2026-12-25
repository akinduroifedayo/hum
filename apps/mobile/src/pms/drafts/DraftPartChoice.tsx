import {
  pmPartChoiceCopy as copy,
  type LinkedPlannedPart,
  type PmDraftRow,
  type PmDraftView,
  pmDraftPartChoice,
  pmPartLine,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { HumText, useShell } from "../../shell/ui";
import { PmPartChoice } from "../PmPartChoice";
import type { PhonePms } from "../PmsScreen";
import { RowButton } from "./ui";

export function DraftPartChoice({
  row,
  view,
  data,
  busy,
  may,
  onConfirm,
}: {
  row: PmDraftRow;
  view: PmDraftView;
  data: PhonePms;
  busy: boolean;
  may: boolean;
  onConfirm: (
    value: LinkedPlannedPart,
  ) => Promise<"ok" | "refused" | "unreachable">;
}) {
  const { colors } = useShell();
  const part = pmDraftPartChoice(view, row.key);
  const [mode, setMode] = useState<"confirm" | "search" | null>(null);
  /** What a save that Hum never answered sent. */
  const [sent, setSent] = useState<LinkedPlannedPart | null>(null);
  const matched = part.linked ?? part.suggestion;
  const { original } = part;

  return (
    <>
      {original ? (
        <HumText type="body" color={colors.textSecondary}>
          {copy.original} · {original}
        </HumText>
      ) : null}
      {part.previous ? (
        <HumText type="body" color={colors.textSecondary}>
          {part.previous.part_code} · {pmPartLine(part.previous)}
        </HumText>
      ) : null}
      <HumText
        type="body"
        color={part.warning ? colors.redlineText : colors.textPrimary}
      >
        {part.linked
          ? [part.linked.part_code, pmPartLine(part.linked)].join(" · ")
          : (part.warning ??
            (part.suggestion
              ? [
                  copy.suggested,
                  part.suggestion.part_code,
                  part.suggestion.name,
                  part.suggestion.stock_unit,
                ].join(" · ")
              : copy.noMatch))}
      </HumText>
      {may ? (
        <View style={styles.actions}>
          {part.suggestion ? (
            <RowButton
              label={copy.confirm}
              disabled={busy}
              onPress={() => setMode("confirm")}
            />
          ) : null}
          <RowButton
            label={matched ? copy.change : copy.choose}
            disabled={busy}
            onPress={() => setMode("search")}
          />
        </View>
      ) : null}
      {mode && may ? (
        <PmPartChoice
          data={data}
          initial={matched}
          original={original}
          quantity={part.quantity}
          searchFirst={mode === "search"}
          busy={busy}
          sent={sent}
          onCancel={() => setMode(null)}
          onConfirm={(value) => {
            void onConfirm(value).then((answer) => {
              if (answer === "ok") setMode(null);
              if (answer === "unreachable") setSent(value);
            });
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
