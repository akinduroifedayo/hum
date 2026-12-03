import {
  type PersonDetail,
  type PersonRow,
  type PersonWithLink,
  siteClock,
} from "@hum/session";
import {
  controlHeight,
  iconSize,
  nativeSheet,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import type { ShellStatus } from "../shell/sync.ts";
import { HumText, Press, ShellProvider, useShell } from "../shell/ui";
import { Banner, Snackbar } from "../sites/ui";
import type { PeopleAnswer, PeopleApi } from "./api.ts";
import {
  endAccess,
  linkStep,
  noConnection,
  peopleScreen,
  personScreen,
  refusedAction,
} from "./copy.ts";
import {
  endingRoles,
  expiredInvite,
  firstName,
  linkUrl,
  mayEndAccess,
  type Outcome,
  outcome,
  type PeopleMemory,
  shareableLink,
  shortDate,
  signInLock,
  siteChips,
} from "./model.ts";
import {
  ActionRow,
  Avatar,
  Badge,
  Card,
  Chips,
  CodeTile,
  IconTile,
  PeopleHeader,
  PinnedPrimary,
  SectionTitle,
  shareLink,
} from "./ui";

type Working = "link" | "end" | "restore" | "unlock" | null;

const NOTICE_MS = 4000;

export function PersonScreen({
  id,
  row,
  site,
  server,
  organisation,
  api,
  live,
  status,
  memory,
  onRefused,
  onUnreachable,
  onChanged,
  onPerson,
  onRestored,
  onLost,
  onBack,
}: {
  id: string;
  /** The list row it opened from, shown until the page loads. */
  row: PersonRow | null;
  site: { id: string; time_zone: string };
  server: string;
  organisation: string;
  api: PeopleApi;
  /** The list has the latest answer: changes may be offered. */
  live: boolean;
  status: ShellStatus;
  memory: PeopleMemory;
  onRefused: (action: string) => void;
  onUnreachable: () => void;
  /** The person changed: the list loads again. */
  onChanged: () => void;
  onPerson: (person: PersonDetail) => void;
  onRestored: (result: PersonWithLink) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onBack: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const insets = useSafeAreaInsets();
  const ios = platform === "ios";
  const [detail, setDetail] = useState<PersonDetail | null>(
    () => memory.people.get(id) ?? null,
  );
  const [working, setWorking] = useState<Working>(null);
  const [shared, setShared] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const detailRequest = useRef(0);
  const callbacks = useRef({
    onRefused,
    onUnreachable,
    onChanged,
    onPerson,
    onLost,
    onBack,
  });
  callbacks.current = {
    onRefused,
    onUnreachable,
    onChanged,
    onPerson,
    onLost,
    onBack,
  };

  const keep = useCallback(
    (person: PersonDetail) => {
      memory.people.set(person.id, person);
      setDetail(person);
      callbacks.current.onPerson(person);
    },
    [memory],
  );

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  /** Handles a refusal, a lost session or no connection; true on success. */
  const settle = useCallback(
    <T,>(
      result: Outcome<T>,
      action: string,
    ): result is { kind: "ok"; value: T } => {
      const on = callbacks.current;
      switch (result.kind) {
        case "ok":
          return true;
        case "refused":
          on.onRefused(action);
          break;
        case "lost":
          on.onLost(result.error);
          break;
        case "unreachable":
          on.onUnreachable();
          break;
      }
      return false;
    },
    [],
  );

  const load = useCallback(() => {
    const request = ++detailRequest.current;
    api.detail(id).then((answer) => {
      if (request !== detailRequest.current) return;
      const result = outcome(answer);
      if (result.kind === "stale") {
        callbacks.current.onChanged();
        return callbacks.current.onBack();
      }
      if (settle(result, refusedAction.open)) keep(result.value);
    });
  }, [api, id, keep, settle]);

  useEffect(() => {
    if (live) load();
  }, [live, load]);

  const act = <T,>(
    which: Exclude<Working, null>,
    action: string,
    send: () => Promise<PeopleAnswer<T>>,
    done: (value: T) => void,
  ) => {
    if (!live || working) return;
    setWorking(which);
    send().then((answer) => {
      setWorking(null);
      const result = outcome(answer);
      if (result.kind === "stale") return load();
      if (!settle(result, action)) return;
      detailRequest.current++;
      callbacks.current.onChanged();
      done(result.value);
    });
  };

  const share = () =>
    act(
      "link",
      refusedAction.link,
      () => api.issueLink(id),
      (result) => {
        keep(result.person);
        shareLink(
          linkUrl(server, result.link),
          linkStep.shareTitle(organisation),
        ).then(setShared);
      },
    );
  const end = () => {
    act("end", refusedAction.end, () => api.endAccess(id), keep);
  };
  const unlock = () =>
    act(
      "unlock",
      refusedAction.unlock,
      () => api.unlock(id),
      (person) => {
        keep(person);
        setNotice(personScreen.locked.unlocked(firstName(person.name)));
      },
    );
  const restore = () =>
    act(
      "restore",
      refusedAction.restore,
      () => api.restore(id),
      (result) => {
        keep(result.person);
        onRestored(result);
      },
    );

  const shown = detail ?? row;
  const first = shown ? firstName(shown.name) : "";
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const ended = detail?.access === "ended";
  const mayRestore = live && ended && detail.may_act;
  const lock = shown ? signInLock(shown, live, new Date()) : null;
  useLockExpiry(lock?.until ?? null);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <PeopleHeader
        title={ios ? null : personScreen.title}
        backLabel={personScreen.back}
        status={status}
        onBack={onBack}
      />
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: insets.bottom + spacing["3xl"] },
        ]}
      >
        {shown ? (
          <View style={styles.header}>
            <Avatar
              initials={shown.initials}
              access={shown.access}
              variant="detail"
              onCanvas
            />
            <View style={styles.fill}>
              <HumText
                type="title-page"
                color={colors.textPrimary}
                accessibilityRole="header"
                style={ios ? styles.strong : styles.regular}
              >
                {shown.name}
              </HumText>
              <HumText type="body" color={colors.textSecondary}>
                {shown.email}
              </HumText>
            </View>
            {shown.access === "invited" ? (
              <Badge label={peopleScreen.invited} />
            ) : shown.access === "active" && !ios ? (
              <Badge label={personScreen.active} />
            ) : null}
          </View>
        ) : null}
        {lock ? (
          <LockCard
            first={first}
            lockedTime={siteClock(lock.until, site.time_zone)}
            mayAct={shown?.may_act ?? false}
            mayUnlock={lock.mayUnlock}
            busy={working === "unlock"}
            onUnlock={unlock}
          />
        ) : null}
        {live ? null : (
          <Banner
            icon="no-connection"
            lead={noConnection.title}
            body={lock ? personScreen.locked.offline : noConnection.body}
            inset
            stacked
          />
        )}
        {detail && ended ? (
          <Ended detail={detail} siteId={site.id} />
        ) : detail ? (
          <Current
            detail={detail}
            siteId={site.id}
            live={live}
            working={working}
            shared={shared}
            onShare={share}
            onEnd={end}
          />
        ) : null}
      </ScrollView>
      {mayRestore ? (
        <PinnedPrimary
          helper={personScreen.ended.restoreHelp(first)}
          label={personScreen.ended.restore}
          busy={working === "restore"}
          bottom={insets.bottom + spacing.sm}
          onPress={restore}
        />
      ) : null}
      {notice ? (
        <Snackbar text={notice} bottom={insets.bottom + spacing.lg} />
      ) : null}
    </View>
  );
}

