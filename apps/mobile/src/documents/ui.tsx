import { nativeTextStyle, radius, spacing } from "@hum/tokens";
import { requireOptionalNativeModule } from "expo";
import { Asset } from "expo-asset";
import { type ComponentProps, useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";

const monoFamily = "JetBrainsMono";
const monoAsset: number = require("@hum/labels/fonts/JetBrainsMono-Bold.ttf");
let monoLoad: Promise<boolean> | undefined;

export function DocumentMeta(props: ComponentProps<typeof HumText>) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    monoLoad ??= (async () => {
      const loader = requireOptionalNativeModule<{
        loadAsync: (family: string, uri: string) => Promise<void>;
      }>("ExpoFontLoader");
      if (!loader) return false;
      const asset = await Asset.fromModule(monoAsset).downloadAsync();
      if (!asset.localUri) return false;
      await loader.loadAsync(monoFamily, asset.localUri);
      return true;
    })().catch(() => false);
    void monoLoad.then((loaded) => {
      if (live) setReady(loaded);
    });
    return () => {
      live = false;
    };
  }, []);
  return (
    <HumText
      {...props}
      mono
      style={ready ? { fontFamily: monoFamily } : props.style}
    />
  );
}

export function DocumentAction({
  label,
  onPress,
  disabled = false,
  primary = false,
  destructive = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  destructive?: boolean;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={label}
      onPress={disabled ? undefined : onPress}
      state={{ disabled }}
      style={[
        styles.button,
        {
          backgroundColor: primary ? colors.ctaPrimaryBg : colors.surfaceSubtle,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
    >
      <HumText
        type="body"
        color={
          primary
            ? colors.ctaPrimaryFg
            : destructive
              ? colors.redlineText
              : colors.textPrimary
        }
      >
        {label}
      </HumText>
    </Press>
  );
}

export function DocumentRow({
  icon,
  title,
  detail,
  availability,
  trailing,
  badge,
  onPress,
}: {
  icon: "file" | "image" | "table";
  title: string;
  detail?: string;
  availability?: string;
  trailing?: string;
  badge?: string;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={[title, detail, availability, trailing, badge]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={[styles.row, { borderColor: colors.hairline }]}
    >
      <Icon name={`document-${icon}`} size={20} color={colors.textMuted} />
      <View style={styles.rowText}>
        <HumText type="body-large" color={colors.textPrimary}>
          {title}
        </HumText>
        {detail ? (
          <DocumentMeta type="meta" color={colors.textSecondary}>
            {detail}
          </DocumentMeta>
        ) : null}
        {availability ? (
          <HumText type="meta" color={colors.textSecondary}>
            {availability}
          </HumText>
        ) : null}
        {badge ? (
          <HumText type="meta" color={colors.amberText}>
            {badge}
          </HumText>
        ) : null}
        {trailing ? (
          <HumText type="meta" color={colors.focus}>
            {trailing}
          </HumText>
        ) : null}
      </View>
      <Icon name="chevron-right" size={16} color={colors.textMuted} />
    </Press>
  );
}

export function DocumentProblem({
  text,
  retry,
  offline = false,
}: {
  text: string;
  retry?: () => void;
  offline?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.problem,
        { backgroundColor: offline ? colors.surfaceSubtle : colors.redlineBg },
      ]}
    >
      <HumText
        accessibilityLiveRegion="polite"
        type="body"
        color={offline ? colors.textSecondary : colors.redlineText}
      >
        {text}
      </HumText>
      {retry ? <DocumentAction label="Try again" onPress={retry} /> : null}
    </View>
  );
}

export function DocumentField({
  label,
  value,
  setValue,
  maxLength,
  multiline = false,
  editable = true,
}: {
  label: string;
  value: string;
  setValue: (value: string) => void;
  maxLength: number;
  multiline?: boolean;
  editable?: boolean;
}) {
  const { platform, colors } = useShell();
  return (
    <View style={styles.rowText}>
      <HumText type="title-section" color={colors.textPrimary}>
        {label}
      </HumText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={setValue}
        editable={editable}
        multiline={multiline}
        maxLength={maxLength}
        style={[
          nativeTextStyle(platform, "body-large"),
          styles.input,
          multiline && styles.multiline,
          { borderColor: colors.hairline, color: colors.textPrimary },
        ]}
      />
    </View>
  );
}

export const documentStyles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  content: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  stack: { gap: spacing.sm },
});

const styles = StyleSheet.create({
  button: {
    minHeight: 50,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    justifyContent: "center",
    alignSelf: "flex-start",
    borderRadius: radius.md,
    maxWidth: "100%",
  },
  row: {
    minHeight: 50,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  rowText: { flex: 1, gap: spacing.unit },
  problem: { padding: spacing.md, borderRadius: radius.md, gap: spacing.sm },
  input: {
    minHeight: 50,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  multiline: { minHeight: 110, textAlignVertical: "top" },
});
