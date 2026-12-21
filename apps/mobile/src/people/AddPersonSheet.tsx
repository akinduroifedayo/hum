import {
  COMPANY_ROLES,
  initials,
  type PersonWithLink,
  ROLE_SUMMARIES,
  type Role,
  type RoleToggleNotice,
  roleName,
  roleToggleNotice,
  type TakenPerson,
} from "@hum/session";
import {
  iconSize,
  nativeSheet,
  peopleStyle,
  radius,
  spacing,
} from "@hum/tokens";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { Picker } from "../auth/Picker";
import {
  BusyForm,
  ChoiceField,
  Field,
  FieldGroup,
  Note,
  useBackground,
} from "../auth/ui";
import { SheetInsets, useBottomInset, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, ShellProvider, useShell } from "../shell/ui";
import { Banner, ScreenBar, SheetHeader } from "../sites/ui";
import {
  addRequest,
  newAddForm,
  offeredAtSite,
  reduceAddForm,
  requesterGrants,
} from "./add-form.ts";
import type { PeopleApi } from "./api.ts";
import { addPerson, noConnection, refusedAction } from "./copy.ts";
import { firstName, type SiteChoice, shortDate } from "./model.ts";
import {
  ActionRow,
  Avatar,
  Card,
  Chips,
  CodeTile,
  PinnedPrimary,
  SectionTitle,
} from "./ui";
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
  const topInset = useTopInset();
  const background = useBackground();
  const ios = platform === "ios";
  const [state, dispatch] = useReducer(reduceAddForm, undefined, () =>
    newAddForm(
      organisation,
      sites.some((s) => s.id === openSiteId)
        ? openSiteId
        : (sites[0]?.id ?? openSiteId),
      signInSites,
    ),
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
  callbacks.current = { onDone, onLost, onRefused, onUnreachable };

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
        background={background}
        onPress={() => change({ type: "restore" })}
      />
    ) : (
      <PinnedPrimary
        label={addPerson.taken.open(firstName(taken.name))}
        background={background}
        onPress={() => onOpenPerson(taken.id)}
      />
    )
  ) : (
    <PinnedPrimary
      helper={addPerson.helper(first, mailOn)}
      label={addPerson.title}
      busy={status.kind === "saving"}
      background={background}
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
          style={[styles.sheetHead, { paddingTop: topInset }]}
          onClose={onClose}
        />
      ) : (
        <ScreenBar
          kind="sheet"
          title={addPerson.title}
          dismiss={{
            cancel: addPerson.cancel,
            close: addPerson.close,
            onPress: onClose,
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
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <BusyForm value={busy}>
          <PinnedBarScope bar={primary}>
            {(clearance) => (
              <ScrollView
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
                    stacked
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
                    stacked
                    wraps
                    autoCapitalize="none"
                    autoComplete="email"
                    autoCorrect={false}
                    keyboardType="email-address"
                    returnKeyType="done"
                  />
                  <ChoiceField
                    label={addPerson.site}
                    stacked
                    value={siteName(grants[0]?.siteId ?? "")}
                    onPress={() => setPicking(0)}
                  />
                </FieldGroup>
                {taken ? (
                  <TakenCard person={taken} organisation={organisation} />
                ) : (
                  <>
                    <View style={styles.section}>
                      <SectionTitle
                        title={addPerson.rolesAt(
                          siteName(grants[0]?.siteId ?? ""),
                        )}
                        aside={addPerson.siteRolesAside(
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
                              stacked
                              value={siteName(grant.siteId)}
                              onPress={() => setPicking(index)}
                            />
                          </FieldGroup>
                          <SectionTitle
                            title={addPerson.rolesAt(siteName(grant.siteId))}
                            aside={addPerson.siteRolesAside(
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
                          <Card>
                            <ActionRow
                              icon="close"
                              label={addPerson.removeSite}
                              onPress={() =>
                                change({ type: "remove-site", index })
                              }
                            />
                          </Card>
                        </View>
                      );
                    })}
                    {state.companyOpen ? (
                      <View style={styles.section}>
                        <SectionTitle
                          title={addPerson.companyRole}
                          aside={addPerson.companyApplies}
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
                    <Card>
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
                    </Card>
                  </>
                )}
              </ScrollView>
            )}
          </PinnedBarScope>
        </BusyForm>
      </KeyboardAvoidingView>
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
      onRequestClose={onClose}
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
 * Android (a radio for the one company role), trailing checkmarks on iOS. Ink
 * marks, never Marigold, which only fills the one primary.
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
  const ios = platform === "ios";
  const tint = colors.focusBg;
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
        state={
          single && platform === "ios" ? { selected: on } : { checked: on }
        }
        onPress={() => onToggle(role)}
        style={[styles.roleRow, on && { backgroundColor: tint }]}
      >
        {ios ? null : <Mark on={on} round={single} />}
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
            {on ? (
              <Icon name="check" size={22} color={colors.textPrimary} />
            ) : null}
          </View>
        ) : null}
      </Press>
    );
  };
  // Requester stands alone at its site: its own group, a section break, then
  // the member roles (DESIGN.md › Requester in the role picker).
  const solo = !single && roles.includes(REQUESTER);
  const members = solo ? roles.filter((role) => role !== REQUESTER) : roles;
  const list = (
    <Card
      radioGroup={
        single && platform === "android" ? addPerson.companyRole : undefined
      }
    >
      {members.map(row)}
    </Card>
  );
  if (single) return list;
  return (
    <View style={styles.section}>
      {solo ? <Card>{row(REQUESTER)}</Card> : null}
      {list}
      {notice ? (
        <HumText type="meta" color={colors.textSecondary}>
          {notice}
        </HumText>
      ) : null}
    </View>
  );
}

