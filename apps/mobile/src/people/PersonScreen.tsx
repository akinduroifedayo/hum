import {
  dayWithYear,
  mayMakeRoleEdit,
  type NotInvitedPerson,
  openRoleEdit,
  type PersonDetail,
  type PersonRow,
  type PersonWithLink,
  type RoleEdit,
  roleEditChange,
  roleName,
  siteClock,
  siteToday,
} from "@hum/session";
import { iconSize, nativeSheet, spacing } from "@hum/tokens";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Section, Tag } from "../asset-types/ui";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { ActionButton } from "../shell/action-button";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { LocalList } from "../shell/LocalList";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { PinnedBarScope } from "../shell/pinned-bar";
import {
  SheetCard,
  type SheetMotion,
  SheetScrim,
  useSheetMotion,
} from "../shell/sheet-motion";
import {
  HumText,
  LargeTitle,
  RecordTag,
  ShellProvider,
  useShell,
} from "../shell/ui";
import { Modal } from "../shell/window";
import { Banner, Snackbar } from "../sites/ui";
import { ListRow, Notice, Panel } from "../work-orders/blocks";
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
  importedNote,
  linkUrl,
  mayEndAccess,
  type Outcome,
  outcome,
  type PeopleMemory,
  pageMeta,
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
  PeopleHeader,
  PinnedPrimary,
  RoleWords,
  shareLink,
} from "./ui";
import { useMailOn } from "./useMailOn.ts";

type Working = "link" | "end" | "restore" | "unlock" | "roles" | null;

const NOTICE_MS = 4000;

function PersonHeading({
  shown,
  role,
}: {
  shown: PersonDetail | PersonRow | NotInvitedPerson;
  role?: string;
}) {
  const { colors, platform, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const ios = platform === "ios";
  return (
    <View style={[styles.header, large && styles.stacked]}>
      <Avatar
        initials={shown.initials}
        access={shown.access}
        variant="detail"
      />
      <View style={[styles.who, large ? null : styles.fill]}>
        <LargeTitle text={shown.name} kind="record" />
        {role ? (
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textPrimary}
          >
            {role}
          </HumText>
        ) : null}
        {shown.email ? (
          <HumText type="body" color={colors.textSecondary}>
            {shown.email}
          </HumText>
        ) : null}
        {shown.access === "invited" || shown.access === "not_invited" ? (
          <Tag
            icon="person-plus"
            label={
              shown.access === "invited"
                ? peopleScreen.invited
                : peopleScreen.notInvited
            }
          />
        ) : shown.access === "active" && !ios ? (
          <Tag icon="check" label={personScreen.active} />
        ) : null}
      </View>
    </View>
  );
}

