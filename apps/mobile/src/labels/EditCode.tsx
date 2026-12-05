import {
  CODE_MESSAGES,
  codeProblem,
  type LabelRecord,
  normaliseCode,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { Modal, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrimaryButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { screenMargin } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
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
  const { colors } = useShell();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(record.code ?? "");
  const [error, setError] = useState<string | null>(null);
  useBack(onClose);
  const save = () => {
    const code = normaliseCode(draft);
    const problem = codeProblem(record.kind, code);
    setError(problem ? CODE_MESSAGES[problem] : onSave(code));
  };
  return (
    <Modal
      animationType="slide"
      // sync-pill-exception: Edit code is a full-screen form with no pill; the design lead decides (expires 2027-01-05, approval: PENDING Ife)
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.screen,
          { backgroundColor: colors.canvas, paddingTop: insets.top },
        ]}
      >
        <ScreenBar
          kind="sheet"
          title={words.editCode}
          leading={
            <BarButton label={words.back} icon="close" onPress={onClose} />
          }
        />
        <View style={styles.form}>
          <HumText type="body" color={colors.textPrimary}>
            {record.name}
          </HumText>
          <TextInput
            accessibilityLabel={words.code}
            autoCapitalize="characters"
            autoCorrect={false}
            value={draft}
            onChangeText={(text) => {
              setDraft(text);
              setError(null);
            }}
            style={[
              styles.input,
              {
                color: colors.textPrimary,
                backgroundColor: colors.surface,
                borderColor: error ? colors.redline : colors.hairline,
              },
            ]}
          />
          {error ? (
            <HumText type="meta" color={colors.redline}>
              {error}
            </HumText>
          ) : null}
          <PrimaryButton label={words.saveCode} onPress={save} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  form: { padding: screenMargin, gap: spacing.md },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
  },
});
