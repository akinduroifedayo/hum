import {
  COMPANY_ROLES,
  initials,
  type PersonWithLink,
  ROLE_SUMMARIES,
  type Role,
  type RoleToggleNotice,
  roleName,
  roleToggleNotice,
  spokenText,
  type TakenPerson,
} from "@hum/session";
import { iconSize, nativeSheet, radius, spacing } from "@hum/tokens";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { Section } from "../asset-types/ui";
import { Picker } from "../auth/Picker";
import {
  BusyForm,
  ChoiceField,
  Field,
  FieldGroup,
  Note,
  useBackground,
  useFormLook,
} from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { SheetInsets, useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin } from "../shell/layout.ts";
import { PinnedBarScope } from "../shell/pinned-bar";
import { ChosenMark } from "../shell/SiteSheet";
import {
  HumText,
  Press,
  RecordTag,
  ShellProvider,
  useShell,
} from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { Banner, ScreenBar, SheetHeader } from "../sites/ui";
import { Panel } from "../work-orders/blocks";
import {
  addFormDraft,
  addRequest,
  newAddForm,
  offeredAtSite,
  reduceAddForm,
  requesterGrants,
} from "./add-form.ts";
import type { PeopleApi } from "./api.ts";
import { addPerson, noConnection, refusedAction } from "./copy.ts";
import { firstName, type SiteChoice, shortDate } from "./model.ts";
import { ActionRow, Avatar, PinnedPrimary, RoleWords } from "./ui";
import { useMailOn } from "./useMailOn.ts";