export function useLockExpiry(until: string | null) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(rerender, Date.parse(until) - Date.now() + 1);
    return () => clearTimeout(timer);
  }, [until]);
}

function LockCard({
  first,
  lockedTime,
  mayAct,
  mayUnlock,
  busy,
  onUnlock,
}: {
  first: string;
  lockedTime: string;
  mayAct: boolean;
  mayUnlock: boolean;
  busy: boolean;
  onUnlock: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const ios = platform === "ios";
  return (
    <View style={styles.section}>
      <View
        style={[
          styles.lockCard,
          {
            backgroundColor: colors.surfaceSubtle,
            borderColor: colors.hairline,
          },
        ]}
      >
        <View accessible style={[styles.lockStatus, large && styles.stacked]}>
          <Icon
            name="lock"
            size={iconSize.standard}
            color={colors.textSecondary}
          />
          <View style={[styles.lockCopy, !large && styles.fill]}>
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.strong}
            >
              {personScreen.locked.title(lockedTime)}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {personScreen.locked.body(lockedTime)}
            </HumText>
            {mayAct ? null : (
              <HumText type="body" color={colors.textSecondary}>
                {personScreen.locked.sooner(first)}
              </HumText>
            )}
          </View>
        </View>
        {mayUnlock ? (
          <Press
            label={personScreen.locked.unlock}
            state={{ busy }}
            onPress={busy ? undefined : onUnlock}
            style={[
              styles.unlock,
              !ios && !large && styles.unlockAndroid,
              ios && [styles.unlockIos, { borderTopColor: colors.hairline }],
              { minHeight: touchTarget[platform].size },
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={colors.focus} />
            ) : (
              <HumText
                type="body-large"
                color={colors.focus}
                style={styles.strong}
              >
                {personScreen.locked.unlock}
              </HumText>
            )}
          </Press>
        ) : null}
      </View>
      {mayAct ? null : (
        <HumText type="meta" color={colors.textMuted}>
          {personScreen.locked.onlyAdmin(first)}
        </HumText>
      )}
    </View>
  );
}

