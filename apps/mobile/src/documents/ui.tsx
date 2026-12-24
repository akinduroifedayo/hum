import { t } from "@hum/i18n/mobile";
import { iconSize, spacing } from "@hum/tokens";
import { requireOptionalNativeModule } from "expo";
import { Asset } from "expo-asset";
import { type ComponentProps, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SecondaryAction, Tag } from "../asset-types/ui";
import { Note, SearchField } from "../auth/ui";
import { Icon, type IconName } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { ListRow, StatusLine } from "../work-orders/blocks";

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

export interface RowAvailability {
  text: string;
  icon?: IconName;
  mono?: boolean;
  quiet?: boolean;
}

/** How a file stands on this phone, as words. `quiet` is for a file that waits. */
export function Availability({ text, icon, mono, quiet }: RowAvailability) {
  const { colors } = useShell();
  return mono ? (
    <DocumentMeta
      type="meta"
      color={quiet ? colors.textSecondary : colors.textPrimary}
    >
      {text}
    </DocumentMeta>
  ) : (
    <Tag label={text} icon={icon} strong={!quiet} />
  );
}

/** One file of a card: its type, its title, where it comes from and its state. */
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
  onPress,
}: {
  icon: "file" | "image" | "table";
  title: string;
  detail?: string;
  availability?: string | RowAvailability;
  trailing?: string;
  badge?: string;
  /** A word with no glyph, such as Safety procedure. */
  chip?: string;
  status?: ReadonlyArray<{ text: string; icon: IconName }>;
  offline?: boolean;
  /** Shown only to those who manage documents: quieter ink. */
  muted?: boolean;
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
  return (
    <ListRow
      leading={
        <Icon
          name={`document-${icon}`}
          size={iconSize.prominent}
          color={colors.textSecondary}
        />
      }
      title={title}
      titleLines={2}
      quiet={muted}
      under={
        detail ? (
          <DocumentMeta type="meta" color={colors.textSecondary}>
            {detail}
          </DocumentMeta>
        ) : undefined
      }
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
    >
      {status.map((line) => (
        <Tag key={line.text} label={line.text} icon={line.icon} />
      ))}
      {shown || badge || trailing || chip ? (
        <View style={styles.words}>
          {chip ? <Tag label={chip} strong /> : null}
          {badge ? (
            <StatusLine
              size="row"
              icon="warning"
              color={colors.amberText}
              label={badge}
            />
          ) : null}
          {shown ? <Availability {...shown} /> : null}
          {trailing ? <Tag label={trailing} strong /> : null}
        </View>
      ) : null}
    </ListRow>
  );
}

/** What went wrong with a file, or that it needs a connection. */
export function DocumentProblem({
  text,
  retry,
  offline = false,
}: {
  text: string;
  retry?: () => void;
  offline?: boolean;
}) {
  return (
    <Note
      tone={offline ? "neutral" : "redline"}
      icon={offline ? "no-connection" : "alert"}
      body={text}
      action={
        retry ? (
          <SecondaryAction
            label={t("mobile.documents.ui.DocumentProblem.label")}
            onPress={retry}
          />
        ) : undefined
      }
    />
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
      <SearchField
        label={t("mobile.documents.findFile")}
        value={query}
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
  words: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: spacing.unit,
  },
});