export function AddPersonSheet({
  organisation,
  sites,
  openSiteId,
  mayGiveCompanyRole,
  signInSites,
  api,
  live,
  onUnreachable,
  onDone,
  onOpenPerson,
  onRefused,
  onLost,
  onClose,
}: {
  organisation: string;
  /** Where the signed-in person may add people; never empty. */
  sites: SiteChoice[];
  openSiteId: string;
  mayGiveCompanyRole: boolean;
  /** The view's `sign_in_sites`: where Requester is offered (#287). */
  signInSites: readonly string[];
  api: PeopleApi;
  live: boolean;
  onUnreachable: () => void;
  onDone: (result: PersonWithLink, via: "added" | "restored") => void;
  onOpenPerson: (id: string) => void;
  onRefused: (action: string) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  const background = useBackground();
  const ios = platform === "ios";
  const [openedAt] = useState(() =>
    sites.some((s) => s.id === openSiteId)
      ? openSiteId
      : (sites[0]?.id ?? openSiteId),
  );
  const [state, dispatch] = useReducer(reduceAddForm, undefined, () =>
    newAddForm(organisation, openedAt, signInSites),
  );
  const mailOn = useMailOn(api, openSiteId);
  const [picking, setPicking] = useState<number | null>(null);
  // The one line under a site's roles saying what the last pick cleared
  // (#287); it goes at the next change, save or cancel.
  const [cleared, setCleared] = useState<{
    indexes: readonly number[];
    notice: RoleToggleNotice;
  } | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const { status, problem, grants } = state;
  const busy = status.kind === "saving" || status.kind === "restoring";
  const { changed, sent, setSent } = useSentDraft(addFormDraft(state));
  const leaveForm = useLeaveForm(!busy && changed, sent?.name ?? null);
  const close = () => leaveForm(onClose);
  useBack(close);
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? "";
  const change = (event: Parameters<typeof reduceAddForm>[1]) => {
    const notice =
      event.type === "role"
        ? roleToggleNotice(grants[event.index]?.roles ?? [], event.role)
        : null;
    // A company-level role takes Requester away at every site (#287).
    const companyCleared =
      event.type === "company-role" && state.companyRole !== event.role
        ? requesterGrants(state)
        : [];
    setCleared(
      notice && event.type === "role"
        ? { indexes: [event.index], notice }
        : companyCleared.length > 0
          ? { indexes: companyCleared, notice: "requester_cleared" }
          : null,
    );
    dispatch(event);
  };
  const noticeAt = (index: number) =>
    !cleared?.indexes.includes(index)
      ? null
      : cleared.notice === "others_cleared"
        ? addPerson.othersCleared(siteName(grants[index]?.siteId ?? ""))
        : addPerson.requesterCleared;
  const free = (except: number) =>
    sites.filter(
      (s) => !grants.some((g, i) => i !== except && g.siteId === s.id),
    );

  const callbacks = useRef({ onDone, onLost, onRefused, onUnreachable });
  callbacks.current = {
    onDone,
    onLost,
    onRefused,
    onUnreachable: () => {
      setSent(addFormDraft(state));
      onUnreachable();
    },
  };

  useEffect(() => {
    if (status.kind !== "saving" && status.kind !== "restoring") return;
    const send =
      status.kind === "saving"
        ? api.add(addRequest(state), openSiteId)
        : api.restore(status.person.id, openSiteId);
    send.then((answer) => {
      if (answer.kind === "unreachable") callbacks.current.onUnreachable();
      dispatch({ type: "answered", answer });
    });
  }, [status, api, state, openSiteId]);

  useEffect(() => {
    const on = callbacks.current;
    if (status.kind === "done") on.onDone(status.result, status.via);
    else if (status.kind === "ended") on.onLost(status.error);
    else if (status.kind === "refused") on.onRefused(refusedAction.add);
  }, [status]);

  useEffect(() => {
    if (problem) AccessibilityInfo.announceForAccessibility(problem.text);
  }, [problem]);

  const errorFor = (field: "name" | "email") =>
    problem?.field === field ? problem.text : undefined;
  const rolesError =
    problem && (problem.field === "roles" || problem.field === "sites")
      ? problem.text
      : null;
  const first = firstName(state.name);
  const taken =
    status.kind === "taken" || status.kind === "restoring"
      ? status.person
      : null;
  const another = free(-1)[0];

  const primary = !live ? null : taken ? (
    taken.access === "ended" ? (
      <PinnedPrimary
        helper={addPerson.taken.restoreHelp(firstName(taken.name))}
        label={addPerson.taken.restore(firstName(taken.name))}
        busy={status.kind === "restoring"}
        onPress={() => change({ type: "restore" })}
      />
    ) : (
      <PinnedPrimary
        label={addPerson.taken.open(firstName(taken.name))}
        onPress={() => onOpenPerson(taken.id)}
      />
    )
  ) : (
    <PinnedPrimary
      helper={addPerson.helper(first, mailOn)}
      label={addPerson.title}
      busy={status.kind === "saving"}
      onPress={() => change({ type: "save" })}
    />
  );

  const page = (
    <View
      style={[
        ios ? styles.fill : StyleSheet.absoluteFill,
        { backgroundColor: background },
      ]}
    >
      {ios ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.grabber, { backgroundColor: colors.hairlineStrong }]}
        />
      ) : null}
      {/* A pinned primary (Phone sheet headers, L565, #502): title leading
          and Cancel trailing on iPhone; the full-screen dialog's × on Android. */}
      {ios ? (
        <SheetHeader
          title={addPerson.title}
          cancel={addPerson.cancel}
          style={styles.sheetHead}
          onClose={close}
        />
      ) : (
        <ScreenBar
          kind="sheet"
          title={addPerson.title}
          dismiss={{
            cancel: addPerson.cancel,
            close: addPerson.close,
            onPress: close,
          }}
        />
      )}
      {live ? null : (
        <Banner
          icon="no-connection"
          lead={noConnection.title}
          body={noConnection.body}
        />
      )}
      <KeyboardRoom>
        <BusyForm value={busy}>
          <PinnedBarScope bar={primary}>
            {(clearance) => (
              <SheetScrollView
                obscured={clearance}
                keyboardDismissMode={ios ? "interactive" : "on-drag"}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={[
                  styles.body,
                  { paddingBottom: clearance ?? bottomInset + spacing["2xl"] },
                ]}
              >
                {status.kind === "failed" ? (
                  <Note
                    tone="redline"
                    icon="alert"
                    body={addPerson.problems.failed}
                  />
                ) : null}
                {/* Who sends the invite, from the same mail state as the footer helper (#413). */}
                <HumText type="body" color={colors.textSecondary}>
                  {addPerson.intro(mailOn)}
                </HumText>
                <FieldGroup>
                  <Field
                    label={addPerson.name}
                    value={state.name}
                    onChangeText={(value) =>
                      change({ type: "typed", field: "name", value })
                    }
                    error={errorFor("name")}
                    autoCapitalize="words"
                    autoComplete="name"
                    autoFocus
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => emailRef.current?.focus()}
                  />
                  <Field
                    ref={emailRef}
                    label={addPerson.email}
                    value={state.email}
                    onChangeText={(value) =>
                      change({ type: "typed", field: "email", value })
                    }
                    error={errorFor("email")}
                    wraps
                    autoCapitalize="none"
                    autoComplete="email"
                    autoCorrect={false}
                    keyboardType="email-address"
                    returnKeyType="done"
                  />
                  <ChoiceField
                    label={addPerson.site}
                    value={siteName(grants[0]?.siteId ?? "")}
                    onPress={() => setPicking(0)}
                  />
                </FieldGroup>
                {taken ? (
                  <TakenCard person={taken} organisation={organisation} />
                ) : (
                  <>
                    <View style={styles.section}>
                      <Section
                        flush
                        title={addPerson.rolesAt(
                          siteName(grants[0]?.siteId ?? ""),
                        )}
                        note={addPerson.siteRolesAside(
                          offeredAtSite(state, grants[0]?.siteId ?? ""),
                        )}
                      />
                      <RoleList
                        roles={offeredAtSite(state, grants[0]?.siteId ?? "")}
                        chosen={grants[0]?.roles ?? []}
                        notice={noticeAt(0)}
                        onToggle={(role) =>
                          change({ type: "role", index: 0, role })
                        }
                      />
                      {rolesError ? <FieldError text={rolesError} /> : null}
                    </View>
                    {grants.slice(1).map((grant, offset) => {
                      const index = offset + 1;
                      return (
                        <View key={grant.siteId} style={styles.section}>
                          <FieldGroup>
                            <ChoiceField
                              label={addPerson.site}
                              value={siteName(grant.siteId)}
                              onPress={() => setPicking(index)}
                            />
                          </FieldGroup>
                          <Section
                            flush
                            title={addPerson.rolesAt(siteName(grant.siteId))}
                            note={addPerson.siteRolesAside(
                              offeredAtSite(state, grant.siteId),
                            )}
                          />
                          <RoleList
                            roles={offeredAtSite(state, grant.siteId)}
                            chosen={grant.roles}
                            notice={noticeAt(index)}
                            onToggle={(role) =>
                              change({ type: "role", index, role })
                            }
                          />
                          <Panel>
                            <ActionRow
                              icon="close"
                              label={addPerson.removeSite}
                              onPress={() =>
                                change({ type: "remove-site", index })
                              }
                            />
                          </Panel>
                        </View>
                      );
                    })}
                    {state.companyOpen ? (
                      <View style={styles.section}>
                        <Section
                          flush
                          title={addPerson.companyRole}
                          note={addPerson.companyApplies}
                        />
                        <RoleList
                          single
                          roles={COMPANY_ROLES}
                          chosen={state.companyRole ? [state.companyRole] : []}
                          onToggle={(role) =>
                            change({ type: "company-role", role })
                          }
                        />
                      </View>
                    ) : null}
                    {another || mayGiveCompanyRole ? (
                      <Panel>
                        {another ? (
                          <ActionRow
                            icon="plus"
                            label={addPerson.anotherSite}
                            onPress={() =>
                              change({ type: "add-site", siteId: another.id })
                            }
                          />
                        ) : null}
                        {mayGiveCompanyRole ? (
                          <ActionRow
                            icon={state.companyOpen ? "close" : "plus"}
                            label={
                              state.companyOpen
                                ? addPerson.removeCompanyRole
                                : addPerson.giveCompanyRole
                            }
                            onPress={() =>
                              change({
                                type: "company",
                                open: !state.companyOpen,
                              })
                            }
                          />
                        ) : null}
                      </Panel>
                    ) : null}
                  </>
                )}
              </SheetScrollView>
            )}
          </PinnedBarScope>
        </BusyForm>
      </KeyboardRoom>
      <Picker
        visible={picking !== null}
        title={addPerson.site}
        options={picking === null ? [] : free(picking).map((s) => s.id)}
        selected={picking === null ? "" : (grants[picking]?.siteId ?? "")}
        labelOf={siteName}
        onPick={(siteId) => {
          if (picking !== null && sites.some((s) => s.id === siteId))
            change({ type: "site", index: picking, siteId });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </View>
  );
  if (!ios) return page;
  // iOS shows it as a page sheet, as the site & account sheet is.
  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <ShellProvider platform={platform}>
        <SheetInsets top={0}>{page}</SheetInsets>
      </ShellProvider>
    </Modal>
  );
}

