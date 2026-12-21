import {
  dayWithYear,
  mayMakeRoleEdit,
  openRoleEdit,
  type PersonDetail,
  type PersonRow,
  type PersonWithLink,
  type RoleEdit,
  roleEditChange,
  roleName,
  siteClock,
  siteToday,
  spokenText,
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
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { LocalList } from "../shell/LocalList";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, ShellProvider, useShell } from "../shell/ui";
import { Banner, Snackbar } from "../sites/ui";
import type { PeopleAnswer, PeopleApi } from "./api.ts";
import {
  addPerson,
  endAccess,
  linkStep,
  noConnection,
  peopleScreen,
  personScreen,
  refusedAction,
  roleSheet,
} from "./copy.ts";
import { GuestEndDate } from "./GuestEndDate";
import {
  companyRequesterRefused,
  companyRequesterText,
  endAccessBody,
  endingRoles,
  expiredInvite,
  firstName,
  linkUrl,
  mayEndAccess,
  type Outcome,
  outcome,
  type PeopleMemory,
  requesterRefused,
  shareableLink,
  shortDate,
  signInLock,
  siteChips,
} from "./model.ts";
import { PersonAdded } from "./PersonAdded";
import { RolesSheet } from "./RolesSheet";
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
import { useMailOn } from "./useMailOn.ts";

type Working = "link" | "end" | "restore" | "unlock" | "roles" | null;

const NOTICE_MS = 4000;

