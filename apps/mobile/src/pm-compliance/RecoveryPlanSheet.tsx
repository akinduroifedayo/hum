import { t } from "@hum/i18n/mobile";
import {
  createPmRecoveryPlanner,
  liveCrews,
  type PmRecoveryChoice,
  type PmRecoveryNames,
  type PmRecoveryPlanApi,
  type PmRecoveryPlanner,
  type PmRecoveryPlannerState,
  type PmRecoveryReview,
  type PmRecoveryReviewRow,
  pmRecoveryBlocked,
  pmRecoveryBlockedText,
  pmRecoveryChangeLines,
  pmRecoveryChanging,
  pmRecoveryLeaveOutText,
  pmRecoveryLoadLine,
  pmRecoveryMaySave,
  pmRecoveryNeedsReason,
  pmRecoveryNotices,
  pmRecoveryPlanFirstText,
  pmRecoverySavedText,
  pmRecoverySaveText,
  pmRecoveryShifts,
  pmRecoveryTitle,
  pmRecoveryToPlan,
  pmRecoveryWarnings,
  shiftHoursLabel,
  siteToday,
  siteWorkers,
  spokenText,
  withPmRecoveryCrew,
  withPmRecoveryDay,
  pmRecoveryPlanCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { FormSheet, OptionSheet, SecondaryAction } from "../asset-types/ui";
import { ChoiceField, Field, FieldGroup, Note } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { ReasonField } from "../work-orders/WeekLockSheets";
import { dayText } from "./copy.ts";
import { calendarDay } from "./model.ts";

export interface RecoveryPlanning {
  api: PmRecoveryPlanApi;
  schedule: PmRecoveryNames;
  onSaved: (text: string) => void;
  /** The site, the role or the session no longer allows it. */
  onRefused: () => void;
}

export function RecoveryPlanSheet({
  planning,
  ids,
  timeZone,
  online,
  onChanged,
  onClose,
}: {
  planning: RecoveryPlanning;
  ids: readonly string[];
  timeZone: string;
  online: boolean;
  /** Work may have changed, so the list behind the sheet loads again. */
  onChanged: () => void;
  onClose: (saved: boolean) => void;
}) {
  const latest = useRef({ planning, onChanged, onClose });
  latest.current = { planning, onChanged, onClose };
  const [planner] = useState(() =>
    createPmRecoveryPlanner({
      ids,
      api: planning.api,
      onSaved: (saved, finished) => {
        const now = latest.current;
        now.onChanged();
        if (finished) now.onClose(true);
        now.planning.onSaved(pmRecoverySavedText(saved));
      },
      onRefused: () => {
        const now = latest.current;
        now.onClose(false);
        now.onChanged();
        now.planning.onRefused();
      },
    }),
  );
  const state = useSyncExternalStore(planner.subscribe, planner.read);
  const { notice, step, busy, review } = state;
  useEffect(() => {
    if (notice)
      AccessibilityInfo.announceForAccessibility(pmRecoveryNotices[notice]);
  }, [notice]);
  const { colors } = useShell();
  const form = step === "form";
  const close = () => {
    if (busy) return;
    if (notice === "save_unknown") onChanged();
    if (!form && online) void planner.back();
    else onClose(false);
  };
  const again = !form && review === null;
  return (
    <FormSheet
      title={
        form
          ? t("mobile.pm-recovery-plan.edit")
          : t("mobile.pm-recovery-plan.reviewTitle")
      }
      confirm={
        form
          ? {
              label: words.review,
              disabled: !online,
              busy: busy !== null,
              onPress: () => void planner.review(),
            }
          : again
            ? {
                label: words.reviewAgain,
                disabled: !online,
                busy: busy !== null,
                onPress: () => void planner.reviewAgain(),
              }
            : {
                label: pmRecoverySaveText(pmRecoveryChanging(review).length),
                disabled: !online || !pmRecoveryMaySave(state),
                busy: busy !== null,
                onPress: () => void planner.save(),
              }
      }
      dismiss={form || !online ? undefined : { label: words.back, back: true }}
      onClose={close}
    >
      <HumText type="row-title" color={colors.textPrimary}>
        {pmRecoveryTitle(state.ids.length)}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {form ? words.formNote : words.scoreNote}
      </HumText>
      {online ? null : (
        <Note tone="neutral" icon="no-connection" body={words.offline} />
      )}
      {notice ? (
        <Note tone="redline" icon="alert" body={pmRecoveryNotices[notice]} />
      ) : null}
      {form ? (
        <PlanForm
          planner={planner}
          state={state}
          schedule={planning.schedule}
          timeZone={timeZone}
        />
      ) : review ? (
        <PlanReview
          planner={planner}
          state={state}
          review={review}
          schedule={planning.schedule}
          online={online}
        />
      ) : null}
    </FormSheet>
  );
}

const KEEP = "keep";
const NONE = "none";
const choiceValue = (choice: PmRecoveryChoice) =>
  choice === undefined ? KEEP : (choice ?? NONE);
const choiceOf = (value: string): PmRecoveryChoice =>
  value === KEEP ? undefined : value === NONE ? null : value;

function PlanForm({
  planner,
  state,
  schedule,
  timeZone,
}: {
  planner: PmRecoveryPlanner;
  state: PmRecoveryPlannerState;
  schedule: PmRecoveryNames;
  timeZone: string;
}) {
  const { platform } = useShell();
  const [picking, setPicking] = useState<
    "lead" | "crew" | "day" | "shift" | null
  >(null);
  const { form } = state;
  const shifts = pmRecoveryShifts(form, schedule.shifts);
  const options = {
    lead: [
      { id: KEEP, label: words.keep },
      { id: NONE, label: words.noLead },
      ...siteWorkers(schedule.people).map(({ id, name }) => ({
        id,
        label: name,
      })),
    ],
    crew: [
      { id: KEEP, label: words.keep },
      { id: NONE, label: words.noCrew },
      ...liveCrews(schedule.crews).map(({ id, name }) => ({ id, label: name })),
    ],
    shift: shifts.map((shift) => ({
      id: shift.id,
      label: shift.name,
      detail: shiftHoursLabel(shift),
    })),
  };
  const chosen = {
    lead: choiceValue(form.lead),
    crew: choiceValue(form.crew),
    shift: form.shift,
  };
  const shown = (field: keyof typeof options, none: string) =>
    options[field].find((option) => option.id === chosen[field])?.label ?? none;
  const pickDay = (date: Date) =>
    planner.edit(withPmRecoveryDay(form, calendarDay(date), schedule));
  const day = new Date(
    `${form.day || siteToday(new Date(), timeZone)}T12:00:00`,
  );
  const pick = (id: string) => {
    if (picking === "lead") planner.edit({ ...form, lead: choiceOf(id) });
    if (picking === "crew")
      planner.edit(withPmRecoveryCrew(form, choiceOf(id), schedule));
    if (picking === "shift") planner.edit({ ...form, shift: id });
    setPicking(null);
  };
  return (
    <>
      <FieldGroup>
        <ChoiceField
          label={words.lead}
          value={shown("lead", words.unlisted)}
          onPress={() => setPicking("lead")}
        />
        <ChoiceField
          label={words.crew}
          value={shown("crew", words.unlisted)}
          onPress={() => setPicking("crew")}
        />
        <ChoiceField
          label={words.day}
          value={form.day ? dayText(form.day) : words.keep}
          onPress={() => {
            if (platform === "android")
              DateTimePickerAndroid.open({
                mode: "date",
                value: day,
                onValueChange: (_, date) => pickDay(date),
              });
            else setPicking((was) => (was === "day" ? null : "day"));
          }}
        />
      </FieldGroup>
      {platform === "ios" && picking === "day" ? (
        <DateTimePicker
          mode="date"
          display="inline"
          value={day}
          onValueChange={(_, date) => pickDay(date)}
        />
      ) : null}
      {form.day === "" ? null : (
        <>
          {shifts.length === 0 ? (
            <Note tone="redline" icon="alert" body={words.noShifts} />
          ) : (
            <FieldGroup>
              <ChoiceField
                label={words.shift}
                value={shown("shift", words.pickShift)}
                onPress={() => setPicking("shift")}
              />
              <Field
                label={words.start}
                help={words.startHelper}
                value={form.start}
                onChangeText={(start) => planner.edit({ ...form, start })}
              />
            </FieldGroup>
          )}
          <SecondaryAction
            label={words.clearPlace}
            onPress={() => {
              setPicking(null);
              planner.edit(withPmRecoveryDay(form, "", schedule));
            }}
          />
        </>
      )}
      {picking && picking !== "day" ? (
        <OptionSheet
          title={words[picking]}
          options={options[picking]}
          selected={chosen[picking]}
          onPick={pick}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </>
  );
}

function PlanReview({
  planner,
  state,
  review,
  schedule,
  online,
}: {
  planner: PmRecoveryPlanner;
  state: PmRecoveryPlannerState;
  review: PmRecoveryReview;
  schedule: PmRecoveryNames;
  online: boolean;
}) {
  const { colors } = useShell();
  const { notice, stale } = state;
  const blocked = pmRecoveryBlocked(review);
  const toPlan = pmRecoveryToPlan(state);
  const reasonProblem =
    notice === "reason_blank" || notice === "reason_too_long"
      ? pmRecoveryNotices[notice]
      : null;
  return (
    <>
      {blocked.length > 0 ? (
        <Note
          tone="redline"
          icon="alert"
          body={pmRecoveryBlockedText(blocked.length)}
        />
      ) : null}
      {online && toPlan.length > 0 ? (
        <SecondaryAction
          label={pmRecoveryPlanFirstText(toPlan.length)}
          onPress={() => void planner.planFirst()}
        />
      ) : null}
      {online && blocked.length > 0 && blocked.length < review.rows.length ? (
        <SecondaryAction
          label={pmRecoveryLeaveOutText(blocked.length)}
          onPress={() => void planner.leaveOut()}
        />
      ) : null}
      {review.rows.map((row) => (
        <ReviewRow
          key={row.work_order.id}
          row={row}
          schedule={schedule}
          stale={stale.includes(row.work_order.id)}
        />
      ))}
      {review.loads.length > 0 ? (
        <View style={styles.row}>
          <HumText
            type="row-title"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {words.loads}
          </HumText>
          {review.loads.map((load) => {
            const { text, over } = pmRecoveryLoadLine(load, schedule);
            return (
              <View key={load.crew_id ?? NONE} style={styles.row}>
                <HumText type="body" color={colors.textSecondary}>
                  {text}
                </HumText>
                {over ? <Flag text={over} /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {pmRecoveryNeedsReason(review) ? (
        <ReasonField
          label={words.reason}
          helper={words.reasonHelper}
          value={state.reason}
          onChange={planner.setReason}
          message={reasonProblem}
        />
      ) : null}
    </>
  );
}

function ReviewRow({
  row,
  schedule,
  stale,
}: {
  row: PmRecoveryReviewRow;
  schedule: PmRecoveryNames;
  stale: boolean;
}) {
  const { colors } = useShell();
  const { work_order: order, problem } = row;
  const lines = pmRecoveryChangeLines(row, schedule);
  return (
    <View style={styles.row}>
      <HumText type="row-title" color={colors.textPrimary}>
        {[order.number, order.title ?? words.unlisted]
          .filter((part) => part !== null)
          .join(" · ")}
      </HumText>
      {stale ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.changedSince}
        </HumText>
      ) : null}
      {problem ? (
        <Flag text={problem} />
      ) : lines.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.unchanged}
        </HumText>
      ) : (
        lines.map((line) => (
          <View
            key={line.field}
            accessible
            accessibilityLabel={spokenText(line.spoken)}
          >
            <HumText type="body" color={colors.textPrimary}>
              {line.text}
            </HumText>
          </View>
        ))
      )}
      {pmRecoveryWarnings(row).map((warning) => (
        <Flag key={warning} text={warning} />
      ))}
    </View>
  );
}

function Flag({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.flag}>
      <Icon name="alert" size={16} color={colors.redlineText} />
      <HumText type="body" color={colors.redlineText} style={styles.fill}>
        {text}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { gap: spacing.unit },
  flag: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
});