// i18n-ignore: a role key, not words
const REQUESTER: Role = "Requester";

function FieldError({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View accessible accessibilityLiveRegion="polite" style={styles.error}>
      <Icon name="alert" size={iconSize.small} color={colors.redline} />
      <HumText type="body" color={colors.redlineText} style={styles.fill}>
        {text}
      </HumText>
    </View>
  );
}

/**
 * The roles to pick from, each with its job in one line: checkboxes on
 * Android (a radio for the one company role), trailing checkmarks on iOS.
 */
export function RoleList({
  roles,
  chosen,
  single = false,
  notice = null,
  onToggle,
}: {
  /** What this place offers: `rolesOfferedAt` for a site, `COMPANY_ROLES` for the company. */
  roles: readonly Role[];
  chosen: readonly Role[];
  single?: boolean;
  /** The one line saying what the last pick cleared (#287), read out politely. */
  notice?: string | null;
  onToggle: (role: Role) => void;
}) {
  const { colors, platform } = useShell();
  const form = useFormLook();
  const ios = platform === "ios";
  // Read out without moving focus (a polite live region on the web).
  useEffect(() => {
    if (notice) AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);
  const row = (role: Role) => {
    const on = chosen.includes(role);
    return (
      <Press
        key={roleName(role)}
        label={`${roleName(role)}, ${ROLE_SUMMARIES[role]}`}
        role={single ? "radio" : "checkbox"}
        state={single && ios ? { selected: on } : { checked: on }}
        onPress={form.pressable ? () => onToggle(role) : undefined}
        style={[styles.roleRow, { opacity: form.opacity }]}
        pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      >
        {ios ? null : (
          <View style={styles.mark}>
            <ChosenMark chosen={on} many={!single} />
          </View>
        )}
        <View style={styles.fill}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={on ? styles.strong : undefined}
          >
            {roleName(role)}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {ROLE_SUMMARIES[role]}
          </HumText>
        </View>
        {ios ? (
          <View style={styles.check}>
            <ChosenMark chosen={on} />
          </View>
        ) : null}
      </Press>
    );
  };
  // Requester stands alone at its site: its own group, a section break, then
  // the member roles (DESIGN.md › Requester in the role picker).
  const solo = !single && roles.includes(REQUESTER);
  const members = solo ? roles.filter((role) => role !== REQUESTER) : roles;
  const list = <Panel>{members.map(row)}</Panel>;
  if (single)
    return ios ? (
      list
    ) : (
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(addPerson.companyRole)}
      >
        {list}
      </View>
    );
  return (
    <View style={styles.section}>
      {solo ? <Panel>{row(REQUESTER)}</Panel> : null}
      {list}
      {notice ? (
        <HumText type="meta" color={colors.textSecondary}>
          {notice}
        </HumText>
      ) : null}
    </View>
  );
}

