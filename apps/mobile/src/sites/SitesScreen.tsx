import type { SessionView, SiteDetails, SitesView } from "@hum/session";
import { disabledOpacity, radius, shadows, spacing } from "@hum/tokens";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { phoneDefaults, timeZoneLabel } from "../auth/first-run.ts";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import type { Connection } from "../shell/sync.ts";
import { HumText, inverse, Press, useShell } from "../shell/ui";
import { sitesApi } from "./api.ts";
import { sitesScreen } from "./copy.ts";
import { editSiteForm, newSiteForm, type SiteFormState } from "./form.ts";
import { type SiteRow, sitesList } from "./list.ts";
import { SiteForm } from "./SiteForm";
import {
  BarButton,
  BarIcon,
  NoConnectionBanner,
  ScreenBar,
  useBack,
} from "./ui";

/** Whether the sites API answered: a fresh answer proves a connection either way. */
type Reach = "asking" | "answered" | "unreachable";

/**
 * Manage › Sites (Admin): the person's own sites, readable with no signal
 * from the session saved on the phone. No artboard: built from the sheet's
 * rows, an iOS inset grouped list under a large title and a Material 3 list.
 */
export function SitesScreen({
  view,
  currentCode,
  server,
  token,
  connection,
  onChanged,
  onLost,
  onClose,
}: {
  view: SessionView;
  currentCode: string;
  server: string;
  token: string;
  connection: Connection;
  /** A site was created or changed, or a save was refused: re-read the session and pull. */
  onChanged: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const insets = useSafeAreaInsets();
  const ios = platform === "ios";
  const api = useMemo(() => sitesApi(server, token), [server, token]);
  const [online, setOnline] = useState<SitesView | null>(null);
  const [reach, setReach] = useState<Reach>("asking");
  const [form, setForm] = useState<SiteFormState | null>(null);
  const connected =
    reach === "answered" || (reach === "asking" && connection === "online");
  const list = sitesList(view, currentCode, online, connected);
  const current = view.sites.find((s) => s.code === currentCode);

  const lost = useRef(onLost);
  lost.current = onLost;

  const load = useCallback(() => {
    setReach("asking");
    api.list().then((answer) => {
      if (answer.kind === "ok") {
        setOnline(answer.value);
        setReach("answered");
      } else if (answer.kind === "unreachable") setReach("unreachable");
      else if (
        answer.error.error === "signed_out" ||
        answer.error.error === "session_ended"
      )
        lost.current(answer.error.error);
      else setReach("answered");
    });
  }, [api]);

  useEffect(load, [load]);
  useBack(
    useCallback(() => (form ? setForm(null) : onClose()), [form, onClose]),
  );

  const changed = (_site: SiteDetails | null) => {
    setForm(null);
    load();
    onChanged();
  };
  const openNew = () => setForm(newSiteForm(phoneDefaults()));
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const onlySite =
    list.mayCreate && list.rows.length === 1 ? list.rows[0] : undefined;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        title={ios ? null : sitesScreen.title}
        leading={
          ios ? (
            <BarButton
              label={sitesScreen.back}
              icon="chevron-left"
              onPress={onClose}
            />
          ) : (
            <BarIcon
              label={sitesScreen.back}
              icon="arrow-left"
              onPress={onClose}
            />
          )
        }
        trailing={
          ios && list.mayCreate ? (
            <BarButton
              label={sitesScreen.newSite}
              align="end"
              disabled={!list.createEnabled}
              onPress={openNew}
            />
          ) : null
        }
      />
      {connected ? null : <NoConnectionBanner />}
      <ScrollView
        contentContainerStyle={[
          ios ? styles.iosBody : styles.androidBody,
          { paddingBottom: insets.bottom + spacing["3xl"] * 2 },
        ]}
      >
        {ios ? (
          <HumText
            type="large-title"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.largeTitle}
          >
            {sitesScreen.title}
          </HumText>
        ) : null}
        <View
          style={
            ios
              ? [
                  styles.group,
                  {
                    backgroundColor: colors.surface,
                    borderColor:
                      scheme === "dark" ? colors.hairline : "transparent",
                  },
                ]
              : null
          }
        >
          {list.rows.map((row, i) => (
            <Fragment key={row.id}>
              {i > 0 ? (
                <View
                  style={[
                    styles.divider,
                    { backgroundColor: colors.hairline },
                    ios ? styles.dividerInset : null,
                  ]}
                />
              ) : null}
              <Row
                row={row}
                onPress={
                  row.mayEdit ? () => setForm(editSiteForm(row)) : undefined
                }
              />
            </Fragment>
          ))}
        </View>
        {onlySite ? (
          <View style={styles.note}>
            <HumText type="body" color={colors.textSecondary}>
              {sitesScreen.onlySite.title(onlySite.name)}
            </HumText>
            <HumText type="body" color={colors.textMuted}>
              {sitesScreen.onlySite.body}
            </HumText>
          </View>
        ) : null}
      </ScrollView>
      {!ios && list.mayCreate ? (
        <View style={[styles.fabSlot, { bottom: insets.bottom + spacing.lg }]}>
          <NewSiteFab disabled={!list.createEnabled} onPress={openNew} />
        </View>
      ) : null}
      {form ? (
        <SiteForm
          start={form}
          api={api}
          connected={connected}
          siteName={current?.name ?? ""}
          onDone={changed}
          onRefused={() => changed(null)}
          onLost={onLost}
          onClose={() => setForm(null)}
        />
      ) : null}
    </View>
  );
}

