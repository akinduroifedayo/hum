import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import { disabledOpacity, nativeTextStyle, radius, spacing } from "@hum/tokens";
import { requireOptionalNativeModule } from "expo";
import { Asset } from "expo-asset";
import { type ComponentProps, useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { Field } from "../auth/ui";
import { Icon, type IconName } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";

// i18n-ignore: native font registration identifier
const monoFamily = "JetBrainsMono";
// i18n-ignore: Expo native module identifier
const fontLoaderModuleName = "ExpoFontLoader";
const monoAsset: number = require("@hum/labels/fonts/JetBrainsMono-Bold.ttf");
let monoLoad: Promise<boolean> | undefined;

export function DocumentMeta(props: ComponentProps<typeof HumText>) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    monoLoad ??= (async () => {
      const loader = requireOptionalNativeModule<{
        loadAsync: (family: string, uri: string) => Promise<void>;
      }>(fontLoaderModuleName);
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
  icon,
  onPress,
  disabled = false,
  primary = false,
  destructive = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  icon?: IconName;
  destructive?: boolean;
}) {
  const { colors, scheme } = useShell();
  return (
    <Press
      label={label}
      onPress={disabled ? undefined : onPress}
      state={{ disabled }}
      style={[
        styles.button,
        icon && styles.pageAction,
        primary
          ? { backgroundColor: colors.ctaPrimaryBg }
          : {
              backgroundColor:
                scheme === "dark" ? colors.surfaceElevated : colors.surface,
              borderWidth: 1,
              borderColor: colors.hairlineStrong,
            },
        { opacity: disabled ? disabledOpacity : 1 },
      ]}
    >
      {icon ? (
        <Icon name={icon} size={22} color={colors.textPrimary} />
      ) : (
        <HumText
          type="body"
          color={
            primary
              ? colors.ctaPrimaryFg
              : destructive
                ? colors.redlineText
                : colors.textPrimary
          }
          style={styles.strong}
        >
          {label}
        </HumText>
      )}
    </Press>
  );
}

function DocumentPill({
  label,
  icon,
  tone = "neutral",
  mono = false,
}: {
  label: string;
  icon?: IconName;
  tone?: "neutral" | "quiet" | "amber";
  mono?: boolean;
}) {
  const { colors } = useShell();
  const fg =
    tone === "amber"
      ? colors.amberText
      : tone === "quiet"
        ? colors.textSecondary
        : colors.textPrimary;
  return (
    <View
      style={[
        styles.pill,
        tone === "amber"
          ? { backgroundColor: colors.amberBg }
          : tone === "quiet"
            ? { backgroundColor: colors.surfaceSubtle }
            : { borderWidth: 1, borderColor: colors.hairlineStrong },
      ]}
    >
      {icon ? <Icon name={icon} size={14} color={fg} /> : null}
      {mono ? (
        <DocumentMeta
          type="meta"
          color={fg}
          lines={{ normal: 1, large: "wrap" }}
        >
          {label}
        </DocumentMeta>
      ) : (
        <HumText
          type="meta"
          color={fg}
          style={styles.strong}
          lines={{ normal: 1, large: "wrap" }}
        >
          {label}
        </HumText>
      )}
    </View>
  );
}

export interface RowAvailability {
  text: string;
  icon?: IconName;
  mono?: boolean;
  quiet?: boolean;
}

export function DocumentRow({
  icon,
  title,
  detail,
  availability,
  trailing,
  badge,
  chip,
  status = [],
  offline = false,
  muted = false,
  grouped = false,
  inset = false,
  onPress,
}: {
  icon: "file" | "image" | "table";
  title: string;
  detail?: string;
  availability?: string | RowAvailability;
  trailing?: string;
  badge?: string;
  /** A neutral word chip with no glyph, such as Safety procedure. */
  chip?: string;
  status?: ReadonlyArray<{ text: string; icon: IconName }>;
  offline?: boolean;
  /** Shown only to those who manage documents: quieter ink. */
  muted?: boolean;
  /** Inside a `Section` group, which draws the hairlines. */
  grouped?: boolean;
  /** On a page that leaves the side margin to its rows. */
  inset?: boolean;
  onPress: () => void;
}) {
  const { colors } = useShell();
  const shown: RowAvailability | undefined =
    typeof availability === "string"
      ? {
          text: availability,
          icon: offline ? "no-connection" : undefined,
          quiet: offline,
        }
      : availability;
  const pills = shown || badge || trailing || chip;
  const ink = muted ? colors.textMuted : colors.textPrimary;
  return (
    <Press
      label={[
        title,
        chip,
        detail,
        ...status.map((line) => line.text),
        shown?.text,
        trailing,
        badge,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={[
        styles.row,
        grouped
          ? styles.grouped
          : {
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderColor: colors.hairline,
            },
        inset && styles.inset,
      ]}
    >
      <View style={styles.lane}>
        <Icon
          name={`document-${icon}`}
          size={20}
          color={muted ? colors.textMuted : colors.textSecondary}
        />
      </View>
      <View style={styles.rowText}>
        <HumText type="body-large" color={ink} style={styles.strong}>
          {title}
        </HumText>
        {detail ? (
          <DocumentMeta
            type="meta"
            color={muted ? colors.textMuted : colors.textSecondary}
          >
            {detail}
          </DocumentMeta>
        ) : null}
        {status.map((line) => (
          <View key={line.text} style={styles.statusLine}>
            <Icon name={line.icon} size={14} color={colors.textSecondary} />
            <HumText
              type="meta"
              color={muted ? colors.textMuted : colors.textSecondary}
              style={styles.fill}
            >
              {line.text}
            </HumText>
          </View>
        ))}
        {pills ? (
          <View style={styles.pills}>
            {chip ? <DocumentPill label={chip} /> : null}
            {badge ? (
              <DocumentPill label={badge} icon="warning" tone="amber" />
            ) : null}
            {shown ? (
              <DocumentPill
                label={shown.text}
                icon={shown.icon}
                tone={shown.quiet ? "quiet" : "neutral"}
                mono={shown.mono}
              />
            ) : null}
            {trailing ? <DocumentPill label={trailing} /> : null}
          </View>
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
        offline
          ? {
              borderTopWidth: StyleSheet.hairlineWidth,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderColor: colors.hairline,
              borderRadius: 0,
              paddingHorizontal: 0,
            }
          : { backgroundColor: colors.redlineBg },
      ]}
    >
      <View style={styles.problemLine}>
        <Icon
          name={offline ? "no-connection" : "alert"}
          size={18}
          color={offline ? colors.textSecondary : colors.redlineText}
        />
        <HumText
          accessibilityLiveRegion="polite"
          type="body"
          color={offline ? colors.textSecondary : colors.redlineText}
          style={styles.fill}
        >
          {text}
        </HumText>
      </View>
      {retry ? (
        <DocumentAction
          label={t("mobile.documents.ui.DocumentProblem.label")}
          onPress={retry}
        />
      ) : null}
    </View>
  );
}

export function DocumentSearch({
  query,
  setQuery,
  total,
  empty,
}: {
  query: string;
  setQuery: (value: string) => void;
  total: number;
  empty: boolean;
}) {
  const { colors } = useShell();
  if (total < 4 && !query) return null;
  return (
    <>
      <Field
        label={t("mobile.documents.findFile")}
        value={query}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        clearButtonMode="while-editing"
        onChangeText={setQuery}
      />
      {empty ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityLiveRegion="polite"
        >
          {t("mobile.documents.noFiles")}
        </HumText>
      ) : null}
    </>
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
        accessibilityLabel={spokenText(label)}
        value={value}
        onChangeText={setValue}
        editable={editable}
        multiline={multiline}
        maxLength={maxLength}
        style={[
          nativeTextStyle(platform, "body-large"),
          styles.input,
          multiline && styles.multiline,
          {
            borderColor: colors.controlLine,
            backgroundColor: colors.surface,
            color: colors.textPrimary,
          },
        ]}
      />
    </View>
  );
}

export const documentStyles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  fill: { flex: 1 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  content: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  stack: { gap: spacing.sm },
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  pageAction: { minWidth: 50, alignItems: "center", alignSelf: "center" },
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
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  grouped: { paddingHorizontal: spacing.lg },
  inset: { paddingHorizontal: spacing.lg },
  lane: { width: 24, alignItems: "center" },
  rowText: { flex: 1, gap: spacing.unit },
  pills: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingTop: 2,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 22,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.status,
  },
  statusLine: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  problem: { padding: spacing.md, borderRadius: radius.md, gap: spacing.sm },
  problemLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  input: {
    minHeight: 50,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  multiline: { minHeight: 110, textAlignVertical: "top" },
});
