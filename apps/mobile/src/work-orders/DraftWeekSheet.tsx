import { t } from "@hum/i18n/mobile";
import {
  creditedWords,
  draftImpact,
  isClock,
  liveShifts,
  rejectedRowsView,
  type SiteCrew,
  type SitePerson,
  siteWorkers,
  spokenText,
  type WeekDraftContext,
  type WeekPm,
  type WorkOrder,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { SectionTitle, Tag } from "../asset-types/ui";
import { Field, FieldGroup, PrimaryButton, TextButton } from "../auth/ui";
import { KeyboardRoom } from "../shell/keyboard-room";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { useFormChanged, useLeaveForm } from "../sites/leave-form.ts";
import { Panel, StatusLine } from "./blocks";
import {
  type DraftAction,
  type DraftPms,
  type DraftRowView,
  type DraftState,
  type DraftTarget,
  draftCopy,
  draftViewOf,
  editPreviewOf,
  type LeftRowView,
  overloadsOf,
} from "./draft-week.ts";
import { unbroken } from "./model.ts";
import { ReasonField } from "./WeekLockSheets";
import {
  PlacedHours,
  ProposalMarker,
  WeekChoices,
  WeekTaskModal,
} from "./WeekParts";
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
  const { colors, type, platform, reduceMotion } = useShell();
  const view = draftViewOf(
    state,
    { shifts: ctx.shifts, crews: ctx.crews, people },
    draftPms,
  );
  const impact = draftImpact(state.proposal, ctx, state.flags);
  const rejected = rejectedRowsView(state.rejected, ctx.orders);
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

  // Cancel asks in its own words; a pressed notification asks here.
  useLeaveForm(state.edited && !state.confirming, null);
  const [changed, setChanged] = useState(false);
  const leaveForm = useLeaveForm(changed, null);
  const closeEdit = () => leaveForm(() => dispatch({ type: "edit", id: null }));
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
            ? closeEdit()
            : dispatch({ type: "cancel" })
      }
    >
      <KeyboardRoom
        enabled={platform === "ios"}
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
            onChanged={setChanged}
            onClose={closeEdit}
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
                <PinnedActionBar style={styles.footer}>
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
                    >
                      <StatusLine
                        icon="alert"
                        color={colors.redlineText}
                        label={view.flagged}
                      />
                    </View>
                  ) : null}
                  <View style={styles.lines}>
                    <HumText
                      type="body"
                      text={type.rowTitle}
                      tabular
                      color={colors.textPrimary}
                    >
                      {view.summary}
                    </HumText>
                    {impact.review ? null : <Tag label={draftCopy.intro} />}
                    {impact.blocked && !view.flagged ? (
                      <StatusLine
                        icon="alert"
                        color={colors.redlineText}
                        label={impact.blocked}
                      />
                    ) : null}
                    {impact.unestimated ? (
                      <Tag label={impact.unestimated} />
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
                  {overloadsOf(impact.overloads, state.proposal).map((cell) => (
                    <View style={styles.lines} key={cell.key}>
                      <HumText
                        type="body"
                        text={type.fact}
                        color={colors.textPrimary}
                      >
                        {[
                          days.find((d) => d.day === cell.day)?.short ??
                            cell.day,
                          cell.name,
                        ].join(" · ")}
                      </HumText>
                      <PlacedHours words={cell.hours} over />
                    </View>
                  ))}

                  {rejected ? (
                    <>
                      <SectionTitle title={rejected.title} />
                      <Panel>
                        {rejected.rows.map((r) => (
                          <UnplacedRow
                            key={r.row}
                            order={r.order}
                            title={r.title}
                            icon="warning"
                            reason={r.reason}
                          />
                        ))}
                      </Panel>
                      {rejected.more ? <Tag label={rejected.more} /> : null}
                    </>
                  ) : null}

                  <SectionTitle
                    title={t(
                      "mobile.work-orders.DraftWeekSheet.DraftWeekSheet",
                      { length: view.rows.length },
                    )}
                  />
                  {view.rows.length > 0 ? (
                    <Panel>
                      {view.rows.map((r) => (
                        <Placement
                          key={r.row.order.id}
                          placement={r}
                          busy={state.confirming}
                          onEdit={() =>
                            dispatch({ type: "edit", id: r.row.order.id })
                          }
                          onLeave={() =>
                            dispatch({
                              type: "leave",
                              id: r.row.order.id,
                              ctx,
                            })
                          }
                        />
                      ))}
                    </Panel>
                  ) : null}

                  {view.left.length > 0 ? (
                    <>
                      <SectionTitle
                        title={t(
                          "mobile.work-orders.DraftWeekSheet.DraftWeekSheet.2",
                          { length: view.left.length },
                        )}
                      />
                      <Panel>
                        {view.left.map((l) => (
                          <UnplacedRow
                            key={l.order.id}
                            order={l.order}
                            title={l.order.title}
                            icon={l.icon}
                            reason={l.reason}
                          />
                        ))}
                      </Panel>
                    </>
                  ) : null}
                  {state.confirmFailed ? (
                    <View accessibilityLiveRegion="polite">
                      <StatusLine
                        icon="alert"
                        color={colors.redlineText}
                        label={draftCopy.confirmFailed}
                      />
                    </View>
                  ) : null}
                </ScrollView>
              )}
            </PinnedBarScope>
          </>
        )}
      </KeyboardRoom>
    </WeekTaskModal>
  );
}

