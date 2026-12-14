import { assetStateLabels, type PmRowSkipTarget } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet } from "../asset-types/ui";
import { Field, FieldGroup, Footnote, Note, SegmentedField } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { HumText, useShell } from "../shell/ui";
import { pmCopy } from "./copy.ts";
import { readingOf } from "./meter-page.ts";
import { type PmPill, skipWords } from "./model.ts";
import type { PhonePms } from "./PmsScreen";

// What an asset PM's page and a route's page both draw.

export function useBackground(): string {
  const { colors, platform, scheme } = useShell();
  return platform === "ios" || scheme === "dark"
    ? colors.canvas
    : colors.surfaceElevated;
}

/** A PM state or cycle outcome as web's badge: its icon and word, never its tone alone. */
export function StatusPill({ pill }: { pill: PmPill }) {
  return (
    <RowPill
      pill={{ label: pill.label, tone: pill.tone, reason: null }}
      icon={pill.icon}
      fit
    />
  );
}

/** `Skip cycle`, for an asset PM or a route. */
export function SkipSheet({
  data,
  pmId,
  unit = null,
  target,
  onDone,
  onClose,
}: {
  data: Pick<PhonePms, "skip" | "online">;
  pmId: string;
  /** The meter's unit, when the cycle is due at a reading. */
  unit?: string | null;
  target: PmRowSkipTarget;
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const [reason, setReason] = useState("");
  const [why, setWhy] = useState<"paused" | "other">(
    target.pausedBy ? "paused" : "other",
  );
  const [problem, setProblem] = useState<"blank" | "too_long" | null>(null);
  const words = skipWords(target, readingOf(unit));
  const confirm = () => {
    const result = data.skip(
      pmId,
      target,
      reason,
      why === "paused" && target.pausedBy !== null,
    );
    if (result.ok) return onDone(pmCopy.skipSaved);
    if (result.problem === "pm_missing") return onDone(pmCopy.skipMissing);
    setProblem(result.problem);
  };
  return (
    <FormSheet
      title={pmCopy.skip}
      confirm={{
        label: pmCopy.skip,
        disabled: reason.trim() === "",
        busy: false,
        onPress: confirm,
      }}
      onClose={onClose}
    >
      <View style={styles.sheetBody}>
        <HumText type="body-large" color={colors.textPrimary}>
          {words.question}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {words.order}
        </HumText>
        {why === "paused" && target.pausedBy ? null : (
          <HumText type="body" color={colors.textSecondary}>
            {pmCopy.skipMissed}
          </HumText>
        )}
        {target.pausedBy ? (
          <>
            <SegmentedField
              label={pmCopy.skipWhy}
              value={why}
              onChange={setWhy}
              choices={[
                {
                  value: "paused",
                  label: pmCopy.skipBecausePaused(
                    assetStateLabels[target.pausedBy],
                  ),
                },
                { value: "other", label: pmCopy.skipOtherReason },
              ]}
            />
            <Footnote>{pmCopy.skipPausedNote}</Footnote>
          </>
        ) : null}
        <FieldGroup>
          <Field
            label={pmCopy.reason}
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              setProblem(null);
            }}
            help={pmCopy.reasonHelp}
            error={problem ? pmCopy.reasonProblems[problem] : undefined}
            multiline
            autoFocus
          />
        </FieldGroup>
        {data.online ? null : (
          <Note tone="neutral" icon="no-connection" body={pmCopy.skipOffline} />
        )}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  sheetBody: { gap: spacing.lg },
});
