import type { SessionView, SiteDetails, SitesView } from "@hum/session";
import { disabledOpacity, shadows, spacing } from "@hum/tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { fabHeight, Section, Tag } from "../asset-types/ui";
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
import { barShowsTitle, screenMargin } from "../shell/layout.ts";
import type { Connection } from "../shell/sync.ts";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { ListRow } from "../work-orders/blocks";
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
  const { colors, platform, fontScale } = useShell();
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
  const background = colors.canvas;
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
                  link: true,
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
            styles.body,
            ios ? null : styles.androidBody,
            { paddingBottom: bottomInset + spacing["3xl"] * 2 },
          ]}
        >
          {ios || !barShowsTitle(platform, fontScale) ? (
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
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
              <Section flush>
                {visible.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    people={online?.sites.find((s) => s.id === row.id)?.people}
                    onPress={row.mayEdit ? () => openEdit(row) : undefined}
                  />
                ))}
              </Section>
            )}
          </LocalList>
          {showHistory ? (
            <View style={styles.bleed}>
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
  const { colors, type } = useShell();
  const local = sitesScreen.line(timeZoneLabel(row.time_zone), row.currency);
  const count = people === undefined ? null : sitesScreen.people(people);
  const quiet = {
    type: "body",
    text: type.rowMeta,
    color: colors.textSecondary,
  } as const;
  return (
    <ListRow
      leading={<RecordTag code={row.code} />}
      title={row.name}
      titleLines={2}
      under={
        <HumText {...quiet} lines={{ normal: 2, large: "wrap" }}>
          {local}
        </HumText>
      }
      state={row.current ? <Tag label={sitesScreen.current} /> : null}
      label={[
        row.name,
        row.code,
        [local, count].filter(Boolean).join(" · "),
        row.current ? sitesScreen.current : null,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
    >
      {count ? <HumText {...quiet}>{count}</HumText> : null}
    </ListRow>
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
  body: { paddingHorizontal: screenMargin, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm },
  bleed: { marginHorizontal: -screenMargin },
  activityHead: { paddingHorizontal: screenMargin, paddingBottom: spacing.sm },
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
