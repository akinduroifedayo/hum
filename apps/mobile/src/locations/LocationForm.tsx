import { LOCATION_NAME_MESSAGES, type LocationNameProblem } from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Field, FieldGroup, Note, useBackground } from "../auth/ui";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { BarButton, BarIcon, ScreenBar } from "../sites/ui";
import { locationForm, renameDialog } from "./copy.ts";
import type { EditResult } from "./store.ts";

const nameError = (result: EditResult | null): string | undefined =>
  result && !result.ok && result.problem !== "location_cycle"
    ? LOCATION_NAME_MESSAGES[result.problem as LocationNameProblem]
    : undefined;

/**
 * New location (52-29, 52-30): iOS form sheet, Android full-screen dialog.
 * Adding is saved on the phone at once, signal or not; the code comes from
 * the server when it uploads.
 */
export function LocationForm({
  inside,
  offline,
  onAdd,
  onCancel,
  onSaved,
}: {
  /** The parent's name, or the site's. */
  inside: string;
  offline: boolean;
  onAdd: (name: string) => EditResult;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { platform } = useShell();
  const insets = useSafeAreaInsets();
  const background = useBackground();
  const ios = platform === "ios";
  const [name, setName] = useState("");
  const [result, setResult] = useState<EditResult | null>(null);
  const add = () => {
    const answer = onAdd(name);
    if (answer.ok) onSaved();
    else setResult(answer);
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle={ios ? "pageSheet" : "fullScreen"}
      statusBarTranslucent={!ios}
      onRequestClose={onCancel}
    >
      {/* An iOS sheet starts below the status bar. */}
      <SafeAreaInsetsContext.Provider
        value={ios ? { ...insets, top: spacing.sm } : insets}
      >
        <View
          accessibilityViewIsModal
          style={[styles.fill, { backgroundColor: background }]}
        >
          <ScreenBar
            kind="sheet"
            title={locationForm.title}
            leading={
              ios ? (
                <BarButton label={locationForm.cancel} onPress={onCancel} />
              ) : (
                <BarIcon
                  label={locationForm.close}
                  icon="close"
                  onPress={onCancel}
                />
              )
            }
            trailing={
              <BarButton
                label={locationForm.add}
                strong
                align="end"
                onPress={add}
              />
            }
          />
          <KeyboardAvoidingView behavior="padding" style={styles.fill}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.body,
                { paddingBottom: insets.bottom + spacing["2xl"] },
              ]}
            >
              {offline ? (
                <Note
                  tone="neutral"
                  icon="no-connection"
                  title={locationForm.noSignal.title}
                  body={locationForm.noSignal.body}
                />
              ) : null}
              <FieldGroup>
                <Field
                  label={locationForm.name}
                  value={name}
                  placeholder={
                    ios
                      ? locationForm.nameInlinePlaceholder
                      : locationForm.namePlaceholder
                  }
                  onChangeText={(text) => {
                    setName(text);
                    setResult(null);
                  }}
                  error={nameError(result)}
                  autoCapitalize="words"
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={add}
                />
                <Field
                  label={locationForm.code}
                  value=""
                  placeholder={locationForm.codeLater}
                  editable={false}
                  help={ios ? undefined : locationForm.codeNote("")}
                />
                <Field
                  label={locationForm.inside}
                  value={inside}
                  editable={false}
                />
              </FieldGroup>
              {ios ? <Footnote>{locationForm.codeNote(name)}</Footnote> : null}
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </SafeAreaInsetsContext.Provider>
    </Modal>
  );
}

function Footnote({ children }: { children: string }) {
  const { colors } = useShell();
  return (
    <HumText type="body" color={colors.textSecondary} style={styles.footnote}>
      {children}
    </HumText>
  );
}

/** Rename (52-20): a dialog with the name field; the code stays the same. */
export function RenameDialog({
  location,
  onRename,
  onCancel,
  onSaved,
}: {
  location: { name: string; code: string | null };
  onRename: (name: string) => EditResult;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const background = useBackground();
  const ios = platform === "ios";
  const [name, setName] = useState(location.name);
  const [result, setResult] = useState<EditResult | null>(null);
  const rename = () => {
    const answer = onRename(name);
    if (answer.ok) onSaved();
    else setResult(answer);
  };
  const target = touchTarget[platform].size;
  const field = (
    <Field
      label={renameDialog.name}
      value={name}
      onChangeText={(text) => {
        setName(text);
        setResult(null);
      }}
      error={nameError(result)}
      help={renameDialog.keepsCode(location.code)}
      autoFocus
      selectTextOnFocus
      autoCapitalize="words"
      returnKeyType="done"
      onSubmitEditing={rename}
    />
  );
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.centre}>
        <Pressable
          accessible={false}
          onPress={onCancel}
          style={[StyleSheet.absoluteFill, { backgroundColor: shadows.scrim }]}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: background,
              borderRadius: ios ? radius.sheet : 28,
              borderColor:
                scheme === "dark" ? colors.hairlineStrong : "transparent",
            },
          ]}
        >
          <HumText
            type={ios ? "title-section" : "title-page"}
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {renameDialog.title}
          </HumText>
          {ios ? <FieldGroup>{field}</FieldGroup> : field}
          <View style={styles.buttons}>
            <Press
              label={renameDialog.cancel}
              onPress={onCancel}
              style={[styles.button, { minHeight: target }]}
            >
              <HumText
                type="body-large"
                color={ios ? colors.focus : colors.textPrimary}
                style={styles.strong}
              >
                {renameDialog.cancel}
              </HumText>
            </Press>
            <Press
              label={renameDialog.rename}
              onPress={rename}
              style={[
                styles.button,
                {
                  minHeight: target,
                  borderRadius: ios ? radius.lg : radius.pill,
                  backgroundColor: colors.ctaPrimaryBg,
                },
              ]}
            >
              <HumText
                type="body-large"
                color={colors.ctaPrimaryFg}
                style={styles.strong}
              >
                {renameDialog.rename}
              </HumText>
            </Press>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  body: {
    gap: spacing.xl,
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  footnote: { paddingHorizontal: spacing.lg, marginTop: -spacing.md },
  centre: { flex: 1, justifyContent: "center", padding: spacing.xl },
  dialog: {
    gap: spacing.lg,
    padding: spacing.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  buttons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  button: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
  },
});