function Code({ code }: { code: string }) {
  const { colors, type } = useShell();
  return (
    <HumText type="meta" text={type.rowMeta} mono color={colors.textSecondary}>
      {unbroken(code)}
    </HumText>
  );
}

/** Work the draft doesn't place, or a row Hum couldn't use, with why. */
function UnplacedRow({
  order,
  title,
  icon,
  reason,
}: {
  order: WorkOrder | null;
  title: string;
  icon: LeftRowView["icon"];
  reason: string;
}) {
  const { colors, type } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(
        [order?.code, creditedWords(title, order?.title_by), reason]
          .filter(Boolean)
          .join(", "),
      )}
      style={styles.row}
    >
      {order?.code ? <Code code={order.code} /> : null}
      <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
        {title}
      </HumText>
      <WordsBy by={order?.title_by} />
      {icon === "warning" ? (
        <StatusLine
          icon={icon}
          label={reason}
          color={colors.amberText}
          size="row"
        />
      ) : (
        <Tag icon={icon} label={reason} />
      )}
    </View>
  );
}

/**
 * One proposed placement: the work with its hours, the day and shift, what
 * stands in its way in words, then its actions. The first of PMs placed
 * together carries the group's line.
 */
function Placement({
  placement: { row, line, hours, reading, notReady, problem, groupHead },
  busy,
  onEdit,
  onLeave,
}: {
  placement: DraftRowView;
  busy: boolean;
  onEdit: () => void;
  onLeave: () => void;
}) {
  const { colors, type } = useShell();
  const { code, title, title_by } = row.order;
  const said = creditedWords(title, title_by);
  const actionName = (action: string) =>
    [action, code, said].filter(Boolean).join(" · ");
  return (
    <View style={[styles.row, styles.placement]}>
      {groupHead ? (
        <View style={styles.titleLine}>
          <HumText
            type="meta"
            text={type.rowMeta}
            color={colors.textPrimary}
            style={styles.bold}
          >
            {groupHead.text}
          </HumText>
          <HumText
            type="meta"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
            style={styles.push}
          >
            {groupHead.hours}
          </HumText>
        </View>
      ) : null}
      <View
        accessible
        accessibilityLabel={spokenText(
          [
            code,
            said,
            line,
            hours,
            reading?.status,
            reading?.reason,
            notReady,
            problem,
          ]
            .filter(Boolean)
            .join(", "),
        )}
        style={styles.lines}
      >
        <View style={styles.titleLine}>
          {code ? <Code code={code} /> : null}
          <HumText
            type="meta"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
            style={styles.push}
          >
            {hours}
          </HumText>
        </View>
        <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
          {title}
        </HumText>
        <WordsBy by={title_by} />
        <Tag label={line} />
        {reading ? <PmReading {...reading} /> : null}
        {notReady ? (
          <StatusLine
            icon="warning"
            label={notReady}
            color={colors.amberText}
            size="row"
          />
        ) : null}
        {problem ? (
          <StatusLine
            icon="alert"
            label={problem}
            color={colors.redlineText}
            size="row"
          />
        ) : null}
      </View>
      <View style={styles.rowActions}>
        <TextButton
          label={draftCopy.editPlacement}
          accessibilityLabel={spokenText(actionName(draftCopy.editPlacement))}
          disabled={busy}
          align="start"
          onPress={onEdit}
        />
        {problem ? (
          <TextButton
            label={draftCopy.leave}
            accessibilityLabel={spokenText(actionName(draftCopy.leave))}
            disabled={busy}
            align="start"
            onPress={onLeave}
          />
        ) : null}
      </View>
    </View>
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
  onChanged,
  onClose,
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
  onChanged: (changed: boolean) => void;
  onClose: () => void;
  pm: WeekPm | null;
}) {
  const { colors, type } = useShell();
  const [openedAt] = useState(initial);
  const [to, setTo] = useState<DraftTarget>(openedAt);
  const [start, setStart] = useState(openedAt.startTime ?? "");
  useFormChanged(
    JSON.stringify(to) !== JSON.stringify(openedAt) ||
      start !== (openedAt.startTime ?? ""),
    onChanged,
  );
  const validStart = start.trim() === "" || isClock(start.trim());
  const { preview, lines, reading } = editPreviewOf(
    state.proposal,
    id,
    to,
    ctx,
    pm,
  );
  const order = state.proposal.rows.find((r) => r.order.id === id)?.order;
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
          onPress={onClose}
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
          <PinnedActionBar style={styles.footer}>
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
            <TextButton label={draftCopy.cancel} onPress={onClose} />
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
                text={type.rowTitle}
                color={colors.textPrimary}
              >
                {[order.code, order.title].filter(Boolean).join(" · ")}
              </HumText>
            ) : null}
            <WordsBy by={order?.title_by} />
            <WeekChoices
              label={draftCopy.day}
              options={days.map((d) => ({
                id: d.day,
                label: d.label,
                shown: d.short,
                chosen: to.day === d.day,
                onPress: () => setTo((t) => ({ ...t, day: d.day })),
              }))}
            />
            <WeekChoices
              label={draftCopy.shiftAndCrew}
              options={[
                ...liveShifts(ctx.shifts).map((shift) => ({
                  id: shift.id,
                  label: t(
                    "mobile.work-orders.DraftWeekSheet.EditPlacement.label",
                    { name: shift.name },
                  ),
                  chosen: to.shiftId === shift.id && to.crewId === null,
                  onPress: () =>
                    setTo((t) => ({ ...t, shiftId: shift.id, crewId: null })),
                })),
                ...crews.map((c) => {
                  const shift = ctx.shifts.find((s) => s.id === c.shift_id);
                  return {
                    id: c.id,
                    label: shift ? `${shift.name} · ${c.name}` : c.name,
                    chosen: to.crewId === c.id,
                    onPress: () =>
                      setTo((t) => ({
                        ...t,
                        crewId: c.id,
                        shiftId: c.shift_id ?? t.shiftId,
                      })),
                  };
                }),
              ]}
            />
            <WeekChoices
              label={draftCopy.lead}
              options={[
                { id: null, name: draftCopy.noLead },
                ...siteWorkers(people).filter(
                  (p) => !order?.assignee_ids.includes(p.id),
                ),
              ].map((person) => ({
                id: person.id ?? "no-lead",
                label: person.name,
                chosen: to.leadId === person.id,
                onPress: () => setTo((t) => ({ ...t, leadId: person.id })),
              }))}
            />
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
              />
            </FieldGroup>
            <Panel kind="lead">
              <View accessibilityLiveRegion="polite" style={styles.lines}>
                {lines.map((line, i) =>
                  !preview?.ok ? (
                    <StatusLine
                      key={line}
                      icon="alert"
                      color={colors.redlineText}
                      label={line}
                    />
                  ) : i === 0 ? (
                    <PlacedHours
                      key={line}
                      words={line}
                      over={preview.overloadedAfter}
                    />
                  ) : (
                    <StatusLine
                      key={line}
                      icon="warning"
                      color={colors.amberText}
                      label={line}
                    />
                  ),
                )}
                {/* Early or late here warns; it never blocks Update. */}
                {reading ? <PmReading {...reading} /> : null}
                <Tag label={draftCopy.proposalOnly} />
              </View>
            </Panel>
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
    borderBottomWidth: 1,
    gap: spacing.unit,
  },
  headTitle: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  body: { padding: spacing.lg, gap: spacing.md },
  lines: { gap: spacing.unit },
  row: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
    gap: spacing.unit,
  },
  // Its actions' own height is the room under them.
  placement: { paddingBottom: spacing.unit },
  titleLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    flexWrap: "wrap",
    columnGap: spacing.sm,
  },
  rowActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.xl,
  },
  footer: { gap: spacing.unit },
});