function SiteRow({
  site,
  current,
  chips,
  muted,
}: {
  site: { code: string; name: string };
  current: boolean;
  chips: ReturnType<typeof siteChips>;
  muted?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={[site.name, ...chips.map((c) => c.label)].join(", ")}
      style={styles.siteRow}
    >
      <CodeTile code={site.code} current={current} />
      <View style={styles.siteText}>
        <HumText type="body-large" color={colors.textPrimary}>
          {site.name}
        </HumText>
        {chips.length > 0 ? <Chips chips={chips} muted={muted} /> : null}
      </View>
    </View>
  );
}

function CompanyRow({
  role,
  title,
  dashed,
}: {
  role: string | null;
  title: string;
  dashed?: boolean;
}) {
  const { colors, platform } = useShell();
  return (
    <View accessible style={styles.siteRow}>
      {dashed || platform === "ios" ? (
        <IconTile name="house" dashed={dashed} />
      ) : null}
      <View style={styles.fill}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={!dashed && platform === "ios" && styles.medium}
        >
          {title}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {role}
        </HumText>
      </View>
    </View>
  );
}

function Current({
  detail,
  siteId,
  live,
  working,
  shared,
  onShare,
  onEnd,
}: {
  detail: PersonDetail;
  siteId: string;
  live: boolean;
  working: Working;
  shared: boolean;
  onShare: () => void;
  onEnd: () => void;
}) {
  const { colors } = useShell();
  const first = firstName(detail.name);
  const kind = live ? shareableLink(detail) : null;
  const expired = kind ? expiredInvite(detail) : null;
  const mayEnd = mayEndAccess(detail, live);
  const shareLabel = shared
    ? personScreen.shared
    : kind === "invite"
      ? personScreen.shareInvite
      : personScreen.shareReset;
  return (
    <>
      {expired ? (
        <View
          style={[
            styles.tray,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.hairline,
            },
          ]}
        >
          <View style={styles.trayHead}>
            <Icon
              name="clock"
              size={iconSize.standard}
              color={colors.textSecondary}
            />
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={[styles.fill, styles.strong]}
            >
              {personScreen.inviteExpired.title(first, shortDate(expired))}
            </HumText>
          </View>
          <HumText type="body" color={colors.textSecondary}>
            {personScreen.inviteExpired.body(first)}
          </HumText>
          <Card>
            <ActionRow
              icon="share"
              label={
                shared ? personScreen.shared : personScreen.inviteExpired.action
              }
              busy={working === "link"}
              done={shared}
              onPress={onShare}
            />
          </Card>
          <HumText type="meta" color={colors.textMuted}>
            {personScreen.inviteExpired.help}
          </HumText>
        </View>
      ) : null}
      <View style={styles.section}>
        <SectionTitle title={personScreen.companyRole} />
        <Card>
          <CompanyRow
            title={detail.company_role ?? personScreen.none}
            role={
              detail.company_role
                ? personScreen.companyApplies
                : personScreen.noCompanyRole
            }
          />
        </Card>
      </View>
      {detail.sites.length > 0 ? (
        <View style={styles.section}>
          <SectionTitle
            title={personScreen.rolesBySite}
            aside={personScreen.moreThanOne}
          />
          <Card>
            {detail.sites.map((site) => (
              <SiteRow
                key={site.id}
                site={site}
                current={site.id === siteId}
                chips={siteChips(detail, site.roles)}
              />
            ))}
          </Card>
        </View>
      ) : null}
      {(kind && !expired) || mayEnd ? (
        <View style={styles.section}>
          <SectionTitle title={personScreen.signIn} />
          <Card>
            {kind && !expired ? (
              <ActionRow
                icon="share"
                label={shareLabel}
                busy={working === "link"}
                done={shared}
                onPress={onShare}
              />
            ) : null}
            {mayEnd ? (
              <EndAccessAction
                detail={detail}
                busy={working === "end"}
                onEnd={onEnd}
              />
            ) : null}
          </Card>
        </View>
      ) : null}
    </>
  );
}