function Mark({ on, round }: { on: boolean; round: boolean }) {
  const { colors } = useShell();
  const edge = on ? colors.textPrimary : colors.textMuted;
  if (round)
    return (
      <View
        style={[
          styles.mark,
          {
            borderRadius: peopleStyle.native.mark.roundRadius,
            borderColor: edge,
          },
        ]}
      >
        {on ? (
          <View style={[styles.dot, { backgroundColor: colors.textPrimary }]} />
        ) : null}
      </View>
    );
  return (
    <View
      style={[
        styles.mark,
        {
          borderRadius: peopleStyle.native.mark.squareRadius,
          borderColor: edge,
          backgroundColor: on ? colors.textPrimary : "transparent",
        },
      ]}
    >
      {on ? (
        <Icon
          name="check"
          size={iconSize.small}
          strokeWidth={peopleStyle.native.mark.checkStroke}
          color={colors.surface}
        />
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
  const { colors, scheme } = useShell();
  const first = firstName(person.name);
  const ended = person.access === "ended";
  const held = person.company_role
    ? [person.company_role]
    : person.sites.flatMap((s) => s.roles);
  return (
    <View
      accessible
      style={[
        styles.taken,
        {
          backgroundColor: colors.surface,
          borderColor: scheme === "dark" ? colors.hairline : "transparent",
        },
      ]}
    >
      <View style={styles.takenHead}>
        <Avatar initials={initials(person.name)} access={person.access} />
        <View style={styles.fill}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.medium}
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
              <CodeTile code={site.code} current />
              <Chips
                chips={site.roles.map((label) => ({ label, inherited: false }))}
                muted
              />
            </View>
          ))}
        {person.company_role ? (
          <Chips
            chips={[{ label: person.company_role, inherited: false }]}
            muted
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheetHead: { paddingHorizontal: spacing.lg },
  grabber: {
    alignSelf: "center",
    width: nativeSheet.handleWidth,
    height: nativeSheet.grabberHeight,
    borderRadius: radius.pill,
    marginTop: spacing.unit,
  },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  body: {
    gap: spacing.xl,
    paddingHorizontal: spacing.lg,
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
  mark: {
    width: peopleStyle.native.mark.size,
    height: peopleStyle.native.mark.size,
    marginTop: spacing.unit / 2,
    borderWidth: peopleStyle.native.mark.stroke,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    width: peopleStyle.native.mark.size / 2,
    height: peopleStyle.native.mark.size / 2,
    borderRadius: radius.pill,
  },
  check: { width: 22, alignSelf: "center" },
  error: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.unit,
  },
  taken: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  takenHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  takenRoles: {
    gap: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  takenSite: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
