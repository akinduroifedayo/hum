import { LOCATION_NAME_MESSAGES, type LocationNameProblem } from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Field, FieldGroup, Note, useBackground } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { SheetInsets, useBottomInset, useTopInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import { HumText, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm } from "../sites/leave-form.ts";
import { BarButton, ScreenBar } from "../sites/ui";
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
  const { platform, reduceMotion } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const background = useBackground();
  const ios = platform === "ios";
  const [name, setName] = useState("");
  const [result, setResult] = useState<EditResult | null>(null);
  const add = () => {
    const answer = onAdd(name);
    if (answer.ok) onSaved();
    else setResult(answer);
  };
  const leaveForm = useLeaveForm(name !== "", null);
  const cancel = () => leaveForm(onCancel);

  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={ios ? "pageSheet" : "fullScreen"}
      statusBarTranslucent={!ios}
      onRequestClose={cancel}
    >
      {/* An iOS sheet starts below the status bar. */}
      <SheetInsets top={ios ? spacing.sm : topInset}>
        <View
          accessibilityViewIsModal
          style={[styles.fill, { backgroundColor: background }]}
        >
          <ScreenBar
            kind="sheet"
            title={locationForm.title}
            dismiss={{
              cancel: locationForm.cancel,
              close: locationForm.close,
              onPress: cancel,
            }}
            trailing={
              <BarButton
                label={locationForm.add}
                strong
                align="end"
                onPress={add}
              />
            }
          />
          <KeyboardRoom>
            <ScrollView
              keyboardDismissMode={ios ? "interactive" : "on-drag"}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.body,
                { paddingBottom: bottomInset + spacing["2xl"] },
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
                  placeholder={locationForm.noCodeYet}
                  editable={false}
                  help={ios ? undefined : locationForm.codeHelp}
                />
                <Field
                  label={locationForm.inside}
                  value={inside}
                  editable={false}
                />
              </FieldGroup>
              {ios ? <Footnote>{locationForm.codeHelp}</Footnote> : null}
            </ScrollView>
          </KeyboardRoom>
        </View>
      </SheetInsets>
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
  const { colors, platform, scheme, reduceMotion } = useShell();
  const background = useBackground();
  const ios = platform === "ios";
  const [nameAtOpen] = useState(location.name);
  const [name, setName] = useState(nameAtOpen);
  const [result, setResult] = useState<EditResult | null>(null);
  const rename = () => {
    const answer = onRename(name);
    if (answer.ok) onSaved();
    else setResult(answer);
  };
  const leaveForm = useLeaveForm(name !== nameAtOpen, nameAtOpen);
  const cancel = () => leaveForm(onCancel);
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
      animationType={reduceMotion ? "none" : "fade"}
      statusBarTranslucent
      onRequestClose={cancel}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.centre}>
        <Pressable
          accessible={false}
          onPress={cancel}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: shadows[scheme].scrim },
          ]}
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
            <ActionButton
              label={renameDialog.cancel}
              tone="secondary"
              size="list"
              onPress={cancel}
            />
            <ActionButton
              label={renameDialog.rename}
              size="list"
              onPress={rename}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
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
    borderWidth: 1,
  },
  // Two long labels at large text sit one above the other.
  buttons: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
});