function EndAccessAction({
  detail,
  busy,
  onEnd,
}: {
  detail: PersonDetail;
  busy: boolean;
  onEnd: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <ActionRow
        icon="ban"
        label={personScreen.endAccess}
        danger
        busy={busy}
        onPress={() => setConfirming(true)}
      />
      {confirming ? (
        <EndAccessSheet
          detail={detail}
          onEnd={() => {
            setConfirming(false);
            onEnd();
          }}
          onKeep={() => setConfirming(false)}
        />
      ) : null}
    </>
  );
}

function Ended({ detail, siteId }: { detail: PersonDetail; siteId: string }) {
  const { colors, scheme } = useShell();
  const first = firstName(detail.name);
  return (
    <>
      {detail.ended ? (
        <View
          accessible
          style={[
            styles.note,
            {
              backgroundColor: colors.surface,
              borderColor: scheme === "dark" ? colors.hairline : "transparent",
            },
          ]}
        >
          <Icon
            name="ban"
            size={iconSize.standard}
            color={colors.textSecondary}
          />
          <View style={styles.fill}>
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.strong}
            >
              {personScreen.ended.title(shortDate(detail.ended.at))}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {personScreen.ended.body(first, detail.ended.by_name)}
            </HumText>
          </View>
        </View>
      ) : null}
      <View style={styles.section}>
        <SectionTitle
          title={personScreen.ended.rolesHad(first)}
          aside={personScreen.ended.restoredWith}
        />
        <Card>
          {detail.sites
            .filter((site) => site.roles.length > 0)
            .map((site) => (
              <SiteRow
                key={site.id}
                site={site}
                current={site.id === siteId}
                chips={site.roles.map((label) => ({ label, inherited: false }))}
                muted
              />
            ))}
          <CompanyRow
            title={personScreen.companyRole}
            role={detail.company_role ?? personScreen.none}
            dashed
          />
        </Card>
      </View>
    </>
  );
}

