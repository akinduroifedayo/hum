import { t } from "@hum/i18n/mobile";
import {
  type HoldReason,
  holdNoteProblem,
  holdReasonIconOf,
  liveTimeCategories,
  NORMAL_CATEGORY,
  spokenText,
  type TimeCategory,
  type WorkOrder,
  workOrderStatusLabels,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { segmentedLook } from "../primitives";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset, useSafeWidth } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import {
  type PhoneHoldPanelView,
  type PhoneTimeStripView,
  parsePhoneManualTime,
} from "./hold-model.ts";
import { codeOf } from "./model.ts";

/**
 * Approved phone Hold panel (PHONE STANDARD · WO-1039).
 * Inset group showing On hold pill + hold icon, right-aligned mono duration,
 * reason icon + reason + who/when, optional inset note, and unmet readiness.
 */
export function PhoneHoldPanel({ panel }: { panel: PhoneHoldPanelView }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.holdCard,
        {
          backgroundColor: colors.holdPanelBg,
          borderColor: colors.hairline,
        },
      ]}
      accessibilityRole="summary"
      accessibilityLabel={spokenText(
        t("mobile.work-orders.HoldSection.PhoneHoldPanel.accessibilityLabel", {
          reason: panel.reason,
          duration: panel.duration,
          heldByAt: panel.heldByAt,
        }),
      )}
    >
      <View style={styles.holdHead}>
        <View style={[styles.amberPill, { backgroundColor: colors.amberBg }]}>
          <Icon name="hold" size={14} color={colors.amberText} />
          <HumText
            type="meta"
            color={colors.amberText}
            lines={{ normal: 1, large: "wrap" }}
          >
            {t("mobile.work-orders.HoldSection.PhoneHoldPanel")}
          </HumText>
        </View>
        <View style={styles.durationWrap}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            lines={{ normal: 1, large: "wrap" }}
          >
            {t("mobile.work-orders.HoldSection.PhoneHoldPanel.2")}
          </HumText>
          <HumText
            type="body"
            mono
            color={colors.textPrimary}
            lines={{ normal: 1, large: "wrap" }}
          >
            {panel.duration}
          </HumText>
        </View>
      </View>

      <View style={styles.reasonRow}>
        <View style={styles.iconLane}>
          <Icon name={panel.icon} size={20} color={colors.amber} />
        </View>
        <View style={styles.reasonBody}>
          <HumText type="body" color={colors.textPrimary} style={styles.bold}>
            {panel.reason}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {panel.heldByAt}
            {panel.pending
              ? t("mobile.work-orders.HoldSection.PhoneHoldPanel.3")
              : ""}
          </HumText>
          {panel.note ? (
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.noteText}
            >
              {panel.note}
            </HumText>
          ) : null}
        </View>
      </View>

      {panel.unmetSummary ? (
        <View
          style={[styles.readinessLine, { borderTopColor: colors.hairline }]}
        >
          <View style={styles.iconLane}>
            <Icon name="alert" size={16} color={colors.amberText} />
          </View>
          <HumText type="meta" color={colors.amberText} style={styles.flex}>
            {panel.unmetSummary}
          </HumText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Approved per-person Time worked strip (DESIGN.md strip C).
 * Tabular mono readouts, separate On hold duration, 48pt hit targets on controls.
 */
export function PhoneTimeStrip({
  strip,
  startGuarded,
  onStartTimer,
  onStopTimer,
  onAddTime,
}: {
  strip: PhoneTimeStripView;
  startGuarded: boolean;
  onStartTimer: () => void;
  onStopTimer: () => void;
  onAddTime: () => void;
}) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.timeCard,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairline,
        },
      ]}
    >
      <View style={styles.timeHeader}>
        <View style={styles.timeTitleRow}>
          <HumText type="title-section" color={colors.textPrimary}>
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip")}
          </HumText>
          <HumText
            type="body"
            mono
            color={colors.textPrimary}
            style={styles.bold}
          >
            {strip.workedText}
          </HumText>
          {strip.timersStopped ? (
            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.work-orders.HoldSection.PhoneTimeStrip.2")}
            </HumText>
          ) : null}
        </View>
        {strip.heldText ? (
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip.3")}{" "}
            <HumText type="meta" mono color={colors.textSecondary}>
              {strip.heldText}
            </HumText>{" "}
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip.4")}
          </HumText>
        ) : null}
      </View>

      {strip.myTimer.stoppedByHoldLine ? (
        <View
          style={[
            styles.stoppedBanner,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.hairline,
            },
          ]}
        >
          <Icon name="hold" size={14} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textPrimary} style={styles.flex}>
            {strip.myTimer.stoppedByHoldLine}
          </HumText>
        </View>
      ) : null}

      {strip.people.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.work-orders.HoldSection.PhoneTimeStrip.5")}
        </HumText>
      ) : (
        <View style={styles.personList}>
          {strip.people.map((person) => (
            <View
              key={person.personId}
              style={[styles.personRow, { borderTopColor: colors.hairline }]}
            >
              <View style={styles.personLeft}>
                <Icon name="timer" size={16} color={colors.textSecondary} />
                <View style={styles.flex}>
                  <HumText type="body" color={colors.textPrimary}>
                    {person.name}
                    {person.isViewer
                      ? t("mobile.work-orders.HoldSection.PhoneTimeStrip.6")
                      : ""}
                  </HumText>
                  <HumText
                    type="meta"
                    color={
                      person.running
                        ? colors.focus
                        : person.whileOnHold
                          ? colors.amberText
                          : colors.textSecondary
                    }
                  >
                    {person.running
                      ? t("mobile.work-orders.HoldSection.PhoneTimeStrip.7")
                      : t("mobile.work-orders.HoldSection.PhoneTimeStrip.8")}
                    {person.whileOnHold
                      ? t("mobile.work-orders.HoldSection.PhoneTimeStrip.9")
                      : ""}
                  </HumText>
                </View>
              </View>
              <HumText type="body" mono color={colors.textPrimary}>
                {person.duration}
              </HumText>
            </View>
          ))}
        </View>
      )}

      {strip.myTimer.canLog ? (
        <View style={[styles.timeActions, { borderTopColor: colors.hairline }]}>
          {strip.myTimer.canStart ? (
            <Press
              label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label")}
              onPress={startGuarded ? undefined : onStartTimer}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: colors.ctaPrimaryBg,
                  opacity: startGuarded ? 0.5 : 1,
                },
              ]}
            >
              <Icon name="timer" size={16} color={colors.ctaPrimaryFg} />
              <HumText
                type="body"
                color={colors.ctaPrimaryFg}
                style={styles.bold}
              >
                {t("mobile.work-orders.HoldSection.PhoneTimeStrip.10")}
              </HumText>
            </Press>
          ) : strip.myTimer.canStop ? (
            <Press
              label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label.2")}
              onPress={onStopTimer}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.hairlineStrong,
                  borderWidth: 1,
                },
              ]}
            >
              <Icon name="pause" size={16} color={colors.textPrimary} />
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.bold}
              >
                {t("mobile.work-orders.HoldSection.PhoneTimeStrip.11")}
              </HumText>
            </Press>
          ) : null}
          <Press
            label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label.3")}
            onPress={onAddTime}
            style={[
              styles.actionBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.hairlineStrong,
                borderWidth: 1,
              },
            ]}
          >
            <HumText type="body" color={colors.textPrimary}>
              {t("mobile.work-orders.HoldSection.PhoneTimeStrip.12")}
            </HumText>
          </Press>
        </View>
      ) : null}
    </View>
  );
}