export function PersonScreen({
  id,
  row,
  site,
  server,
  organisation,
  api,
  live,
  memory,
  onRefused,
  onUnreachable,
  onChanged,
  onPerson,
  onRestored,
  onLost,
  onBack,
  audit = null,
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
  memory: PeopleMemory;
  onRefused: (action: string) => void;
  onUnreachable: () => void;
  /** The person changed: the list loads again. */
  onChanged: () => void;
  onPerson: (person: PersonDetail) => void;
  onRestored: (result: PersonWithLink) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onBack: () => void;
  /** Hum's audit trail at this site: the person's Activity. */
  audit?: AuditAccess | null;
}) {
  const { colors, platform, scheme } = useShell();
  const activity = useRecordActivity(audit, "person", id);
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const [detail, setDetail] = useState<PersonDetail | null>(
    () => memory.people.get(id) ?? null,
  );
  const mailOn = useMailOn(api, site.id);
  const [working, setWorking] = useState<Working>(null);
  const [restoreEndsOn, setRestoreEndsOn] = useState("");
  const [editing, setEditing] = useState<RoleEdit | null>(null);
  const [shared, setShared] = useState(false);
  // A new link Hum is emailing (#413): its step shows over the page.
  const [emailed, setEmailed] = useState<PersonWithLink | null>(null);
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
        case "last_admin":
          setNotice(roleSheet.lastAdmin);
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
      // An open role sheet closes on any answer but no connection.
      if (result.kind !== "unreachable") setEditing(null);
      if (result.kind === "stale") {
        if (
          answer.kind === "refused" &&
          answer.error.error === "roles_changed"
        ) {
          setNotice(roleSheet.staleRoles);
          callbacks.current.onChanged();
        }
        return load();
      }
      // Sign-in was turned off at the site since the screen loaded: the
      // reload drops Requester from what the sheet offers (#287).
      if (requesterRefused(answer)) {
        setNotice(addPerson.problems.requesterNoSignIn);
        return load();
      }
      // Their roles changed elsewhere since the screen loaded (#287).
      const mixed = companyRequesterRefused(answer);
      if (mixed && detail) {
        setNotice(companyRequesterText(detail, mixed));
        return load();
      }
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
      () => api.issueLink(id, site.id),
      (result) => {
        keep(result.person);
        if (result.emailing) return setEmailed(result);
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
      () => api.restore(id, site.id, detail?.guest ? restoreEndsOn : undefined),
      (result) => {
        keep(result.person);
        onRestored(result);
      },
    );

  const saveRoles = (edit: RoleEdit) => {
    if (!detail) return;
    act(
      "roles",
      refusedAction.roles,
      () => api.changeRoles(id, roleEditChange(edit)),
      ({ person }) => {
        if (!person) return callbacks.current.onBack();
        keep(person);
        setNotice(roleSheet.changed(firstName(person.name)));
      },
    );
  };
  const openEdit = (target: Parameters<typeof openRoleEdit>[1]) => {
    if (detail && live && !working) setEditing(openRoleEdit(detail, target));
  };
  const shownEdit =
    editing && detail && live && mayMakeRoleEdit(detail, editing)
      ? editing
      : null;

  const shown = detail ?? row;
  const first = shown ? firstName(shown.name) : "";
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const ended = detail?.access === "ended";
  const mayRestore = live && ended && detail.may_act;
  const today = siteToday(new Date(), site.time_zone);
  const lock = shown ? signInLock(shown, live, new Date()) : null;
  useLockExpiry(lock?.until ?? null);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <PeopleHeader
        title={ios ? null : personScreen.title}
        backLabel={peopleScreen.title}
        onBack={onBack}
      />
      <PinnedBarScope
        bar={
          mayRestore && (!detail.guest || restoreEndsOn >= today) ? (
            <PinnedPrimary
              helper={personScreen.ended.restoreHelp(first, mailOn)}
              label={personScreen.ended.restore}
              busy={working === "restore"}
              background={background}
              onPress={restore}
            />
          ) : null
        }
      >
        {(clearance) => (
          <ScrollView
            onScroll={audit?.maySee ? activity.onScroll : undefined}
            scrollEventThrottle={100}
            contentContainerStyle={[
              styles.body,
              { paddingBottom: clearance ?? bottomInset + spacing["3xl"] },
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
              <Ended detail={detail} />
            ) : detail ? (
              <Current
                detail={detail}
                live={live}
                working={working}
                shared={shared}
                onShare={share}
                onEnd={end}
                onEdit={openEdit}
              />
            ) : null}
            {mayRestore && detail.guest ? (
              <GuestEndDate
                today={today}
                value={restoreEndsOn}
                onChange={setRestoreEndsOn}
              />
            ) : null}
            {audit?.maySee && shown ? (
              <View style={[styles.section, styles.bleed]}>
                <View style={styles.activityTitle}>
                  <SectionTitle title={activityTabLabel(activity)} />
                </View>
                <ActivityPanel
                  activity={activity}
                  access={audit}
                  name={shown.name}
                />
              </View>
            ) : null}
          </ScrollView>
        )}
      </PinnedBarScope>
      {notice ? (
        <Snackbar text={notice} bottom={bottomInset + spacing.lg} />
      ) : null}
      {shownEdit && detail ? (
        <RolesSheet
          person={detail}
          edit={shownEdit}
          live={live}
          busy={working === "roles"}
          onEdit={setEditing}
          onSave={saveRoles}
          onClose={() => {
            if (working !== "roles") setEditing(null);
          }}
        />
      ) : null}
      {emailed ? (
        <PersonAdded
          result={emailed}
          via="link"
          server={server}
          organisation={organisation}
          onDone={() => setEmailed(null)}
        />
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
  const { colors, platform, fontScale, scheme } = useShell();
  const large = fontScale >= largeTextScale;
  const ios = platform === "ios";
  return (
    <View style={styles.section}>
      <View
        style={[
          styles.lockCard,
          {
            backgroundColor:
              scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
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
              <ActivityIndicator size="small" color={colors.textPrimary} />
            ) : (
              <HumText
                type="body-large"
                color={colors.textPrimary}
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
  chips,
  muted,
  onChange,
}: {
  site: { code: string; name: string };
  chips: ReturnType<typeof siteChips>;
  muted?: boolean;
  /** Opens the role sheet; only for an Admin at this site, online. */
  onChange?: () => void;
}) {
  const { colors } = useShell();
  const label = [site.name, ...chips.map((c) => c.label)].join(", ");
  const body = (
    <>
      {/* The hairline mono site badge for every site, open or not (#372). */}
      <CodeTile code={site.code} current={false} hairline />
      <View style={styles.siteText}>
        <HumText type="body-large" color={colors.textPrimary}>
          {site.name}
        </HumText>
        {chips.length > 0 ? <Chips chips={chips} muted={muted} /> : null}
      </View>
    </>
  );
  if (!onChange)
    return (
      <View
        accessible
        accessibilityLabel={spokenText(label)}
        style={styles.siteRow}
      >
        {body}
      </View>
    );
  return (
    <Press
      label={label}
      hint={roleSheet.changeAt(site.name)}
      onPress={onChange}
      style={styles.siteRow}
    >
      {body}
      <Icon
        name="chevron-right"
        size={iconSize.standard}
        color={colors.textMuted}
      />
    </Press>
  );
}

function CompanyRow({
  role,
  title,
  dashed,
  onChange,
}: {
  role: string | null;
  title: string;
  dashed?: boolean;
  /** Opens the role sheet; only for a company-level Admin, online. */
  onChange?: () => void;
}) {
  const { colors, platform } = useShell();
  const body = (
    <>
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
    </>
  );
  if (!onChange)
    return (
      <View accessible style={styles.siteRow}>
        {body}
      </View>
    );
  return (
    <Press
      label={[title, role].join(", ")}
      hint={roleSheet.changeCompany}
      onPress={onChange}
      style={styles.siteRow}
    >
      {body}
      <Icon
        name="chevron-right"
        size={iconSize.standard}
        color={colors.textMuted}
      />
    </Press>
  );
}

function Current({
  detail,
  live,
  working,
  shared,
  onShare,
  onEnd,
  onEdit,
}: {
  detail: PersonDetail;
  live: boolean;
  working: Working;
  shared: boolean;
  onShare: () => void;
  onEnd: () => void;
  onEdit: (
    target: { scope: "company" } | { scope: "site"; site_id: string },
  ) => void;
}) {
  const { colors, scheme } = useShell();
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
              backgroundColor:
                scheme === "dark"
                  ? colors.surfaceElevated
                  : colors.surfaceSubtle,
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
            title={
              detail.company_role
                ? roleName(detail.company_role)
                : personScreen.none
            }
            role={
              detail.company_role
                ? personScreen.companyApplies
                : personScreen.noCompanyRole
            }
            onChange={
              live && detail.may_edit_company_role
                ? () => onEdit({ scope: "company" })
                : undefined
            }
          />
        </Card>
      </View>
      {detail.sites.length > 0 || (live && detail.addable_sites.length > 0) ? (
        <View style={styles.section}>
          <SectionTitle
            title={personScreen.rolesBySite}
            aside={personScreen.moreThanOne}
          />
          <LocalList
            key={detail.id}
            rows={[
              ...detail.sites.map((site) => ({
                ...site,
                assigned: true as const,
              })),
              ...(live
                ? detail.addable_sites.map((site) => ({
                    ...site,
                    assigned: false as const,
                  }))
                : []),
            ]}
            name={personScreen.rolesBySite}
            text={(site) => [site.code, site.name].join(" ")}
          >
            {(sites) => (
              <Card>
                {sites.map((site) =>
                  site.assigned ? (
                    <SiteRow
                      key={site.id}
                      site={site}
                      chips={siteChips(detail, site.roles)}
                      onChange={
                        live && site.may_edit
                          ? () => onEdit({ scope: "site", site_id: site.id })
                          : undefined
                      }
                    />
                  ) : (
                    <ActionRow
                      key={site.id}
                      icon="plus"
                      label={roleSheet.giveAt(site.name)}
                      onPress={() =>
                        onEdit({ scope: "site", site_id: site.id })
                      }
                    />
                  ),
                )}
              </Card>
            )}
          </LocalList>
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

function Ended({ detail }: { detail: PersonDetail }) {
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
              {detail.guest?.ended_reason
                ? peopleScreen.guestEnded[detail.guest.ended_reason]
                : personScreen.ended.body(first, detail.ended.by_name)}
            </HumText>
          </View>
        </View>
      ) : null}
      {detail.guest && !detail.ended ? (
        <HumText type="body" color={colors.textSecondary}>
          {peopleScreen.guestAt(
            detail.guest.site.name,
            dayWithYear(detail.guest.ends_on),
          )}
        </HumText>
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
  const { platform, reduceMotion } = useShell();
  return (
    <Modal
      transparent
      animationType={reduceMotion ? "none" : "fade"}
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
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const { height } = useWindowDimensions();
  const ios = platform === "ios";
  const lines = endingRoles(detail);
  const tray =
    scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle;
  const button = {
    minHeight: ios
      ? controlHeight.native.buttonPinned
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
            maxHeight: height - topInset - spacing.lg,
            paddingBottom: bottomInset + spacing.lg,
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
          {endAccessBody(detail)}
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
            color={scheme === "dark" ? colors.inverseBg : colors.textOnFill}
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
  bleed: { marginHorizontal: -spacing.lg },
  activityTitle: { paddingHorizontal: spacing.lg },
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
