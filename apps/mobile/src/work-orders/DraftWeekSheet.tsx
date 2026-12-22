import { t } from "@hum/i18n/mobile";
import {
  draftImpact,
  isClock,
  liveShifts,
  type SiteCrew,
  type SitePerson,
  siteWorkers,
  spokenText,
  type WeekDraftContext,
  type WeekPm,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { Field, FieldGroup, PrimaryButton, TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import {
  type DraftAction,
  type DraftPms,
  type DraftState,
  type DraftTarget,
  draftCopy,
  draftViewOf,
  editPreviewOf,
} from "./draft-week.ts";
import { ReasonField } from "./WeekLockSheets";
import { ProposalMarker, WeekTaskModal } from "./WeekParts";
import { PmReading } from "./WeekPmParts";
import { weekCopy } from "./week-lock.ts";

type OpenDraft = Extract<DraftState, { kind: "open" }>;

/**
 * D2–D3 and the invalid rows on confirm: a full-height sheet (iOS large
 * detent, an Android full-screen dialog) that holds Hum's proposal until
 * the Planner confirms it. Edit placement pushes inside the sheet.
 */
export function DraftWeekSheet({
  state,
  ctx,
  people,
  days,
  crews,
  needsReason,
  dispatch,
  onConfirm,
  draftPms = null,
}: {
  state: OpenDraft;
  ctx: WeekDraftContext;
  people: readonly SitePerson[];
  days: readonly { day: string; label: string; short: string }[];
  crews: readonly SiteCrew[];
  /** A recovery plan that changes a locked week asks why, as placing by hand does. */
  needsReason: boolean;
  dispatch: (action: DraftAction) => void;
  onConfirm: () => void;
  /** The week's PM answer: readings, groups and the inside-window count (#533). */
  draftPms?: DraftPms | null;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const view = draftViewOf(
    state,
    { shifts: ctx.shifts, crews: ctx.crews, people },
    draftPms,
  );
  const impact = draftImpact(state.proposal, ctx, state.flags);
  const flaggedRef = useRef<ViewInstance>(null);
  const scroller = useRef<ScrollViewInstance>(null);
  const reviewed = useRef(state.proposal);

  // Focus moves to the summary line when a confirm flags rows.
  useEffect(() => {
    const unchanged = reviewed.current === state.proposal;
    reviewed.current = state.proposal;
    if (!unchanged || !view.flagged) return;
    scroller.current?.scrollTo({ y: 0, animated: false });
    const target = flaggedRef.current;
    if (target) AccessibilityInfo.sendAccessibilityEvent(target, "focus");
  }, [view.flagged, state.flags, state.proposal]);

  useEffect(() => {
    if (state.reasonProblem)
      scroller.current?.scrollTo({ y: 0, animated: false });
  }, [state.reasonProblem]);

  useEffect(() => {
    if (!state.askDiscard) return;
    Alert.alert(draftCopy.discardTitle, undefined, [
      {
        text: draftCopy.keepEditing,
        style: "cancel",
        onPress: () => dispatch({ type: "keepEditing" }),
      },
      {
        text: draftCopy.discard,
        style: "destructive",
        onPress: () => dispatch({ type: "discard" }),
      },
    ]);
  }, [state.askDiscard, dispatch]);

  const editing = state.editing
    ? state.proposal.rows.find((r) => r.order.id === state.editing)
    : undefined;

  return (
    <WeekTaskModal
      visible
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle={platform === "ios" ? "pageSheet" : "fullScreen"}
      onRequestClose={() =>
        state.confirming
          ? undefined
          : editing
            ? dispatch({ type: "edit", id: null })
            : dispatch({ type: "cancel" })
      }
    >
      <KeyboardAvoidingView
        behavior={platform === "ios" ? "padding" : undefined}
        style={[styles.fill, { backgroundColor: colors.canvas }]}
      >
        {editing ? (
          <EditPlacement
            key={editing.order.id}
            state={state}
            id={editing.order.id}
            initial={{
              day: editing.day,
              shiftId: editing.shift_id,
              crewId: editing.crew_id,
              leadId: editing.lead_id,
              startTime: editing.start_time,
            }}
            ctx={ctx}
            days={days}
            crews={crews}
            people={people}
            dispatch={dispatch}
            pm={
              draftPms?.pms?.find(
                (pm) => pm.work_order_id === editing.order.id,
              ) ?? null
            }
          />
        ) : (
          <>
            <View
              style={[
                styles.head,
                {
                  borderBottomColor: colors.hairline,
                  backgroundColor: colors.surface,
                },
              ]}
            >
              <View style={styles.headTitle}>
                <HumText
                  type="title-section"
                  color={colors.textPrimary}
                  accessibilityRole="header"
                >
                  {view.title}
                </HumText>
                <ProposalMarker />
              </View>
            </View>
            <PinnedBarScope
              bar={
                <PinnedActionBar
                  background={colors.surface}
                  style={styles.footer}
                >
                  <PrimaryButton
                    tone="secondary"
                    label={impact.review ?? draftCopy.confirm}
                    leading={<ProposalMarker />}
                    loadingLabel={draftCopy.confirming}
                    loading={state.confirming}
                    onPress={onConfirm}
                  />
                  <TextButton
                    label={draftCopy.cancel}
                    disabled={state.confirming}
                    onPress={() => dispatch({ type: "cancel" })}
                  />
                </PinnedActionBar>
              }
            >
              {(clearance) => (
                <ScrollView
                  ref={scroller}
                  style={styles.fill}
                  contentContainerStyle={[
                    styles.body,
                    clearance === null ? null : { paddingBottom: clearance },
                  ]}
                >
                  {view.flagged ? (
                    <View
                      ref={flaggedRef}
                      accessible
                      accessibilityLiveRegion="assertive"
                      style={[
                        styles.flagged,
                        { backgroundColor: colors.redlineBg },
                      ]}
                    >
                      <Icon name="alert" size={16} color={colors.redlineText} />
                      <HumText
                        type="body"
                        color={colors.redlineText}
                        style={styles.fill}
                      >
                        {view.flagged}
                      </HumText>
                    </View>
                  ) : null}
                  <View style={styles.cardText}>
                    <HumText type="body" mono color={colors.textPrimary}>
                      {view.summary}
                    </HumText>
                    {impact.review ? null : (
                      <HumText type="meta" color={colors.textSecondary}>
                        {draftCopy.intro}
                      </HumText>
                    )}
                    {impact.blocked && !view.flagged ? (
                      <View style={styles.problem}>
                        <Icon
                          name="alert"
                          size={16}
                          color={colors.redlineText}
                        />
                        <HumText
                          type="meta"
                          style={styles.fill}
                          color={colors.redlineText}
                        >
                          {impact.blocked}
                        </HumText>
                      </View>
                    ) : null}
                    {impact.unestimated ? (
                      <HumText type="meta" color={colors.textSecondary}>
                        {impact.unestimated}
                      </HumText>
                    ) : null}
                  </View>
                  {needsReason ? (
                    <ReasonField
                      label={weekCopy.moveReason}
                      helper={weekCopy.moveHelper}
                      value={state.reason}
                      onChange={(text) => dispatch({ type: "reason", text })}
                      message={state.reasonProblem}
                    />
                  ) : null}
                  {impact.overloads.map((cell) => (
                    <View style={styles.problem} key={cell.key}>
                      <Icon name="warning" size={16} color={colors.amberText} />
                      <View style={styles.fill}>
                        <HumText type="body" color={colors.textPrimary}>
                          {[
                            days.find((d) => d.day === cell.day)?.short ??
                              cell.day,
                            cell.name,
                          ].join(" · ")}
                        </HumText>
                        <HumText type="meta" color={colors.amberText}>
                          {cell.load} · {cell.excess}
                        </HumText>
                      </View>
                    </View>
                  ))}

                  <HumText
                    type="title-section"
                    color={colors.textPrimary}
                    accessibilityRole="header"
                  >
                    {t("mobile.work-orders.DraftWeekSheet.DraftWeekSheet", {
                      length: view.rows.length,
                    })}
                  </HumText>
                  {view.rows.map((r) => (
                    <Fragment key={r.row.order.id}>
                      {r.groupHead ? (
                        <View style={styles.groupHead}>
                          <HumText
                            type="body"
                            color={colors.textPrimary}
                            style={[styles.fill, styles.bold]}
                          >
                            {r.groupHead.text}
                          </HumText>
                          {/* The summed estimate stays whole beside the head. */}
                          <HumText
                            type="meta"
                            mono
                            color={colors.textSecondary}
                            lines={{ normal: 1, large: 1 }}
                          >
                            {r.groupHead.hours}
                          </HumText>
                        </View>
                      ) : null}
                      <View
                        style={[
                          styles.card,
                          {
                            backgroundColor: colors.surface,
                            borderColor: r.problem
                              ? colors.redline
                              : colors.hairline,
                          },
                        ]}
                      >
                        <View
                          accessible
                          accessibilityLabel={spokenText(
                            [
                              r.row.order.code,
                              r.row.order.title,
                              r.line,
                              r.hours,
                              r.reading?.status,
                              r.reading?.reason,
                              r.notReady,
                              r.problem,
                            ]
                              .filter(Boolean)
                              .join(", "),
                          )}
                          style={styles.cardText}
                        >
                          <View style={styles.titleLine}>
                            {r.row.order.code ? (
                              <RecordTag code={r.row.order.code} />
                            ) : null}
                            <HumText
                              type="meta"
                              mono
                              color={colors.textSecondary}
                              style={styles.push}
                            >
                              {r.hours}
                            </HumText>
                          </View>
                          <HumText
                            type="body"
                            color={colors.textPrimary}
                            lines={{ normal: 2, large: "wrap" }}
                          >
                            {r.row.order.title}
                          </HumText>
                          <HumText type="meta" color={colors.textSecondary}>
                            {r.line}
                          </HumText>
                          {r.reading ? <PmReading {...r.reading} /> : null}
                          {r.notReady ? (
                            <View
                              style={[
                                styles.pill,
                                { backgroundColor: colors.amberBg },
                              ]}
                            >
                              <Icon
                                name="warning"
                                size={14}
                                color={colors.amberText}
                              />
                              <HumText type="meta" color={colors.amberText}>
                                {r.notReady}
                              </HumText>
                            </View>
                          ) : null}
                          {r.problem ? (
                            <View style={styles.problem}>
                              <Icon
                                name="alert"
                                size={16}
                                color={colors.redlineText}
                              />
                              <HumText
                                type="meta"
                                color={colors.redlineText}
                                style={styles.fill}
                              >
                                {r.problem}
                              </HumText>
                            </View>
                          ) : null}
                        </View>
                        <View style={styles.rowActions}>
                          <TextButton
                            label={draftCopy.editPlacement}
                            accessibilityLabel={spokenText(
                              [
                                draftCopy.editPlacement,
                                r.row.order.code,
                                r.row.order.title,
                              ]
                                .filter(Boolean)
                                .join(" · "),
                            )}
                            disabled={state.confirming}
                            align="start"
                            onPress={() =>
                              dispatch({ type: "edit", id: r.row.order.id })
                            }
                          />
                          {r.problem ? (
                            <TextButton
                              label={draftCopy.leave}
                              accessibilityLabel={spokenText(
                                [
                                  draftCopy.leave,
                                  r.row.order.code,
                                  r.row.order.title,
                                ]
                                  .filter(Boolean)
                                  .join(" · "),
                              )}
                              disabled={state.confirming}
                              align="start"
                              onPress={() =>
                                dispatch({
                                  type: "leave",
                                  id: r.row.order.id,
                                  ctx,
                                })
                              }
                            />
                          ) : null}
                        </View>
                      </View>
                    </Fragment>
                  ))}

                  {view.left.length > 0 ? (
                    <>
                      <HumText
                        type="title-section"
                        color={colors.textPrimary}
                        accessibilityRole="header"
                      >
                        {t(
                          "mobile.work-orders.DraftWeekSheet.DraftWeekSheet.2",
                          {
                            length: view.left.length,
                          },
                        )}
                      </HumText>
                      {view.left.map((l) => (
                        <View
                          key={l.order.id}
                          accessible
                          accessibilityLabel={spokenText(
                            [l.order.code, l.order.title, l.reason]
                              .filter(Boolean)
                              .join(", "),
                          )}
                          style={[
                            styles.card,
                            styles.cardText,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.hairline,
                            },
                          ]}
                        >
                          {l.order.code ? (
                            <RecordTag code={l.order.code} />
                          ) : null}
                          <HumText
                            type="body"
                            color={colors.textPrimary}
                            lines={{ normal: 2, large: "wrap" }}
                          >
                            {l.order.title}
                          </HumText>
                          <View style={styles.problem}>
                            <Icon
                              name={l.icon}
                              size={16}
                              color={
                                l.icon === "warning"
                                  ? colors.amberText
                                  : colors.textSecondary
                              }
                            />
                            <HumText
                              type="meta"
                              color={
                                l.icon === "warning"
                                  ? colors.amberText
                                  : colors.textSecondary
                              }
                              style={styles.fill}
                            >
                              {l.reason}
                            </HumText>
                          </View>
                        </View>
                      ))}
                    </>
                  ) : null}
                  {state.confirmFailed ? (
                    <HumText
                      type="body"
                      color={colors.redlineText}
                      accessibilityLiveRegion="polite"
                    >
                      {draftCopy.confirmFailed}
                    </HumText>
                  ) : null}
                </ScrollView>
              )}
            </PinnedBarScope>
          </>
        )}
      </KeyboardAvoidingView>
    </WeekTaskModal>
  );
}

/** D3 on the phone: the editor pushed inside the sheet. */
function EditPlacement({
  state,
  id,
  initial,
  ctx,
  days,
  crews,
  people,
  dispatch,
  pm,
}: {
  state: OpenDraft;
  id: string;
  initial: DraftTarget;
  ctx: WeekDraftContext;
  days: readonly { day: string; label: string; short: string }[];
  crews: readonly SiteCrew[];
  people: readonly SitePerson[];
  dispatch: (action: DraftAction) => void;
  pm: WeekPm | null;
}) {
  const { colors } = useShell();
  const [to, setTo] = useState<DraftTarget>(initial);
  const [start, setStart] = useState(initial.startTime ?? "");
  const validStart = start.trim() === "" || isClock(start.trim());
  const { preview, lines, reading } = editPreviewOf(
    state.proposal,
    id,
    to,
    ctx,
    pm,
  );
  const order = state.proposal.rows.find((r) => r.order.id === id)?.order;
  const choice = (selected: boolean) => [
    styles.choice,
    {
      backgroundColor: selected ? colors.surfaceElevated : colors.surface,
      borderColor: selected ? colors.textPrimary : colors.hairline,
    },
  ];
  return (
    <>
      <View
        style={[
          styles.head,
          {
            borderBottomColor: colors.hairline,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <TextButton
          label={draftCopy.title}
          tone="neutral"
          align="start"
          onPress={() => dispatch({ type: "edit", id: null })}
        />
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {draftCopy.editPlacement}
        </HumText>
      </View>
      <PinnedBarScope
        bar={
          <PinnedActionBar background={colors.surface} style={styles.footer}>
            <PrimaryButton
              tone="secondary"
              label={draftCopy.update}
              disabled={!preview?.ok || !validStart}
              onPress={() =>
                dispatch({
                  type: "update",
                  id,
                  to: { ...to, startTime: start.trim() || null },
                  ctx,
                })
              }
            />
            <TextButton
              label={draftCopy.cancel}
              onPress={() => dispatch({ type: "edit", id: null })}
            />
          </PinnedActionBar>
        }
      >
        {(clearance) => (
          <ScrollView
            style={styles.fill}
            contentContainerStyle={[
              styles.body,
              clearance === null ? null : { paddingBottom: clearance },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            {order ? (
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.bold}
              >
                {[order.code, order.title].filter(Boolean).join(" · ")}
              </HumText>
            ) : null}
            <HumText type="meta" color={colors.textSecondary}>
              {draftCopy.day}
            </HumText>
            <View style={styles.choices}>
              {days.map((d) => (
                <Press
                  key={d.day}
                  label={d.label}
                  state={{ selected: to.day === d.day }}
                  onPress={() => setTo((t) => ({ ...t, day: d.day }))}
                  style={choice(to.day === d.day)}
                >
                  <HumText type="meta" color={colors.textPrimary}>
                    {d.short}
                  </HumText>
                </Press>
              ))}
            </View>
            <HumText type="meta" color={colors.textSecondary}>
              {draftCopy.shiftAndCrew}
            </HumText>
            <View style={styles.choices}>
              {liveShifts(ctx.shifts).map((shift) => {
                const label = t(
                  "mobile.work-orders.DraftWeekSheet.EditPlacement.label",
                  { name: shift.name },
                );
                const selected = to.shiftId === shift.id && to.crewId === null;
                return (
                  <Press
                    key={shift.id}
                    label={label}
                    state={{ selected }}
                    onPress={() =>
                      setTo((t) => ({ ...t, shiftId: shift.id, crewId: null }))
                    }
                    style={choice(selected)}
                  >
                    <HumText type="meta" color={colors.textPrimary}>
                      {label}
                    </HumText>
                  </Press>
                );
              })}
              {crews.map((c) => {
                const shift = ctx.shifts.find((s) => s.id === c.shift_id);
                const label = shift ? `${shift.name} · ${c.name}` : c.name;
                const selected = to.crewId === c.id;
                return (
                  <Press
                    key={c.id}
                    label={label}
                    state={{ selected }}
                    onPress={() =>
                      setTo((t) => ({
                        ...t,
                        crewId: c.id,
                        shiftId: c.shift_id ?? t.shiftId,
                      }))
                    }
                    style={choice(selected)}
                  >
                    <HumText type="meta" color={colors.textPrimary}>
                      {label}
                    </HumText>
                  </Press>
                );
              })}
            </View>
            <HumText type="meta" color={colors.textSecondary}>
              {draftCopy.lead}
            </HumText>
            <View style={styles.choices}>
              {[
                { id: null, name: draftCopy.noLead },
                ...siteWorkers(people).filter(
                  (p) => !order?.assignee_ids.includes(p.id),
                ),
              ].map((person) => {
                const selected = to.leadId === person.id;
                return (
                  <Press
                    key={person.id ?? "no-lead"}
                    label={person.name}
                    state={{ selected }}
                    onPress={() => setTo((t) => ({ ...t, leadId: person.id }))}
                    style={choice(selected)}
                  >
                    <HumText type="meta" color={colors.textPrimary}>
                      {person.name}
                    </HumText>
                  </Press>
                );
              })}
            </View>
            <FieldGroup>
              <Field
                label={draftCopy.startTime}
                value={start}
                onChangeText={setStart}
                placeholder={t(
                  "mobile.work-orders.DraftWeekSheet.EditPlacement.placeholder",
                )}
                autoCorrect={false}
                autoCapitalize="none"
                help={draftCopy.startTimeHelp}
                error={validStart ? undefined : draftCopy.invalidStartTime}
                stacked
                mono
              />
            </FieldGroup>
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.card,
                styles.cardText,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.hairline,
                },
              ]}
            >
              {lines.map((line, i) => (
                <HumText
                  key={line}
                  type={i === 0 && preview?.ok ? "body" : "meta"}
                  mono={i === 0 && preview?.ok}
                  color={
                    !preview?.ok
                      ? colors.redlineText
                      : i === 0
                        ? preview.overloadedAfter
                          ? colors.redlineText
                          : colors.textPrimary
                        : colors.amberText
                  }
                >
                  {line}
                </HumText>
              ))}
              {/* Early or late here warns; it never blocks Update. */}
              {reading ? <PmReading {...reading} /> : null}
              <HumText type="meta" color={colors.textSecondary}>
                {draftCopy.proposalOnly}
              </HumText>
            </View>
          </ScrollView>
        )}
      </PinnedBarScope>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bold: { fontWeight: "600" },
  push: { marginLeft: "auto" },
  head: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.unit,
  },
  headTitle: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  body: { padding: spacing.lg, gap: spacing.md },
  flagged: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardText: { gap: spacing.unit },
  titleLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  groupHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    marginBottom: -spacing.unit,
  },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.status,
  },
  problem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  rowActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.unit },
  choice: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: { gap: spacing.unit },
});