/** One email, one person (Foundation rule 10): who already holds this email. */
function TakenCard({
  person,
  organisation,
}: {
  person: TakenPerson;
  organisation: string;
}) {
  const { colors, type } = useShell();
  const first = firstName(person.name);
  const ended = person.access === "ended";
  const held = person.company_role
    ? [person.company_role]
    : person.sites.flatMap((s) => s.roles);
  return (
    <View accessible>
      <Panel kind="lead">
        <View style={styles.takenHead}>
          <Avatar initials={initials(person.name)} access={person.access} />
          <View style={styles.fill}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {ended
                ? addPerson.taken.title(person.name)
                : addPerson.taken.here(person.name)}
            </HumText>
            {ended && person.ended_at ? (
              <HumText type="body" color={colors.textSecondary}>
                {addPerson.taken.ended(
                  held.join(" · "),
                  shortDate(person.ended_at),
                )}
              </HumText>
            ) : null}
          </View>
        </View>
        {ended ? (
          <HumText type="body" color={colors.textSecondary}>
            {addPerson.taken.body(organisation, first)}
          </HumText>
        ) : null}
        <View style={[styles.takenRoles, { borderTopColor: colors.hairline }]}>
          <HumText type="meta" color={colors.textSecondary}>
            {addPerson.taken.rolesHad(first)}
          </HumText>
          {person.sites
            .filter((s) => s.roles.length > 0)
            .map((site) => (
              <View key={site.id} style={styles.takenSite}>
                <RecordTag code={site.code} />
                <View style={styles.fill}>
                  <RoleWords
                    chips={site.roles.map((label) => ({
                      label,
                      inherited: false,
                    }))}
                    muted
                  />
                </View>
              </View>
            ))}
          {person.company_role ? (
            <RoleWords
              chips={[{ label: person.company_role, inherited: false }]}
              muted
            />
          ) : null}
        </View>
      </Panel>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheetHead: { paddingHorizontal: screenMargin },
  grabber: {
    alignSelf: "center",
    width: nativeSheet.handleWidth,
    height: nativeSheet.grabberHeight,
    borderRadius: radius.pill,
    marginTop: spacing.unit,
  },
  strong: { fontWeight: "600" },
  body: {
    gap: spacing.xl,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  section: { gap: spacing.sm },
  roleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  mark: { marginTop: spacing.unit / 2 },
  check: { width: 22, alignSelf: "center" },
  error: { flexDirection: "row", gap: spacing.sm },
  takenHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  takenRoles: {
    gap: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  takenSite: { flexDirection: "row", alignItems: "baseline", gap: spacing.md },
});
