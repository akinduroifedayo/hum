import {
  CODE_MESSAGES,
  codeProblem,
  type LabelRecord,
  normaliseCode,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Field, PrimaryButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { FullScreenTask, Screen } from "../shell/frame";
import { screenMargin } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { BarButton, ScreenBar } from "../sites/ui";
import { labelCopy as words } from "./copy.ts";

export function EditCode({
  record,
  onClose,
  onSave,
}: {
  record: LabelRecord;
  onClose: () => void;
  onSave: (code: string) => string | null;
}) {
  const { colors, type } = useShell();
  const [codeAtOpen] = useState(record.code ?? "");
  const [draft, setDraft] = useState(codeAtOpen);
  const [error, setError] = useState<string | null>(null);
  const leaveForm = useLeaveForm(draft !== codeAtOpen, record.name);
  const close = () => leaveForm(onClose);
  useBack(close);
  const save = () => {
    const code = normaliseCode(draft);
    const problem = codeProblem(record.kind, code);
    setError(problem ? CODE_MESSAGES[problem] : onSave(code));
  };
  return (
    <FullScreenTask onRequestClose={close}>
      <Screen style={[styles.screen, { backgroundColor: colors.canvas }]}>
        <ScreenBar
          kind="sheet"
          title={words.editCode}
          leading={
            <BarButton label={words.back} icon="close" onPress={close} />
          }
        />
        <View style={styles.form}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
          >
            {record.name}
          </HumText>
          <Field
            label={words.code}
            mono
            error={error ?? undefined}
            autoCapitalize="characters"
            autoCorrect={false}
            value={draft}
            onChangeText={(text) => {
              setDraft(text);
              setError(null);
            }}
          />
          <PrimaryButton label={words.saveCode} onPress={save} />
        </View>
      </Screen>
    </FullScreenTask>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  form: { padding: screenMargin, gap: spacing.lg },
});