/**
 * A hold sheet's title and Cancel. At accessibility sizes Cancel sits on its
 * own line above the title, so it stays on screen (#502); the title still
 * comes first to the screen reader.
 */
export function SheetHeader({
  title,
  cancel,
  onClose,
}: {
  title: string;
  cancel: string;
  onClose: () => void;
}) {
  const { colors, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  return (
    <View style={[styles.sheetHeader, large && styles.sheetHeaderStacked]}>
      <HumText
        type="title-section"
        accessibilityRole="header"
        color={colors.textPrimary}
        style={styles.sheetTitle}
      >
        {title}
      </HumText>
      <TextButton
        label={cancel}
        onPress={onClose}
        align={large ? "end" : "center"}
      />
    </View>
  );
}

/**
 * Put on hold modal sheet (#144-23 / #145-15).
 * Requires a reason, optional note, names running timers that stop,
 * preserves selections on failure with Retry, and works offline.
 */
export function PutOnHoldSheet({
  order,
  siteName,
  reasons,
  timersWarning,
  error,
  onSubmit,
  onClose,
}: {
  order: WorkOrder;
  siteName: string;
  reasons: readonly HoldReason[];
  timersWarning: string | null;
  error: string | null;
  onSubmit: (reasonKey: string, note: string | null) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);

  useBack(onClose);

  const confirm = () => {
    if (!reasonKey) {
      setReasonError(
        t("mobile.work-orders.HoldSection.PutOnHoldSheet.confirm"),
      );
      return;
    }
    if (holdNoteProblem(note)) {
      setNoteError(
        t("mobile.work-orders.HoldSection.PutOnHoldSheet.confirm.2"),
      );
      return;
    }
    setReasonError(null);
    setNoteError(null);
    onSubmit(reasonKey, note.trim() ? note.trim() : null);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.sheetBackdrop}
      >
        <View
          style={[
            styles.sheetCard,
            {
              backgroundColor: colors.surface,
              paddingBottom: bottomInset + spacing.md,
            },
          ]}
        >
          <SheetHeader
            title={t("mobile.work-orders.HoldSection.PutOnHoldSheet", {
              codeOf: codeOf(order),
            })}
            cancel={t("mobile.work-orders.HoldSection.PutOnHoldSheet.label")}
            onClose={onClose}
          />

          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
          >
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.work-orders.HoldSection.PutOnHoldSheet.2", {
                workOrderStatusLabels: workOrderStatusLabels[order.status],
              })}
            </HumText>

            {timersWarning ? (
              <View
                style={[styles.warningBox, { backgroundColor: colors.amberBg }]}
              >
                <Icon name="timer" size={16} color={colors.amberText} />
                <HumText
                  type="body"
                  color={colors.amberText}
                  style={styles.flex}
                >
                  {timersWarning}
                </HumText>
              </View>
            ) : null}

            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.work-orders.HoldSection.PutOnHoldSheet.3")}
            </HumText>

            <View style={styles.reasonOptions}>
              {reasons.map((r) => {
                const selected = reasonKey === r.key;
                return (
                  <Press
                    key={r.key}
                    label={r.name}
                    role="radio"
                    state={{ selected }}
                    onPress={() => {
                      setReasonKey(r.key);
                      setReasonError(null);
                    }}
                    style={[
                      styles.reasonOption,
                      {
                        borderColor: selected
                          ? colors.textPrimary
                          : colors.controlLine,
                        backgroundColor: selected
                          ? colors.surfaceSubtle
                          : colors.surfaceElevated,
                      },
                    ]}
                  >
                    <Icon
                      name={holdReasonIconOf(r)}
                      size={18}
                      color={
                        selected ? colors.textPrimary : colors.textSecondary
                      }
                    />
                    <HumText
                      type="body"
                      color={colors.textPrimary}
                      style={styles.flex}
                    >
                      {r.name}
                    </HumText>
                    {selected ? (
                      <Icon name="check" size={16} color={colors.textPrimary} />
                    ) : null}
                  </Press>
                );
              })}
            </View>

            {reasonError ? (
              <HumText type="meta" color={colors.redlineText}>
                {reasonError}
              </HumText>
            ) : null}

            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.work-orders.HoldSection.PutOnHoldSheet.4", {
                siteName,
              })}
            </HumText>

            <View style={styles.fieldGroup}>
              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.work-orders.HoldSection.PutOnHoldSheet.5")}
              </HumText>
              <TextInput
                value={note}
                onChangeText={(v) => {
                  setNote(v);
                  if (noteError) setNoteError(null);
                }}
                multiline
                placeholder={t(
                  "mobile.work-orders.HoldSection.PutOnHoldSheet.placeholder",
                )}
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.noteInput,
                  {
                    color: colors.textPrimary,
                    borderColor: colors.controlLine,
                    backgroundColor: colors.surfaceElevated,
                  },
                ]}
              />
              {noteError ? (
                <HumText type="meta" color={colors.redlineText}>
                  {noteError}
                </HumText>
              ) : null}
            </View>

            {error ? (
              <View
                style={[styles.errorBox, { backgroundColor: colors.redlineBg }]}
              >
                <HumText
                  type="body"
                  color={colors.redlineText}
                  style={styles.flex}
                >
                  {error}
                </HumText>
                {reasonKey ? (
                  <TextButton
                    label={t(
                      "mobile.work-orders.HoldSection.PutOnHoldSheet.label.2",
                    )}
                    onPress={confirm}
                  />
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.sheetFooter}>
            <PrimaryButton
              label={t("mobile.work-orders.HoldSection.PutOnHoldSheet.label.4")}
              onPress={confirm}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const standardTimeIcons = new Map<string, IconName>([
  [NORMAL_CATEGORY, "clock"],
  ["overtime", "timer"],
  ["travel", "pin"],
]);

export function TimeCategoryField({
  categories,
  selected,
  current,
  onChoose,
}: {
  categories: readonly TimeCategory[];
  selected: string;
  current?: string;
  onChoose: (key: string) => void;
}) {
  const { colors, fontScale, platform, scheme } = useShell();
  const width = useSafeWidth();
  const [expanded, setExpanded] = useState(false);
  const label = t("mobile.work-orders.time.category");
  const more = t("mobile.work-orders.time.moreCategories");
  const seg = segmentedLook(colors, scheme, platform);
  const stacked = fontScale >= largeTextScale || width < 320;
  const standard = [...standardTimeIcons.keys()].flatMap((key) =>
    categories.filter((category) => category.key === key),
  );
  const extra = categories.filter(({ key }) => !standardTimeIcons.has(key));
  const chosenExtra = extra.find(({ key }) => key === selected);
  const caption = ({ name, multiplier }: TimeCategory) =>
    Number(multiplier) === 1
      ? name
      : t("mobile.work-orders.time.categoryMultiplier", { name, multiplier });

  const option = (category: TimeCategory, index: number, segment: boolean) => {
    const chosen = selected === category.key;
    const isCurrent = current === category.key;
    const color = chosen ? colors.textPrimary : colors.textSecondary;
    return (
      <Press
        key={category.key}
        label={
          isCurrent
            ? t("mobile.cost.time.currentOption", {
                category: caption(category),
              })
            : caption(category)
        }
        role="radio"
        state={{ checked: chosen, disabled: isCurrent }}
        onPress={isCurrent ? undefined : () => onChoose(category.key)}
        style={[
          styles.categoryOption,
          segment
            ? {
                flex: stacked ? undefined : 1,
                justifyContent: stacked ? "flex-start" : "center",
                minHeight: seg.minHeight,
                borderRadius: seg.segmentRadius,
                backgroundColor: chosen ? seg.chosenColor : undefined,
                boxShadow: chosen ? seg.chosenShadow : undefined,
              }
            : {
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.controlLine,
                backgroundColor: chosen
                  ? colors.surfaceSubtle
                  : colors.surfaceElevated,
              },
          segment && seg.material && index > 0
            ? stacked
              ? { borderTopWidth: 1, borderTopColor: seg.borderColor }
              : { borderLeftWidth: 1, borderLeftColor: seg.borderColor }
            : null,
        ]}
      >
        {chosen && segment && seg.material ? (
          <Icon name="check" size={16} color={color} />
        ) : null}
        <Icon
          name={standardTimeIcons.get(category.key) ?? "clock"}
          size={16}
          color={color}
        />
        <HumText type="meta" color={color} style={styles.categoryText}>
          {isCurrent
            ? t("mobile.cost.time.currentOption", {
                category: caption(category),
              })
            : caption(category)}
        </HumText>
        {chosen && !segment ? (
          <Icon name="check" size={16} color={color} />
        ) : null}
      </Press>
    );
  };

  return (
    <View style={styles.fieldGroup}>
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(label)}
        style={[
          styles.categoryTrack,
          {
            flexDirection: stacked ? "column" : "row",
            padding: seg.padding,
            borderRadius:
              stacked && seg.material ? radius.md : seg.borderRadius,
            borderWidth: seg.borderWidth,
            borderColor: seg.borderColor,
            backgroundColor: seg.trackColor,
          },
        ]}
      >
        {standard.map((category, index) => option(category, index, true))}
      </View>
      {extra.length ? (
        <>
          <Press
            label={chosenExtra ? `${more}. ${caption(chosenExtra)}` : more}
            state={{ expanded }}
            onPress={() => setExpanded(!expanded)}
            style={styles.categoryOption}
          >
            {chosenExtra ? (
              <Icon name="clock" size={16} color={colors.textPrimary} />
            ) : null}
            <HumText type="body" color={colors.textPrimary} style={styles.flex}>
              {chosenExtra ? caption(chosenExtra) : more}
            </HumText>
            <Icon name="chevron-down" size={16} color={colors.textSecondary} />
          </Press>
          {expanded ? (
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={spokenText(more)}
              style={styles.fieldGroup}
            >
              {extra.map((category, index) => option(category, index, false))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function TimeEntrySheet({
  title,
  saveLabel,
  categories,
  onSubmit,
  onClose,
  children,
  manual = false,
  disabled = false,
}: {
  title: string;
  saveLabel: string;
  categories: readonly TimeCategory[];
  onSubmit: (category: string) => void;
  onClose: () => void;
  children: ReactNode;
  manual?: boolean;
  disabled?: boolean;
}) {
  const { colors, fontScale, platform, reduceMotion } = useShell();
  const [category, setCategory] = useState(NORMAL_CATEGORY);
  const live = liveTimeCategories(categories);
  const selected = live.some(({ key }) => key === category)
    ? category
    : NORMAL_CATEGORY;

  useBack(onClose);

  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={platform === "ios" ? "padding" : undefined}
        style={styles.sheetBackdrop}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.sheetCard,
            {
              backgroundColor: colors.surface,
              height:
                fontScale >= largeTextScale ? "88%" : manual ? "72%" : "52%",
            },
          ]}
        >
          <SheetHeader
            title={title}
            cancel={t("mobile.work-orders.HoldSection.ManualTimeSheet.label")}
            onClose={onClose}
          />
          <PinnedBarScope
            style={styles.timeSheetBody}
            bar={
              <PinnedActionBar background={colors.surface}>
                <PrimaryButton
                  label={saveLabel}
                  disabled={disabled}
                  onPress={() => onSubmit(selected)}
                />
              </PinnedActionBar>
            }
          >
            {(clearance) => (
              <ScrollView
                contentContainerStyle={[
                  styles.sheetContent,
                  styles.timeSheetContent,
                  clearance === null ? null : { paddingBottom: clearance },
                ]}
                keyboardShouldPersistTaps="handled"
              >
                {children}
                <TimeCategoryField
                  categories={live}
                  selected={selected}
                  onChoose={setCategory}
                />
              </ScrollView>
            )}
          </PinnedBarScope>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Add-only manual time sheet on phone (works offline). */
export function ManualTimeSheet({
  order,
  categories,
  onSubmit,
  onClose,
}: {
  order: WorkOrder;
  categories: readonly TimeCategory[];
  onSubmit: (
    startedAt: string,
    endedAt: string,
    duration: string,
    category: string,
  ) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("30");
  const [error, setError] = useState<string | null>(null);

  const confirm = (category: string) => {
    const parsed = parsePhoneManualTime(
      hours,
      minutes,
      new Date().toISOString(),
    );
    if (!parsed) {
      setError(t("mobile.work-orders.HoldSection.ManualTimeSheet.confirm"));
      return;
    }
    setError(null);
    onSubmit(parsed.started_at, parsed.ended_at, parsed.duration, category);
  };

  return (
    <TimeEntrySheet
      manual
      title={t("mobile.work-orders.HoldSection.ManualTimeSheet", {
        codeOf: codeOf(order),
      })}
      saveLabel={t("mobile.work-orders.HoldSection.ManualTimeSheet.label.2")}
      categories={categories}
      onSubmit={confirm}
      onClose={onClose}
    >
      <HumText type="body" color={colors.textSecondary}>
        {t("mobile.work-orders.HoldSection.ManualTimeSheet.2")}
      </HumText>
      <View style={styles.manualRow}>
        <View style={styles.flex}>
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.work-orders.HoldSection.ManualTimeSheet.3")}
          </HumText>
          <TextInput
            value={hours}
            onChangeText={(v) => {
              setHours(v);
              if (error) setError(null);
            }}
            keyboardType="number-pad"
            style={[
              styles.numInput,
              {
                color: colors.textPrimary,
                borderColor: colors.controlLine,
                backgroundColor: colors.surfaceElevated,
              },
            ]}
          />
        </View>
        <View style={styles.flex}>
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.work-orders.HoldSection.ManualTimeSheet.4")}
          </HumText>
          <TextInput
            value={minutes}
            onChangeText={(v) => {
              setMinutes(v);
              if (error) setError(null);
            }}
            keyboardType="number-pad"
            style={[
              styles.numInput,
              {
                color: colors.textPrimary,
                borderColor: colors.controlLine,
                backgroundColor: colors.surfaceElevated,
              },
            ]}
          />
        </View>
      </View>
      {error ? (
        <HumText type="meta" color={colors.redlineText}>
          {error}
        </HumText>
      ) : null}
    </TimeEntrySheet>
  );
}

export function StopTimerSheet({
  startedAt,
  canStop,
  categories,
  onSubmit,
  onClose,
}: {
  startedAt: string;
  canStop: boolean;
  categories: readonly TimeCategory[];
  onSubmit: (category: string) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!canStop) return;
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, [canStop]);

  const seconds = Math.max(
    0,
    Math.floor((now - Date.parse(startedAt)) / 1_000),
  );
  const elapsed = [
    Math.floor(seconds / 3600),
    String(Math.floor(seconds / 60) % 60).padStart(2, "0"),
    String(seconds % 60).padStart(2, "0"),
  ].join(":");

  return (
    <TimeEntrySheet
      title={t("mobile.work-orders.time.stopTimer")}
      saveLabel={t("mobile.work-orders.time.stopAndSave")}
      categories={categories}
      disabled={!canStop}
      onSubmit={onSubmit}
      onClose={onClose}
    >
      {canStop ? (
        <View style={styles.elapsed}>
          <Icon name="timer" size={20} color={colors.textPrimary} />
          <HumText type="title-page" mono color={colors.textPrimary}>
            {elapsed}
          </HumText>
        </View>
      ) : (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityLiveRegion="polite"
        >
          {t("mobile.work-orders.time.timerChanged")}
        </HumText>
      )}
    </TimeEntrySheet>
  );
}

/** 10-second Undo banner shown on phone after putting a work order on hold. */
export function PhoneHoldUndoBar({
  text,
  onUndo,
  onDismiss,
}: {
  text: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.undoBar,
        {
          backgroundColor: colors.dock,
          borderColor: colors.hairline,
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <HumText type="body" color={colors.textOnFill} style={styles.flex}>
        {text}
      </HumText>
      <Press
        label={t("mobile.work-orders.HoldSection.PhoneHoldUndoBar.label")}
        onPress={onUndo}
        style={styles.undoAction}
      >
        <HumText type="body" color={colors.ctaPrimaryBg} style={styles.bold}>
          {t("mobile.work-orders.HoldSection.PhoneHoldUndoBar")}
        </HumText>
      </Press>
      <Press
        label={t("mobile.work-orders.HoldSection.PhoneHoldUndoBar.label.2")}
        onPress={onDismiss}
        style={styles.undoAction}
      >
        <Icon name="close" size={16} color={colors.textOnFill} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  holdCard: {
    borderRadius: radius.sheet,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  holdHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  amberPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  durationWrap: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  reasonRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  iconLane: {
    width: 24,
    alignItems: "center",
    paddingTop: 2,
  },
  reasonBody: {
    flex: 1,
    gap: 4,
  },
  noteText: {
    marginTop: 4,
  },
  readinessLine: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  timeCard: {
    borderRadius: radius.sheet,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  timeHeader: {
    gap: 4,
  },
  timeTitleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  stoppedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  personList: {
    gap: 0,
  },
  personRow: {
    borderTopWidth: 1,
    paddingVertical: spacing.sm,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  personLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  timeActions: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  actionBtn: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  sheetCard: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    maxHeight: "88%",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  sheetHeaderStacked: {
    flexDirection: "column-reverse",
    alignItems: "flex-end",
    gap: 0,
  },
  sheetTitle: {
    flexShrink: 1,
    alignSelf: "stretch",
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetContent: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  warningBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  reasonOptions: {
    gap: spacing.sm,
  },
  reasonOption: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  fieldGroup: {
    gap: 6,
  },
  noteInput: {
    minHeight: 76,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
    textAlignVertical: "top",
    fontSize: 15,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  sheetFooter: {
    paddingTop: spacing.sm,
  },
  timeSheetBody: { marginHorizontal: -spacing.md },
  timeSheetContent: { paddingHorizontal: spacing.md },
  categoryTrack: { overflow: "hidden" },
  categoryOption: {
    minHeight: 48,
    padding: spacing.unit,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  categoryText: { flexShrink: 1 },
  elapsed: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  manualRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  numInput: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    fontSize: 16,
  },
  undoBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  undoAction: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  bold: {
    fontWeight: "600",
  },
  flex: {
    flex: 1,
  },
});
