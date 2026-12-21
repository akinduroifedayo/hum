import {
  type AiAcceptanceRow,
  aiAcceptanceRows,
  pmDraftReviewCopy,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { barShowsTitle, touchTarget } from "../shell/layout.ts";
import { SheetSection } from "../shell/SiteSheet";
import { SkeletonBars } from "../shell/states";
import type { Connection } from "../shell/sync.ts";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { Banner, NoConnectionBanner, ScreenBar } from "../sites/ui";
import { KeptLines } from "./AiSettingsScreen";
import { aiAcceptanceApi } from "./api.ts";
import { aiCopy } from "./copy.ts";

type Load =
  | { kind: "loading" }
  | { kind: "loaded"; rows: AiAcceptanceRow[] }
  | { kind: "failed" };

/**
 * Manage › AI settings for a Manager (#525): each feature at the open site,
 * On or Off as text, and how often Hum's drafts are kept. Only an Admin
 * changes them, on the Admin's own screen.
 */
export function AiFeaturesScreen({
  site,
  server,
  token,
  connection,
  onLost,
  onClose,
}: {
  site: { id: string; name: string };
  server: string;
  token: string;
  connection: Connection;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const ios = platform === "ios";
  const bottomInset = useBottomInset();
  const api = useMemo(() => aiAcceptanceApi(server, token), [server, token]);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const online = connection === "online";

  const read = useCallback(() => {
    let live = true;
    setLoad((was) => (was.kind === "loaded" ? was : { kind: "loading" }));
    void api(site.id).then((answer) => {
      if (!live) return;
      if (answer.kind === "ok")
        return setLoad({
          kind: "loaded",
          rows: aiAcceptanceRows(answer.value),
        });
      if (
        answer.kind === "refused" &&
        (answer.error.error === "signed_out" ||
          answer.error.error === "session_ended")
      )
        return onLost(answer.error.error);
      setLoad((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
    });
    return () => {
      live = false;
    };
  }, [api, site.id, onLost]);
  useEffect(() => (online ? read() : undefined), [online, read]);
  useBack(onClose);

  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const retry = { label: aiCopy.tryAgain, onPress: () => void read() };
  const offlineBody =
    load.kind === "loaded" ? aiCopy.offlineBody : aiCopy.offlineLoad;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : aiCopy.title}
        back={{ label: aiCopy.manage, onPress: onClose }}
      />
      {!ios && !online ? <NoConnectionBanner body={offlineBody} /> : null}
      <ScrollView
        contentContainerStyle={[
          ios ? styles.iosBody : styles.androidBody,
          { paddingBottom: bottomInset + spacing["3xl"] },
        ]}
      >
        {ios || !barShowsTitle(platform, fontScale) ? (
          <LargeTitle
            text={aiCopy.title}
            kind="record"
            margin={ios ? spacing.lg + spacing.unit : spacing.lg}
            style={ios ? styles.largeTitle : styles.androidTitle}
          />
        ) : null}
        {ios && !online ? (
          <NoConnectionBanner inset body={offlineBody} />
        ) : null}
        {load.kind === "loading" && online ? (
          <SkeletonBars shape="settings" label={aiCopy.loading} />
        ) : null}
        {load.kind === "failed" && online ? (
          <Banner
            icon="alert"
            lead={aiCopy.loadFailed}
            body=""
            inset={ios}
            action={retry}
          />
        ) : null}
        {load.kind === "loaded" ? (
          <SheetSection
            title={aiCopy.features}
            first
            foot={pmDraftReviewCopy.acceptanceNote(site.name)}
          >
            {load.rows.map((row) => (
              <View
                key={row.feature}
                accessible
                accessibilityLabel={spokenText(
                  [
                    row.label,
                    row.state,
                    row.where,
                    row.kept?.line,
                    row.kept?.detail,
                  ]
                    .filter(Boolean)
                    .join(", "),
                )}
                style={[
                  styles.row,
                  { minHeight: touchTarget[platform].size + 8 },
                ]}
              >
                <View style={styles.head}>
                  <HumText
                    type="body-large"
                    color={colors.textPrimary}
                    style={styles.fill}
                  >
                    {row.label}
                  </HumText>
                  <HumText
                    type="meta"
                    color={colors.textPrimary}
                    style={{
                      backgroundColor: colors.surfaceSubtle,
                      paddingVertical: 3,
                      paddingHorizontal: 8,
                      borderRadius: 7,
                      fontWeight: "600",
                      flexShrink: 1,
                    }}
                  >
                    {row.state}
                  </HumText>
                </View>
                {row.where ? (
                  <HumText type="body" color={colors.textSecondary}>
                    {row.where}
                  </HumText>
                ) : null}
                {row.kept ? <KeptLines kept={row.kept} /> : null}
              </View>
            ))}
          </SheetSection>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.lg },
  largeTitle: { paddingHorizontal: spacing.unit },
  androidTitle: { marginHorizontal: spacing.lg },
  row: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    justifyContent: "center",
    gap: spacing.unit,
  },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  fill: { flex: 1, flexShrink: 1 },
});