/** The bottom confirm sheet for ending access (51-32). */
function EndAccessSheet({
  detail,
  onEnd,
  onKeep,
}: {
  detail: PersonDetail;
  onEnd: () => void;
  onKeep: () => void;
}) {
  const { platform } = useShell();
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onKeep}
    >
      <ShellProvider platform={platform}>
        <EndAccessBody detail={detail} onEnd={onEnd} onKeep={onKeep} />
      </ShellProvider>
    </Modal>
  );
}

function EndAccessBody({
  detail,
  onEnd,
  onKeep,
}: {
  detail: PersonDetail;
  onEnd: () => void;
  onKeep: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const ios = platform === "ios";
  const lines = endingRoles(detail);
  const tray =
    scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle;
  const button = {
    minHeight: ios
      ? controlHeight.native.buttonFloor
      : touchTarget.android.size,
    borderRadius: ios ? radius.lg : radius.pill,
  };
  return (
    <View style={styles.scrim}>
      <Pressable
        accessible={false}
        style={[StyleSheet.absoluteFill, { backgroundColor: shadows.scrim }]}
        onPress={onKeep}
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            maxHeight: height - insets.top - spacing.lg,
            paddingBottom: insets.bottom + spacing.lg,
          },
        ]}
      >
        <View
          style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
        />
        <HumText
          type="title-page"
          color={colors.textPrimary}
          accessibilityRole="header"
          style={styles.strong}
        >
          {endAccess.title(detail.name)}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {endAccess.body(firstName(detail.name))}
        </HumText>
        {lines.length > 0 ? (
          <ScrollView
            style={[styles.ending, { backgroundColor: tray }]}
            contentContainerStyle={styles.endingContent}
          >
            <HumText type="meta" color={colors.textSecondary}>
              {endAccess.rolesThatEnd}
            </HumText>
            {lines.map((line) => (
              <HumText key={line} type="body" color={colors.textPrimary}>
                {line}
              </HumText>
            ))}
          </ScrollView>
        ) : null}
        <Press
          label={endAccess.confirm}
          onPress={onEnd}
          style={[
            styles.sheetButton,
            button,
            { backgroundColor: colors.redline },
          ]}
        >
          <HumText
            type="body-large"
            color={scheme === "dark" ? colors.dock : colors.ctaPrimaryFg}
            style={styles.sheetButtonLabel}
          >
            {endAccess.confirm}
          </HumText>
        </Press>
        <Press
          label={endAccess.keep}
          onPress={onKeep}
          style={[styles.sheetButton, button, { backgroundColor: tray }]}
        >
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.sheetButtonLabel}
          >
            {endAccess.keep}
          </HumText>
        </Press>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  regular: { fontWeight: "400" },
  body: {
    gap: spacing.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  section: { gap: spacing.sm },
  siteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  siteText: { flex: 1, gap: spacing.sm },
  tray: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  trayHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lockCard: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  lockStatus: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    padding: spacing.lg,
  },
  lockCopy: { gap: spacing.unit },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  unlock: {
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  unlockAndroid: { alignSelf: "flex-end", marginBottom: spacing.sm },
  unlockIos: { borderTopWidth: StyleSheet.hairlineWidth },
  note: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scrim: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopLeftRadius: nativeSheet.androidRadius,
    borderTopRightRadius: nativeSheet.androidRadius,
  },
  handle: {
    alignSelf: "center",
    width: nativeSheet.handleWidth,
    height: nativeSheet.handleHeight,
    borderRadius: nativeSheet.handleHeight / 2,
    marginBottom: spacing.sm,
  },
  ending: { flexGrow: 0, flexShrink: 1, borderRadius: radius.md },
  endingContent: { gap: spacing.unit, padding: spacing.md },
  sheetButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  sheetButtonLabel: { fontWeight: "600", textAlign: "center" },
});