export function ImportedPersonScreen({
  row,
  timeZone,
  onBack,
}: {
  row: NotInvitedPerson;
  timeZone: string;
  onBack: () => void;
}) {
  const { colors, platform } = useShell();
  const bottomInset = useBottomInset();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}>
      <PeopleHeader
        title={platform === "ios" ? null : personScreen.title}
        backLabel={peopleScreen.title}
        onBack={onBack}
      />
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottomInset + spacing["3xl"] },
        ]}
      >
        <PersonHeading shown={row} />
        <Notice
          icon="info"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          title={peopleScreen.notYet}
          body={importedNote(row, timeZone)}
        />
      </ScrollView>
    </View>
  );
}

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
  const { colors, platform } = useShell();
  const activity = useRecordActivity(audit, "person", id);
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const saved = memory.site(site.id);
  const details = saved.details;
  const [detail, setDetail] = useState<PersonDetail | null>(
    () => details.people.get(id) ?? null,
  );
  const mailOn = useMailOn(api, site.id);
  const [working, setWorking] = useState<Working>(null);
  const [restoreEndsOn, setRestoreEndsOn] = useState("");
  const [editing, setEditing] = useState<RoleEdit | null>(null);
  /** The edit a save that Hum never answered sent. */
  const [sentRoles, setSentRoles] = useState<RoleEdit | null>(null);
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
      details.people.set(person.id, person);
      setDetail(person);
      callbacks.current.onPerson(person);
    },
    [details],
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
      if (!saved.current(details) || request !== detailRequest.current) return;
      const result = outcome(answer);
      if (result.kind === "stale") {
        callbacks.current.onChanged();
        return callbacks.current.onBack();
      }
      if (settle(result, refusedAction.open)) keep(result.value);
    });
  }, [api, id, keep, settle, saved, details]);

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
      if (!saved.current(details)) return;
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
      async () => {
        const answer = await api.changeRoles(id, roleEditChange(edit));
        if (answer.kind === "unreachable") setSentRoles(edit);
        return answer;
      },
      ({ person }) => {
        if (!person) return callbacks.current.onBack();
        keep(person);
        setNotice(roleSheet.changed(firstName(person.name)));
      },
    );
  };
  const openEdit = (target: Parameters<typeof openRoleEdit>[1]) => {
    if (!detail || !live || working) return;
    setSentRoles(null);
    setEditing(openRoleEdit(detail, target));
  };
  const shownEdit =
    editing && detail && live && mayMakeRoleEdit(detail, editing)
      ? editing
      : null;

  const shown = detail ?? row;
  const first = shown ? firstName(shown.name) : "";
  const role = shown ? pageMeta(shown, site.id) : "";
  const background = colors.canvas;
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
            {shown ? <PersonHeading shown={shown} role={role} /> : null}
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
                  <Section title={activityTabLabel(activity)} flush />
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
          sent={sentRoles}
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
  const { colors } = useShell();
  const { locked } = personScreen;
  return (
    <View style={styles.section}>
      <Notice
        icon="lock"
        color={colors.textPrimary}
        iconColor={colors.textSecondary}
        title={locked.title(lockedTime)}
        body={[locked.body(lockedTime), mayAct ? null : locked.sooner(first)]
          .filter(Boolean)
          .join(" ")}
        action={
          mayUnlock ? (
            <ActionButton
              tone="secondary"
              size="list"
              label={locked.unlock}
              busy={busy}
              onPress={onUnlock}
            />
          ) : undefined
        }
      />
      {mayAct ? null : (
        <HumText type="body" color={colors.textSecondary}>
          {locked.onlyAdmin(first)}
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
  return (
    <ListRow
      leading={<RecordTag code={site.code} />}
      title={site.name}
      titleLines={2}
      under={
        chips.length > 0 ? <RoleWords chips={chips} muted={muted} /> : undefined
      }
      label={[site.name, ...chips.map((c) => c.label)].join(", ")}
      hint={onChange ? roleSheet.changeAt(site.name) : undefined}
      onPress={onChange}
    />
  );
}

function CompanyRow({
  role,
  title,
  onChange,
}: {
  role: string;
  title: string;
  /** Opens the role sheet; only for a company-level Admin, online. */
  onChange?: () => void;
}) {
  const { colors } = useShell();
  return (
    <ListRow
      leading={
        <Icon
          name="house"
          size={iconSize.prominent}
          color={colors.textSecondary}
        />
      }
      title={title}
      under={<Tag label={role} />}
      label={[title, role].join(", ")}
      hint={onChange ? roleSheet.changeCompany : undefined}
      onPress={onChange}
    />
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
        <View style={styles.section}>
          <Notice
            icon="clock"
            color={colors.textPrimary}
            iconColor={colors.textSecondary}
            title={personScreen.inviteExpired.title(first, shortDate(expired))}
            body={personScreen.inviteExpired.body(first)}
            action={
              <ActionButton
                tone="secondary"
                size="list"
                icon={shared ? "check" : "share"}
                label={
                  shared
                    ? personScreen.shared
                    : personScreen.inviteExpired.action
                }
                busy={working === "link"}
                onPress={onShare}
              />
            }
          />
          <HumText type="body" color={colors.textSecondary}>
            {personScreen.inviteExpired.help}
          </HumText>
        </View>
      ) : null}
      <Section title={personScreen.companyRole} flush>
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
      </Section>
      {detail.sites.length > 0 || (live && detail.addable_sites.length > 0) ? (
        <View style={styles.section}>
          <Section
            title={personScreen.rolesBySite}
            note={personScreen.moreThanOne}
            flush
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
              <Panel>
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
              </Panel>
            )}
          </LocalList>
        </View>
      ) : null}
      {(kind && !expired) || mayEnd ? (
        <Section title={personScreen.signIn} flush>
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
        </Section>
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
  const { colors } = useShell();
  const first = firstName(detail.name);
  return (
    <>
      {detail.ended ? (
        <Notice
          icon="ban"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          title={personScreen.ended.title(shortDate(detail.ended.at))}
          body={
            detail.guest?.ended_reason
              ? peopleScreen.guestEnded[detail.guest.ended_reason]
              : personScreen.ended.body(first, detail.ended.by_name)
          }
        />
      ) : null}
      {detail.guest && !detail.ended ? (
        <HumText type="body" color={colors.textSecondary}>
          {peopleScreen.guestAt(
            detail.guest.site.name,
            dayWithYear(detail.guest.ends_on),
          )}
        </HumText>
      ) : null}
      <Section
        title={personScreen.ended.rolesHad(first)}
        note={personScreen.ended.restoredWith}
        flush
      >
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
        />
      </Section>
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
  const motion = useSheetMotion();
  const keep = () => motion.leave(onKeep);
  return (
    <Modal
      transparent
      {...motion.modal}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={keep}
    >
      <ShellProvider platform={platform}>
        <EndAccessBody
          detail={detail}
          motion={motion}
          onEnd={onEnd}
          onKeep={keep}
        />
      </ShellProvider>
    </Modal>
  );
}

function EndAccessBody({
  detail,
  motion,
  onEnd,
  onKeep,
}: {
  detail: PersonDetail;
  motion: SheetMotion;
  onEnd: () => void;
  onKeep: () => void;
}) {
  const { colors } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const { height } = useWindowDimensions();
  const lines = endingRoles(detail);
  return (
    <View style={styles.scrim}>
      <SheetScrim motion={motion} onPress={onKeep} />
      <SheetCard
        motion={motion}
        style={[
          styles.sheet,
          {
            backgroundColor: colors.canvas,
            maxHeight: height - topInset - spacing.lg,
            paddingBottom: bottomInset + spacing.lg,
          },
        ]}
      >
        <View
          style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
        />
        {/* The words scroll, so the two buttons are always in reach. */}
        <ScrollView
          style={styles.words}
          contentContainerStyle={styles.wordsContent}
        >
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {endAccess.title(detail.name)}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {endAccessBody(detail)}
          </HumText>
          {lines.length > 0 ? (
            <View style={styles.ending}>
              <HumText type="body" color={colors.textSecondary}>
                {endAccess.rolesThatEnd}
              </HumText>
              {lines.map((line) => (
                <HumText
                  key={line}
                  type="body-large"
                  color={colors.textPrimary}
                >
                  {line}
                </HumText>
              ))}
            </View>
          ) : null}
        </ScrollView>
        <ActionButton
          tone="destructive"
          label={endAccess.confirm}
          onPress={onEnd}
        />
        <ActionButton
          tone="secondary"
          label={endAccess.keep}
          onPress={onKeep}
        />
      </SheetCard>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    gap: spacing.xl,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.sm,
  },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  who: { gap: spacing.unit / 2 },
  section: { gap: spacing.sm },
  bleed: { marginHorizontal: -screenMargin },
  activityTitle: { paddingHorizontal: screenMargin },
  scrim: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    gap: spacing.md,
    paddingHorizontal: screenMargin,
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
  words: { flexGrow: 0, flexShrink: 1 },
  wordsContent: { gap: spacing.md, paddingBottom: spacing.sm },
  ending: { gap: spacing.unit },
});