function Row({ row, onPress }: { row: SiteRow; onPress?: () => void }) {
  const { colors, platform, scheme, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const tile = row.current
    ? inverse(colors, scheme)
    : {
        bg: scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
        fg: colors.textPrimary,
      };
  const line = sitesScreen.line(timeZoneLabel(row.time_zone), row.currency);
  const codeTile = (
    <View style={[styles.codeTile, { backgroundColor: tile.bg }]}>
      <HumText type="meta" mono color={tile.fg} style={styles.strong}>
        {row.code}
      </HumText>
    </View>
  );
  const text = (
    <View style={large ? styles.stackText : styles.text}>
      <HumText
        type="body-large"
        color={colors.textPrimary}
        numberOfLines={large ? undefined : 2}
      >
        {row.name}
      </HumText>
      <HumText
        type="body"
        color={colors.textSecondary}
        numberOfLines={large ? undefined : 2}
      >
        {line}
      </HumText>
    </View>
  );
  return (
    <Press
      label={[
        row.name,
        row.code,
        line,
        row.current ? sitesScreen.current : null,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={[
        styles.row,
        { minHeight: ios ? 60 : 72, paddingHorizontal: spacing.lg },
      ]}
    >
      {large ? (
        <View style={styles.stack}>
          {codeTile}
          {text}
        </View>
      ) : (
        <>
          {codeTile}
          {text}
        </>
      )}
      {row.current ? (
        <View
          style={[
            styles.tag,
            {
              backgroundColor:
                scheme === "dark"
                  ? colors.surfaceElevated
                  : colors.surfaceSubtle,
              borderColor: colors.hairline,
            },
          ]}
        >
          <HumText type="meta" color={colors.textSecondary}>
            {sitesScreen.current}
          </HumText>
        </View>
      ) : null}
      {ios && onPress ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

function NewSiteFab({
  disabled,
  onPress,
}: {
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, scheme } = useShell();
  const fill = inverse(colors, scheme);
  return (
    <Press
      label={sitesScreen.newSite}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[
        styles.fab,
        {
          minHeight: touchTarget.android.size + spacing.sm,
          backgroundColor: fill.bg,
          opacity: disabled ? disabledOpacity : 1,
          boxShadow: scheme === "dark" ? undefined : shadows.light.float,
        },
      ]}
    >
      <Icon name="plus" size={24} strokeWidth={2} color={fill.fg} />
      <HumText type="body-large" color={fill.fg} style={styles.strong}>
        {sitesScreen.newSite}
      </HumText>
    </Press>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.lg },
  largeTitle: { paddingHorizontal: spacing.unit },
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth },
  dividerInset: { marginLeft: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  text: { flex: 1, flexShrink: 1 },
  stack: { flex: 1, gap: spacing.sm, alignItems: "flex-start" },
  stackText: { alignSelf: "stretch" },
  codeTile: {
    minWidth: 40,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.unit,
    borderRadius: radius.sm,
    alignItems: "center",
  },
  tag: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  note: { gap: spacing.unit, paddingHorizontal: spacing.lg },
  fabSlot: { position: "absolute", right: spacing.lg },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xl,
    borderRadius: 16,
  },
});
