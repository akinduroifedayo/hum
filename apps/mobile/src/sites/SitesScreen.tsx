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
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { phoneDefaults, timeZoneLabel } from "../auth/first-run.ts";
import { backlogLimitsApi } from "../backlog/api.ts";
import { pmsApi } from "../pms/api.ts";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { LocalList } from "../shell/LocalList";
import { barShowsTitle, largeTextScale, touchTarget } from "../shell/layout.ts";
import type { Connection } from "../shell/sync.ts";
import { codeTile, HumText, Press, useShell } from "../shell/ui";
import { sitesApi } from "./api.ts";
import { loadError, sitesScreen } from "./copy.ts";
import { editSiteForm, newSiteForm, type SiteFormState } from "./form.ts";
import {
  RETRY_MS,
  type Reach,
  type SiteRow,
  sitesList,
  sitesStatus,
} from "./list.ts";
import { SiteForm } from "./SiteForm";
import { Banner, NoConnectionBanner, ScreenBar, Snackbar } from "./ui";

export function SitesScreen({
  view,
  initialSiteId,
  audit,
  currentCode,
  server,
  token,
  connection,
  onChanged,
  onLost,
  onClose,
}: {
  view: SessionView;
  initialSiteId?: string;
  audit: AuditAccess | null;
  currentCode: string;
  server: string;
  token: string;
  connection: Connection;
  onChanged: (saved: SiteDetails | null) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const api = useMemo(() => sitesApi(server, token), [server, token]);
  const [online, setOnline] = useState<SitesView | null>(null);
  const [reach, setReach] = useState<Reach>("asking");
  const auditSite = useRef(initialSiteId);
  const [form, setForm] = useState<SiteFormState | null>(null);
  const formSite = form?.id ?? null;
  const tolerance = useMemo(
    () => (formSite ? pmsApi(server, token, formSite) : undefined),
    [server, token, formSite],
  );
  const backlogLimits = useMemo(
    () => (formSite ? backlogLimitsApi(server, token, formSite) : undefined),
    [server, token, formSite],
  );
  const { connected, notice } = sitesStatus(reach, connection);
  const list = sitesList(view, currentCode, online, connected);
  const current = view.sites.find((s) => s.code === currentCode);

  const lost = useRef(onLost);
  lost.current = onLost;

  const load = useCallback(() => {
    api.list().then((answer) => {
      if (answer.kind === "ok") {
        setOnline(answer.value);
        setReach("answered");
        if (auditSite.current) {
          const row = answer.value.sites.find(
            (site) => site.id === auditSite.current && site.may_edit,
          );
          auditSite.current = undefined;
          if (row) setForm(editSiteForm(row));
        }
      } else if (answer.kind === "unreachable") setReach("unreachable");
      else if (
        answer.error.error === "signed_out" ||
        answer.error.error === "session_ended"
      )
        lost.current(answer.error.error);
      else {
        setOnline(null);
        setReach("failed");
      }
    });
  }, [api]);

  useEffect(load, [load]);
  useEffect(() => {
    if (reach !== "unreachable") return;
    const timer = setInterval(load, RETRY_MS);
    return () => clearInterval(timer);
  }, [load, reach]);
  useBack(onClose);

  const changed = (saved: SiteDetails | null) => {
    setForm(null);
    load();
    onChanged(saved);
  };
  const openNew = () => {
    auditSite.current = undefined;
    setForm(newSiteForm(phoneDefaults()));
  };
  const openEdit = (row: SiteRow) => {
    auditSite.current = undefined;
    setForm(editSiteForm(row));
  };
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const onlySite = list.rows.length === 1 ? list.rows[0] : undefined;
  const showHistory =
    onlySite?.current && audit?.maySee && audit.scope.siteId === onlySite.id;
  const activity = useRecordActivity(
    showHistory ? audit : null,
    "site",
    showHistory ? onlySite.id : "",
  );
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents={form ? "none" : "auto"}
        accessibilityElementsHidden={form !== null}
        importantForAccessibility={form ? "no-hide-descendants" : "auto"}
      >
        <ScreenBar
          kind="screen"
          title={ios ? null : sitesScreen.title}
          back={{ label: sitesScreen.manage, onPress: onClose }}
          action={
            ios && list.mayCreate
              ? {
                  label: sitesScreen.newSite,
                  align: "end",
                  disabled: !list.createEnabled,
                  onPress: openNew,
                }
              : undefined
          }
        />
        {!ios && notice === "no-connection" ? <NoConnectionBanner /> : null}
        <ScrollView
          keyboardShouldPersistTaps="handled"
          onScroll={showHistory ? activity.onScroll : undefined}
          scrollEventThrottle={100}
          contentContainerStyle={[
            ios ? styles.iosBody : styles.androidBody,
            { paddingBottom: bottomInset + spacing["3xl"] * 2 },
          ]}
        >
          {ios || !barShowsTitle(platform, fontScale) ? (
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
              style={ios ? styles.largeTitle : styles.androidTitle}
            >
              {sitesScreen.title}
            </HumText>
          ) : null}
          {ios && notice === "no-connection" ? (
            <NoConnectionBanner inset />
          ) : null}
          {ios && notice === "load-error" ? (
            <Banner
              icon="alert"
              lead={loadError.title}
              body={loadError.body}
              inset
              action={{ label: loadError.action, onPress: load }}
            />
          ) : null}
          <LocalList
            rows={list.rows}
            name={sitesScreen.title}
            text={(row) =>
              [row.name, row.code, row.time_zone, row.currency].join(" ")
            }
          >
            {(visible) => (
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
                {visible.map((row, i) => (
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
                      people={
                        online?.sites.find((s) => s.id === row.id)?.people
                      }
                      onPress={row.mayEdit ? () => openEdit(row) : undefined}
                    />
                  </Fragment>
                ))}
              </View>
            )}
          </LocalList>
          {showHistory ? (
            <View style={ios && styles.bleed}>
              <HumText
                type="title-section"
                accessibilityRole="header"
                color={colors.textPrimary}
                style={styles.activityHead}
              >
                {activityTabLabel(activity)}
              </HumText>
              <ActivityPanel
                activity={activity}
                access={audit}
                name={onlySite.name}
              />
            </View>
          ) : null}
        </ScrollView>
        {!ios && list.mayCreate ? (
          <View style={[styles.fabSlot, { bottom: bottomInset + spacing.lg }]}>
            <NewSiteFab disabled={!list.createEnabled} onPress={openNew} />
          </View>
        ) : null}
        {!ios && notice === "load-error" ? (
          <Snackbar
            text={`${loadError.title} ${loadError.body}`}
            action={{ label: loadError.action, onPress: load }}
            bottom={
              bottomInset +
              spacing.lg +
              (list.mayCreate ? fabHeight + spacing.lg : 0)
            }
          />
        ) : null}
      </View>
      {form ? (
        <SiteForm
          start={form}
          api={api}
          connected={connected}
          onUnreachable={() => setReach("unreachable")}
          siteName={current?.name ?? ""}
          onDone={changed}
          onRefused={() => changed(null)}
          onLost={onLost}
          onClose={() => setForm(null)}
          tolerance={tolerance}
          backlogLimits={backlogLimits}
          onSettingSaved={() => onChanged(null)}
        />
      ) : null}
    </View>
  );
}

