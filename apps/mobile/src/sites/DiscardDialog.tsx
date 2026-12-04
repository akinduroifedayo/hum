import { shadows, spacing } from "@hum/tokens";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useBackground } from "../auth/ui";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { discard } from "./copy.ts";

export function DiscardDialog({
  message,
  onKeep,
  onDiscard,
}: {
  message: string;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const { colors, scheme } = useShell();
  const background = useBackground();
  const target = touchTarget.android.size;
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onKeep}
    >
      <View style={styles.centre}>
        <Pressable
          accessible={false}
          onPress={onKeep}
          style={[StyleSheet.absoluteFill, { backgroundColor: shadows.scrim }]}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: background,
              borderColor:
                scheme === "dark" ? colors.hairlineStrong : "transparent",
            },
          ]}
        >
          <ScrollView
            style={styles.copyScroll}
            contentContainerStyle={styles.copy}
          >
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {discard.title}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {message}
            </HumText>
          </ScrollView>
          <View style={styles.buttons}>
            <Press
              label={discard.keep}
              onPress={onKeep}
              style={[styles.button, { minHeight: target }]}
            >
              <HumText
                type="body-large"
                color={colors.textPrimary}
                style={styles.strong}
              >
                {discard.keep}
              </HumText>
            </Press>
            <Press
              label={discard.discard}
              onPress={onDiscard}
              style={[styles.button, { minHeight: target }]}
            >
              <HumText
                type="body-large"
                color={colors.redlineText}
                style={styles.strong}
              >
                {discard.discard}
              </HumText>
            </Press>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  centre: { flex: 1, justifyContent: "center", padding: spacing.xl },
  dialog: {
    maxHeight: "100%",
    gap: spacing.lg,
    padding: spacing.xl,
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
  },
  copyScroll: { flexGrow: 0, flexShrink: 1 },
  copy: { gap: spacing.lg },
  buttons: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  button: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
});
