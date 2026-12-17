import {
  pmPartChoiceCopy as copy,
  editPmPart,
  MAX_PARTS,
  type PmCarriesRefusal,
  type PmPartDraft,
  pmPartLine,
  removePmPart,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { SecondaryAction } from "../asset-types/ui";
import { Note, TextButton } from "../auth/ui";
import { HumText, useShell } from "../shell/ui";
import { listProblem, partRefusalAt } from "./contents.ts";
import { pmCopy } from "./copy.ts";
import { EmptyBlock, PushedPage, usePad } from "./PmPages";
import { PmPartChoice } from "./PmPartChoice";
import type { PhonePms } from "./PmsScreen";

export function PartsSetup({
  data,
  parts,
  refusal,
  back,
  onChange,
}: {
  data: PhonePms;
  parts: readonly PmPartDraft[];
  refusal: PmCarriesRefusal | null;
  back: { label: string; onPress: () => void };
  onChange: (parts: PmPartDraft[]) => void;
}) {
  const pad = usePad();
  const { colors } = useShell();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const part = typeof editing === "number" ? parts[editing] : undefined;
  const whole = listProblem(refusal, "parts");

  return (
    <>
      <PushedPage title={pmCopy.parts} back={back} done={back.onPress}>
        {whole ? (
          <View style={pad}>
            <Note tone="redline" icon="alert" body={whole} />
          </View>
        ) : null}
        {parts.length === 0 ? (
          <EmptyBlock title={pmCopy.noPartsTitle} body={pmCopy.noPartsBody} />
        ) : (
          parts.map((row, index) => {
            const problem = partRefusalAt(refusal, index);
            return (
              <View key={index} style={[styles.part, pad]}>
                <HumText type="body" color={colors.textPrimary}>
                  {!row.part_id
                    ? [copy.original, pmPartLine(row)].join(" · ")
                    : pmPartLine(row)}
                </HumText>
                {problem ? (
                  <Note
                    tone="redline"
                    icon="alert"
                    body={
                      refusal?.problem === "part_not_found"
                        ? copy.stale
                        : problem.text
                    }
                  />
                ) : null}
                <View style={styles.actions}>
                  {data.online ? (
                    <SecondaryAction
                      label={row.part_id ? copy.change : copy.link}
                      onPress={() => setEditing(index)}
                    />
                  ) : null}
                  <TextButton
                    align="start"
                    label={pmCopy.removePart(row.name)}
                    onPress={() => onChange(removePmPart(parts, index))}
                  />
                </View>
              </View>
            );
          })
        )}
        <View style={pad}>
          {data.online ? (
            parts.length < MAX_PARTS ? (
              <SecondaryAction
                label={copy.choose}
                onPress={() => setEditing("new")}
              />
            ) : null
          ) : (
            <Note tone="neutral" icon="no-connection" body={copy.offline} />
          )}
        </View>
      </PushedPage>
      {editing !== null ? (
        <PmPartChoice
          key={data.siteId}
          data={data}
          initial={
            part?.part_id && part.part_code && part.stock_unit
              ? {
                  part_id: part.part_id,
                  part_code: part.part_code,
                  name: part.name,
                  stock_unit: part.stock_unit,
                }
              : null
          }
          original={part && !part.part_id ? pmPartLine(part) : undefined}
          quantity={part?.quantity ?? ""}
          onCancel={() => setEditing(null)}
          onConfirm={(value) => {
            const next = { ...value, quantity: String(value.quantity) };
            onChange(
              editing === "new"
                ? [...parts, next]
                : editPmPart(parts, editing, next),
            );
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  part: { gap: spacing.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