function Row({
  row,
  people,
  onPress,
}: {
  row: SiteRow;
  people?: number;
  onPress?: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const tile = codeTile(colors, scheme, row.current);
  const local = sitesScreen.line(timeZoneLabel(row.time_zone), row.currency);
  const line = [local, people === undefined ? null : sitesScreen.people(people)]
    .filter(Boolean)
    .join(" · ");
  const codeView = (
    <View style={[styles.codeTile, tile.style]}>
      <HumText type="meta" mono color={tile.fg} style={styles.strong}>
        {row.code}
      </HumText>
    </View>
  );
  const text = (
    <View style={large ? styles.stackText : styles.text}>
      <View style={styles.nameLine}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
          style={styles.name}
        >
          {row.name}
        </HumText>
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
      </View>
      <HumText
        type="body"
        color={colors.textSecondary}
        lines={{ normal: 2, large: "wrap" }}
      >
        {local}
      </HumText>
      {people === undefined ? null : (
        <HumText type="meta" color={colors.textSecondary} style={styles.strong}>
          {sitesScreen.people(people)}
        </HumText>
      )}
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
          {codeView}
          {text}
        </View>
      ) : (
        <>
          {codeView}
          {text}
        </>
      )}
      {ios && onPress ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

const fabHeight = touchTarget.android.size + spacing.sm;

function NewSiteFab({
  disabled,
  onPress,
}: {
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, scheme } = useShell();
  return (
    <Press
      label={sitesScreen.newSite}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[
        styles.fab,
        {
          minHeight: fabHeight,
          backgroundColor: colors.ctaPrimaryBg,
          opacity: disabled ? disabledOpacity : 1,
          boxShadow: scheme === "dark" ? undefined : shadows.light.float,
        },
      ]}
    >
      <Icon name="plus" size={24} strokeWidth={2} color={colors.ctaPrimaryFg} />
      <HumText
        type="body-large"
        color={colors.ctaPrimaryFg}
        style={styles.strong}
      >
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
  androidTitle: { marginHorizontal: spacing.lg },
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
  nameLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    rowGap: 2,
  },
  name: { flexShrink: 1 },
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
  bleed: { marginHorizontal: -spacing.lg },
  activityHead: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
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
