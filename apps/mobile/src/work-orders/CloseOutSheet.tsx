import {
  type AssetDowntime,
  type CloseOut,
  type CloseOutChanges,
  type CloseOutProblem,
  type CloseOutRule,
  type CloseOutSetting,
  type CloseOutValueField,
  type CloseOutView,
  type ConfirmReason,
  checklistCountLine,
  checklistGap,
  checklistGate,
  closeOutRuleFor,
  closeOutValueFields,
  closeOutView,
  confirmReasonLabels,
  confirmReasons,
  isWorkType,
  OTHER_KEY,
  type PickValue,
  type Role,
  type SiteCrew,
  type SitePerson,
  type TimeSheet,
  type WorkOrderEvent,
  type WorkOrderStatus,
  workTypeLabels,
} from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { type ReactNode, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { Attachments, type PhoneMedia } from "./Attachments";
import type { ChecklistOnPhone } from "./checklist.ts";
import {
  addPart,
  type CloseOutDraft,
  type CloseOutGap,
  type CloseOutPanel,
  closeOutGapsOf,
  closeOutLayoutOf,
  closeOutPanelOf,
  closeOutRoleOf,
  confirmForProblemOf,
  draftChanges,
  draftOf,
  gapSummaryOf,
  gapsFromMissing,
  gapText,
  listIntroOf,
  listOptionsOf,
  type PickField,
  partsTrailOf,
  pickRowOf,
  problemText,
  recordedLineOf,
  requiredCountOf,
  type SummaryRow,
  stepPart,
  timeRowsOf,
  toggleNoParts,
  type WaitingFor,
} from "./close-out-model.ts";
import { checklistCopy, closeOutCopy as words } from "./copy.ts";
import { codeOf } from "./model.ts";
import { CompleteBar } from "./SlideToComplete";
import type {
  CloseOutResult,
  CompleteResult,
  ConfirmResult,
  WorkOrderNode,
} from "./store.ts";

type CloseOutOrder = { id: string; site_id: string; work_type: string };

/** What the work order page needs for close-out by hand (#162), all of it working with no signal. */
export interface PhoneCloseOut {
  shown: (workOrderId: string) => CloseOut | null;
  /** The site's lists and required fields as the phone last pulled them. */
  setting: CloseOutSetting;
  /** False until the site's first pull lands: then each field is typed (P6, P7). */
  listsKnown: boolean;
  siteCode: string;
  suggestions: (typed: string) => string[];
  lateOf: (workOrderId: string) => boolean;
  save: (order: CloseOutOrder, changes: CloseOutChanges) => CloseOutResult;
  complete: (
    order: CloseOutOrder & { status: string },
    changes: CloseOutChanges,
    nowIso: string,
  ) => CompleteResult | CloseOutResult;
  confirmFor: (
    workOrderId: string,
    input: { for: string; reason: ConfirmReason; note: string | null },
  ) => ConfirmResult;
}

/** The shared close-out view (web and phone read it the same way) for this work order. */
export function closeOutViewFor(input: {
  closeOut: PhoneCloseOut;
  order: WorkOrderNode;
  viewer: { id: string; roles: readonly Role[] };
  people: readonly Pick<SitePerson, "id" | "name">[];
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  sheet: TimeSheet;
}): { view: CloseOutView; shown: CloseOut | null; rule: CloseOutRule } {
  const shown = input.closeOut.shown(input.order.id);
  return {
    shown,
    rule: closeOutRuleFor(input.closeOut.setting, input.order.work_type),
    view: closeOutView({
      status: input.order.status,
      workType: input.order.work_type,
      plan: input.order,
      crews: input.crews,
      viewer: input.viewer,
      people: input.people,
      timePersonIds: input.sheet.people.map((p) => p.person_id),
      setting: input.closeOut.setting,
      closeOut: shown,
      workedMs: input.sheet.worked_ms,
    }),
  };
}

const typeLabel = (workType: string) =>
  isWorkType(workType) ? workTypeLabels[workType] : workType;

const isValueField = (field: unknown): field is CloseOutValueField =>
  (closeOutValueFields as readonly unknown[]).includes(field);

/**
 * The close-out sheet (#145 capture-first sheet A, #162 boards P1 to P11):
 * capture, What happened, Parts used, the note and Time, with slide to
 * complete pinned under it. Complete saves, confirms as the person typing
 * it and moves to Complete, all on the phone first.
 */
export function CloseOutSheet({
  closeOut,
  order,
  rule,
  view,
  shown,
  sheet,
  personId,
  siteName,
  timeZone,
  online,
  asset,
  media,
  checklist,
  onGoToChecklist,
  onChecklistBlocked,
  onCompleted,
  onClose,
}: {
  closeOut: PhoneCloseOut;
  order: WorkOrderNode;
  rule: CloseOutRule;
  view: CloseOutView;
  shown: CloseOut | null;
  sheet: TimeSheet;
  personId: string;
  siteName: string;
  timeZone: string;
  online: boolean;
  asset: { name: string; downtime: AssetDowntime | null } | null;
  media?: PhoneMedia;
  checklist?: ChecklistOnPhone;
  onGoToChecklist?: (id?: string, number?: number, remaining?: number) => void;
  onChecklistBlocked?: () => void;
  onCompleted: () => void;
  onClose: () => void;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const topInset = useTopInset();
  const { height } = useWindowDimensions();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const [draft, setDraft] = useState<CloseOutDraft>(() => draftOf(shown));
  const [tried, setTried] = useState(false);
  const [hubGaps, setHubGaps] = useState<CloseOutGap[]>([]);
  const [saveError, setSaveError] = useState<{
    field: CloseOutValueField;
    text: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<PickField | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const at = useRef<Record<string, number>>({});

  const code = codeOf(order);
  const layout = closeOutLayoutOf(view);
  const checklistState = checklist?.state;
  const requiredSteps = checklistState?.required_left ?? 0;
  const firstStep = checklistState?.sections
    .flatMap((section) => section.steps)
    .find((step) => step.missing);
  const checklistUnknown = checklist?.known === false;
  // The work type requires a checklist and the phone holds none (#400).
  const noChecklist =
    checklistGap(
      rule,
      checklist?.known ? checklistGate(checklist.state) : null,
    ) === "none";
  const needsChecklist = words.needsChecklist(typeLabel(order.work_type));
  const goToChecklist = () => {
    keepTyped();
    onGoToChecklist?.(firstStep?.step.id, firstStep?.number, requiredSteps);
  };
  const lists = closeOut.listsKnown ? "lists" : online ? "loading" : "typed";
  const local = closeOutGapsOf(draft, rule, sheet.worked_ms);
  const gaps = tried ? (local.length > 0 ? local : hubGaps) : [];
  const gapOf = (field: string) => gaps.find((g) => g.field === field) ?? null;
  const summary = gapSummaryOf(gaps, order.work_type);
  const count = requiredCountOf(draft, rule);
  const time = timeRowsOf(
    sheet,
    personId,
    asset?.downtime && asset.downtime.work_order_id === order.id
      ? asset.downtime
      : null,
    timeZone,
  );

  const change = (next: CloseOutDraft) => {
    setDraft(next);
    setSaveError(null);
    setError(null);
  };
  const keepTyped = () => {
    const keep = draftChanges(draft, shown, true);
    if (Object.keys(keep).length > 0) closeOut.save(order, keep);
  };
  const cancel = () => {
    keepTyped();
    onClose();
  };
  useBack(cancel);

  const toTop = (announce: string) => {
    scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
    AccessibilityInfo.announceForAccessibility(announce);
  };
  const goTo = (field: string) => {
    const spot = at.current;
    const y =
      field === "problem" || field === "cause" || field === "remedy"
        ? (spot.group ?? 0) + (spot.box ?? 0) + (spot[field] ?? 0)
        : spot[field];
    if (y !== undefined)
      scroll.current?.scrollTo({
        y: Math.max(0, y - spacing.lg),
        animated: !reduceMotion,
      });
  };

  /** Completes, or shows what stops it; answers whether it completed. */
  const attempt = (): boolean => {
    if (noChecklist) {
      setTried(true);
      keepTyped();
      toTop(needsChecklist);
      return false;
    }
    if (checklistUnknown || requiredSteps > 0) {
      if (requiredSteps > 0) onChecklistBlocked?.();
      setTried(true);
      keepTyped();
      toTop(
        checklistUnknown
          ? checklistCopy.unavailableTitle
          : checklistCopy.stepsLeft(requiredSteps),
      );
      return false;
    }
    if (local.length > 0) {
      setTried(true);
      keepTyped();
      const first = gapSummaryOf(local, order.work_type);
      if (first) toTop(`${first.title}. ${first.body}`);
      return false;
    }
    const result = closeOut.complete(
      order,
      draftChanges(draft, shown),
      new Date().toISOString(),
    );
    if (result.ok) {
      onCompleted();
      return true;
    }
    if ("closeout" in result) {
      const gate = result.closeout.checklist;
      if (gate?.attached && gate.required_left > 0) {
        onGoToChecklist?.(gate.first_missing_step_id ?? undefined);
        return false;
      }
      if (result.closeout.checklistGap === "none") {
        setTried(true);
        toTop(needsChecklist);
        return false;
      }
      const found = gapsFromMissing(result.closeout.missing);
      if (found.length === 0) {
        setError(words.completeFailed);
        return false;
      }
      setTried(true);
      setHubGaps(found);
      const first = gapSummaryOf(found, order.work_type);
      if (first) toTop(`${first.title}. ${first.body}`);
      return false;
    }
    if ("field" in result && isValueField(result.field) && "problem" in result)
      setSaveError({
        field: result.field,
        text: problemText(result.field, result.problem as CloseOutProblem),
      });
    else setError(words.completeFailed);
    return false;
  };
  const button = () => {
    if (local.length > 0) {
      attempt();
      return;
    }
    Alert.alert(words.confirmTitle(code), words.confirmBody, [
      { text: words.cancel, style: "cancel" },
      { text: words.confirmAct, onPress: () => void attempt() },
    ]);
  };

  const place = (key: string) => (y: number) => {
    at.current[key] = y;
  };

  const body = (
    <KeyboardAvoidingView
      behavior={ios ? "padding" : undefined}
      style={[styles.fill, { backgroundColor: colors.canvas }]}
    >
      <View
        style={styles.fill}
        importantForAccessibility={
          picking && !ios ? "no-hide-descendants" : "auto"
        }
      >
        <ScrollView
          ref={scroll}
          style={styles.fill}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Press label={words.cancel} onPress={cancel} style={styles.cancel}>
              <HumText type="body-large" color={colors.textPrimary}>
                {words.cancel}
              </HumText>
            </Press>
            <View style={styles.titleRow}>
              <HumText
                type="title-page"
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {words.title}
              </HumText>
              <RecordTag code={code} />
            </View>
            <HumText type="body" color={colors.textSecondary}>
              {words.metaLine(
                typeLabel(order.work_type),
                asset?.name ?? null,
                order.priority,
              )}
            </HumText>
          </View>

          {tried && (requiredSteps > 0 || checklistUnknown || noChecklist) ? (
            <View
              style={[
                styles.summary,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.redline,
                },
              ]}
              accessibilityLiveRegion="polite"
            >
              <HumText type="body" color={colors.redlineText}>
                {checklistUnknown
                  ? checklistCopy.unavailableTitle
                  : noChecklist
                    ? needsChecklist
                    : checklistCopy.stepsLeft(requiredSteps)}
              </HumText>
              {onGoToChecklist && !noChecklist ? (
                <TextButton
                  label={
                    firstStep
                      ? checklistCopy.goToStep(firstStep.number)
                      : checklistCopy.title
                  }
                  align="start"
                  onPress={goToChecklist}
                />
              ) : null}
            </View>
          ) : null}
          {summary ? (
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.summary,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.redline,
                },
              ]}
            >
              <Icon name="alert" size={22} color={colors.redlineText} />
              <View style={styles.fill}>
                <HumText
                  type="body-large"
                  color={colors.redlineText}
                  style={styles.strong}
                >
                  {summary.title}
                </HumText>
                <HumText type="body" color={colors.textPrimary}>
                  {summary.body}
                </HumText>
                <Press
                  label={summary.goTo}
                  onPress={() => goTo(summary.first)}
                  style={styles.link}
                >
                  <HumText
                    type="body"
                    color={colors.textPrimary}
                    style={styles.underline}
                  >
                    {summary.goTo}
                  </HumText>
                </Press>
              </View>
            </View>
          ) : null}

          {media ? (
            <Attachments
              media={media}
              order={order}
              heading={false}
              tileHeight={56}
            />
          ) : null}

          {lists === "typed" ? (
            <InfoLine icon="no-connection">
              <HumText type="body" color={colors.textPrimary}>
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {words.noConnection}
                </HumText>
                {words.noLists(siteName)}
              </HumText>
            </InfoLine>
          ) : layout.failure ? (
            <InfoLine icon="info">
              <HumText type="body" color={colors.textSecondary}>
                {words.aiOff(siteName)}
              </HumText>
            </InfoLine>
          ) : (
            <InfoLine icon="info">
              <HumText type="body" color={colors.textSecondary}>
                {words.routineNote(typeLabel(order.work_type))}
                {rule.close_automatically ? words.closesItself(siteName) : ""}
              </HumText>
            </InfoLine>
          )}

          {layout.failure ? (
            <View onLayout={(e) => place("group")(e.nativeEvent.layout.y)}>
              <SectionHead
                title={words.whatHappened}
                trail={
                  lists === "loading" || count.of === 0
                    ? null
                    : words.requiredCount(count.filled, count.of)
                }
              />
              {lists === "loading" ? (
                <>
                  <Skeleton />
                  <InfoLine icon="clock">
                    <HumText type="body" color={colors.textSecondary}>
                      {words.gettingLists(siteName)}
                    </HumText>
                  </InfoLine>
                </>
              ) : (
                <View onLayout={(e) => place("box")(e.nativeEvent.layout.y)}>
                  <Box>
                    {(["problem", "cause", "remedy"] as const).map(
                      (field, i) => (
                        <View
                          key={field}
                          onLayout={(e) => place(field)(e.nativeEvent.layout.y)}
                        >
                          <PickRow
                            field={field}
                            pick={draft[field]}
                            required={rule.required.includes(field)}
                            typed={lists === "typed"}
                            gap={gapOf(field)}
                            refusal={
                              saveError?.field === field ? saveError.text : null
                            }
                            first={i === 0}
                            onOpen={() => setPicking(field)}
                            onType={(text) =>
                              change({
                                ...draft,
                                [field]:
                                  text === "" ? null : { key: OTHER_KEY, text },
                              })
                            }
                          />
                        </View>
                      ),
                    )}
                  </Box>
                </View>
              )}
            </View>
          ) : null}

          {layout.checklist ||
          checklistUnknown ||
          (checklistState?.total ?? 0) > 0 ? (
            <View>
              <SectionHead
                title={words.checklist}
                trail={
                  requiredSteps > 0
                    ? checklistCopy.stepsLeft(requiredSteps)
                    : null
                }
              />
              <Box>
                <View style={styles.row}>
                  <Icon
                    name={
                      tried && (requiredSteps > 0 || noChecklist)
                        ? "alert"
                        : "checklist"
                    }
                    size={20}
                    color={
                      tried && (requiredSteps > 0 || noChecklist)
                        ? colors.redlineText
                        : colors.textSecondary
                    }
                  />
                  <View style={styles.fill}>
                    <HumText type="body" color={colors.textPrimary}>
                      {checklistUnknown
                        ? checklistCopy.unavailableTitle
                        : checklistState?.total
                          ? checklistCountLine(checklistState)
                          : words.noChecklist}
                    </HumText>
                    {onGoToChecklist &&
                    (checklistUnknown || checklistState?.total) ? (
                      <TextButton
                        label={
                          firstStep
                            ? checklistCopy.goToStep(firstStep.number)
                            : checklistCopy.title
                        }
                        align="start"
                        onPress={goToChecklist}
                      />
                    ) : null}
                  </View>
                </View>
              </Box>
            </View>
          ) : null}

          {layout.parts ? (
            <View onLayout={(e) => place("parts")(e.nativeEvent.layout.y)}>
              <PartsSection
                draft={draft}
                trail={partsTrailOf(draft, layout)}
                gap={gapOf("parts")}
                refusal={
                  saveError?.field === "parts_used" ? saveError.text : null
                }
                siteCode={closeOut.siteCode}
                suggestions={closeOut.suggestions}
                large={large}
                onChange={change}
              />
            </View>
          ) : null}

          {layout.note || draft.note !== "" ? (
            <View>
              <SectionHead title={words.note} trail={words.optional} />
              <TextInput
                value={draft.note}
                onChangeText={(note) => change({ ...draft, note })}
                multiline
                placeholder={words.notePlaceholder}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={words.note}
                style={[
                  styles.noteInput,
                  {
                    color: colors.textPrimary,
                    backgroundColor: colors.surface,
                    borderColor: colors.hairlineStrong,
                  },
                ]}
              />
              {saveError?.field === "note" ? (
                <FieldError text={saveError.text} />
              ) : null}
            </View>
          ) : null}

          <View onLayout={(e) => place("time")(e.nativeEvent.layout.y)}>
            <SectionHead
              title={words.time}
              trail={words.fromTimer}
              tone={gapOf("time") ? "error" : "normal"}
            />
            {gapOf("time") ? (
              <FieldError text={gapText({ field: "time", reason: "empty" })} />
            ) : null}
            <Box>
              <TimeRow
                icon="timer"
                label={words.myTime}
                value={time.mine}
                none={words.noneLogged}
                large={large}
                first
              />
              {asset ? (
                <TimeRow
                  icon="pause"
                  label={words.downtimeOn(asset.name)}
                  value={time.downtime}
                  none={words.noneRecorded}
                  large={large}
                />
              ) : null}
            </Box>
          </View>

          {error ? <FieldError text={error} /> : null}
        </ScrollView>
        <CompleteBar
          code={code}
          disabled={lists === "loading"}
          onComplete={attempt}
          onButton={button}
        />
      </View>
      {picking ? (
        <PickListScreen
          field={picking}
          options={listOptionsOf(closeOut.setting, order.work_type, picking)}
          intro={listIntroOf(
            closeOut.setting,
            order.work_type,
            picking,
            siteName,
          )}
          value={draft[picking]}
          onPick={(pick) => {
            change({ ...draft, [picking]: pick });
            setPicking(null);
          }}
          onBack={() => setPicking(null)}
        />
      ) : null}
    </KeyboardAvoidingView>
  );

  if (ios)
    return (
      <Modal
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={cancel}
      >
        <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
          <View
            style={[styles.grabber, { backgroundColor: colors.hairlineStrong }]}
          />
          {body}
        </View>
      </Modal>
    );
  // Android: a Material 3 modal bottom sheet over a scrim (#145).
  return (
    <Modal transparent animationType="slide" onRequestClose={cancel}>
      <View style={styles.fill}>
        <Press label={words.cancel} onPress={cancel} style={styles.scrim}>
          <View />
        </Press>
        <View
          style={[
            styles.androidSheet,
            {
              height: height - topInset - spacing.sm,
              backgroundColor: colors.canvas,
            },
          ]}
        >
          <View
            style={[styles.grabber, { backgroundColor: colors.hairlineStrong }]}
          />
          {body}
        </View>
      </View>
    </Modal>
  );
}

function InfoLine({ icon, children }: { icon: IconName; children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View style={styles.infoLine}>
      <Icon name={icon} size={20} color={colors.textSecondary} />
      <View style={styles.fill}>{children}</View>
    </View>
  );
}

function SectionHead({
  title,
  trail,
  tone = "normal",
}: {
  title: string;
  trail: string | null;
  tone?: "normal" | "error";
}) {
  const { colors, fontScale } = useShell();
  const color = tone === "error" ? colors.redlineText : colors.textPrimary;
  return (
    <View
      style={[
        styles.sectionHead,
        fontScale >= largeTextScale && styles.sectionHeadStacked,
      ]}
    >
      <HumText
        type="title-section"
        color={color}
        accessibilityRole="header"
        style={styles.shrink}
      >
        {title}
      </HumText>
      {trail ? (
        <HumText
          type="meta"
          color={tone === "error" ? colors.redlineText : colors.textSecondary}
          style={styles.shrink}
        >
          {trail}
        </HumText>
      ) : null}
    </View>
  );
}

function Box({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.box,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {children}
    </View>
  );
}

function FieldError({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.fieldError} accessibilityLiveRegion="polite">
      <Icon name="alert" size={18} color={colors.redlineText} />
      <HumText type="body" color={colors.redlineText} style={styles.fill}>
        {text}
      </HumText>
    </View>
  );
}

/** P6: static field skeletons, never animated, on the first online open only. */
function Skeleton() {
  const { colors } = useShell();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.box,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {[120, 100, 132].map((w, i) => (
        <View
          key={w}
          style={[
            styles.skeletonRow,
            i > 0 && {
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.hairline,
            },
          ]}
        >
          <View
            style={[
              styles.bar,
              { width: w * 0.6, backgroundColor: colors.surfaceSubtle },
            ]}
          />
          <View
            style={[
              styles.bar,
              styles.barTall,
              { width: w * 1.9, backgroundColor: colors.surfaceSubtle },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

function PickRow({
  field,
  pick,
  required,
  typed,
  gap,
  refusal,
  first,
  onOpen,
  onType,
}: {
  field: PickField;
  pick: PickValue | null;
  required: boolean;
  typed: boolean;
  gap: CloseOutGap | null;
  refusal: string | null;
  first: boolean;
  onOpen: () => void;
  onType: (text: string) => void;
}) {
  const { colors } = useShell();
  const row = pickRowOf(field, pick, { required, typed });
  const wrong = gap !== null || refusal !== null;
  const labelColor = wrong ? colors.redlineText : colors.textSecondary;
  const label = (
    <HumText type="meta" color={labelColor}>
      {row.label.map((s, i) => (
        <HumText
          key={s.text}
          type="meta"
          color={
            wrong
              ? colors.redlineText
              : s.strong
                ? colors.textPrimary
                : labelColor
          }
          style={s.strong ? styles.strong : undefined}
        >
          {i > 0 ? ` · ${s.text}` : s.text}
        </HumText>
      ))}
    </HumText>
  );
  const message = refusal ?? (gap ? gapText(gap) : null);
  const divider = first
    ? null
    : {
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.hairline,
      };
  if (typed)
    return (
      <View style={[styles.pickRow, divider]}>
        {label}
        <TextInput
          value={pick?.text ?? ""}
          onChangeText={onType}
          placeholder={row.placeholder}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={row.label.map((s) => s.text).join(", ")}
          multiline
          style={[styles.typed, { color: colors.textPrimary }]}
        />
        {message ? <FieldError text={message} /> : null}
      </View>
    );
  return (
    <Press
      label={`${row.label.map((s) => s.text).join(", ")}: ${row.value ?? row.placeholder}`}
      hint={message ?? undefined}
      onPress={onOpen}
      style={[styles.pickRow, divider]}
    >
      <View style={styles.pickLine}>
        <View style={styles.fill}>
          {label}
          <HumText
            type="body-large"
            color={row.value ? colors.textPrimary : colors.textMuted}
          >
            {row.value ?? row.placeholder}
          </HumText>
        </View>
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      </View>
      {message ? <FieldError text={message} /> : null}
    </Press>
  );
}

function PartsSection({
  draft,
  trail,
  gap,
  refusal,
  siteCode,
  suggestions,
  large,
  onChange,
}: {
  draft: CloseOutDraft;
  trail: string;
  gap: CloseOutGap | null;
  refusal: string | null;
  siteCode: string;
  suggestions: (typed: string) => string[];
  large: boolean;
  onChange: (draft: CloseOutDraft) => void;
}) {
  const { colors } = useShell();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const parts = draft.parts ?? [];
  const offered = adding
    ? suggestions(text)
        .filter((name) => !parts.some((p) => p.name === name))
        .slice(0, 5)
    : [];
  const commit = (name: string, picked: boolean) => {
    const typed = name.trim();
    if (typed === "") return;
    onChange(
      addPart(draft, typed, picked || suggestions(typed).includes(typed)),
    );
    setText("");
    setAdding(false);
  };
  const divider = {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  };
  const message = refusal ?? (gap ? gapText(gap) : null);
  return (
    <View style={styles.section}>
      <SectionHead
        title={words.partsUsed}
        trail={trail}
        tone={message ? "error" : "normal"}
      />
      {message ? <FieldError text={message} /> : null}
      <Box>
        {parts.map((part, i) => (
          <View
            key={part.name}
            style={[
              styles.partRow,
              large && styles.partRowStacked,
              i > 0 && divider,
            ]}
          >
            <View style={styles.partName}>
              <Icon name="part" size={20} color={colors.textSecondary} />
              <View style={styles.fill}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {part.name}
                </HumText>
                {part.typedBefore ? (
                  <HumText type="meta" color={colors.textSecondary}>
                    {words.typedBefore(siteCode)}
                  </HumText>
                ) : null}
              </View>
            </View>
            <View
              accessible
              accessibilityLabel={words.quantityOf(part.name, part.quantity)}
              accessibilityRole="adjustable"
              accessibilityActions={[
                { name: "increment" },
                { name: "decrement" },
              ]}
              onAccessibilityAction={(e) =>
                onChange(
                  stepPart(
                    draft,
                    i,
                    e.nativeEvent.actionName === "increment" ? 1 : -1,
                  ),
                )
              }
              style={[styles.stepper, { borderColor: colors.hairlineStrong }]}
            >
              <Press
                label={
                  part.quantity === 1
                    ? words.removePart(part.name)
                    : words.fewer(part.name)
                }
                onPress={() => onChange(stepPart(draft, i, -1))}
                style={styles.step}
              >
                <HumText type="body-large" color={colors.textPrimary}>
                  −
                </HumText>
              </Press>
              <HumText type="body-large" mono color={colors.textPrimary}>
                {part.quantity}
              </HumText>
              <Press
                label={words.more(part.name)}
                onPress={() => onChange(stepPart(draft, i, 1))}
                style={styles.step}
              >
                <Icon name="plus" size={18} color={colors.textPrimary} />
              </Press>
            </View>
          </View>
        ))}
        {adding ? (
          <View style={[styles.addRow, parts.length > 0 && divider]}>
            <View style={styles.partName}>
              <Icon name="part" size={20} color={colors.textSecondary} />
              <TextInput
                value={text}
                onChangeText={setText}
                autoFocus
                placeholder={words.partNamePlaceholder}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={words.addPart}
                returnKeyType="done"
                onSubmitEditing={() => commit(text, false)}
                style={[
                  styles.typed,
                  styles.fill,
                  { color: colors.textPrimary },
                ]}
              />
              <Press
                label={words.addThisPart}
                onPress={() => commit(text, false)}
                style={styles.step}
              >
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {words.addThisPart}
                </HumText>
              </Press>
            </View>
            {offered.map((name) => (
              <Press
                key={name}
                label={words.suggestion(name)}
                onPress={() => commit(name, true)}
                style={styles.suggestion}
              >
                <HumText type="body" color={colors.textPrimary}>
                  {name}
                </HumText>
                <HumText type="meta" color={colors.textSecondary}>
                  {words.typedBefore(siteCode)}
                </HumText>
              </Press>
            ))}
          </View>
        ) : (
          <Press
            label={words.addPart}
            onPress={() => setAdding(true)}
            style={[styles.row, parts.length > 0 && divider]}
          >
            <Icon name="part" size={20} color={colors.textPrimary} />
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {words.addPart}
            </HumText>
            <Icon name="plus" size={20} color={colors.textPrimary} />
          </Press>
        )}
        {parts.length === 0 ? (
          <Press
            label={words.noPartsUsed}
            role="radio"
            state={{ checked: draft.parts !== null }}
            onPress={() => onChange(toggleNoParts(draft))}
            style={[styles.row, divider]}
          >
            <Radio on={draft.parts !== null} />
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {words.noPartsUsed}
            </HumText>
          </Press>
        ) : null}
      </Box>
    </View>
  );
}

function Radio({ on }: { on: boolean }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.radio,
        {
          borderColor: on ? colors.textPrimary : colors.textSecondary,
          backgroundColor: on ? colors.textPrimary : "transparent",
        },
      ]}
    >
      {on ? (
        <View style={[styles.radioDot, { backgroundColor: colors.surface }]} />
      ) : null}
    </View>
  );
}

function TimeRow({
  icon,
  label,
  value,
  none,
  large,
  first = false,
}: {
  icon: IconName;
  label: string;
  value: string | null;
  none: string;
  large: boolean;
  first?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value ?? none}`}
      style={[
        styles.row,
        large && styles.timeStacked,
        !first && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.hairline,
        },
      ]}
    >
      <View style={[styles.partName, !large && styles.fill]}>
        <Icon name={icon} size={20} color={colors.textSecondary} />
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.fill}
        >
          {label}
        </HumText>
      </View>
      <HumText
        type="body-large"
        mono={value !== null}
        color={value ? colors.textPrimary : colors.textSecondary}
        style={large ? styles.timeValueStacked : undefined}
      >
        {value ?? none}
      </HumText>
    </View>
  );
}

/**
 * A screen stacked over the sheet: an iOS form sheet, or on Android drawn
 * over the sheet (or page) in its own window.
 */
function Layer({
  over,
  onClose,
  children,
}: {
  /** `sheet`: drawn inside the close-out sheet on Android, already clear of the status bar. */
  over: "sheet" | "page";
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  if (platform === "ios")
    return (
      <Modal
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={onClose}
      >
        <View
          style={[
            styles.fill,
            { backgroundColor: colors.canvas, paddingTop: spacing.md },
          ]}
        >
          {children}
        </View>
      </Modal>
    );
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: colors.canvas,
          paddingTop: over === "page" ? topInset : spacing.md,
        },
      ]}
    >
      {children}
    </View>
  );
}

/** P2: a site list in a stacked sheet, ending in Other, which asks for the words. */
function PickListScreen({
  field,
  options,
  intro,
  value,
  onPick,
  onBack,
}: {
  field: PickField;
  options: ReturnType<typeof listOptionsOf>;
  intro: string;
  value: PickValue | null;
  onPick: (pick: PickValue) => void;
  onBack: () => void;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const [other, setOther] = useState(value?.key === OTHER_KEY);
  const [text, setText] = useState(value?.key === OTHER_KEY ? value.text : "");
  const [blank, setBlank] = useState(false);
  useBack(onBack);
  const done = () => {
    if (text.trim() === "") {
      setBlank(true);
      return;
    }
    onPick({ key: OTHER_KEY, text });
  };
  return (
    <Layer over="sheet" onClose={onBack}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: bottomInset + spacing["3xl"] },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <Press label={words.back} onPress={onBack} style={styles.back}>
            <Icon name="chevron-left" size={22} color={colors.textPrimary} />
            <HumText type="body-large" color={colors.textPrimary}>
              {words.back}
            </HumText>
          </Press>
          <View style={styles.header}>
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {words.fieldName[field]}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {intro}
            </HumText>
          </View>
          <Box>
            {options.map((option, i) => {
              const isOther = option.key === OTHER_KEY;
              const on = isOther ? other : !other && value?.key === option.key;
              return (
                <View
                  key={option.key}
                  style={
                    i > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.hairline,
                    }
                  }
                >
                  <Press
                    label={
                      option.hint
                        ? `${option.name}. ${option.hint}`
                        : option.name
                    }
                    role="radio"
                    state={{ checked: on }}
                    onPress={() =>
                      isOther
                        ? setOther(true)
                        : onPick({ key: option.key, text: option.name })
                    }
                    style={styles.row}
                  >
                    <Radio on={on} />
                    <View style={styles.fill}>
                      <HumText type="body-large" color={colors.textPrimary}>
                        {option.name}
                      </HumText>
                      {option.hint ? (
                        <HumText type="meta" color={colors.textSecondary}>
                          {option.hint}
                        </HumText>
                      ) : null}
                    </View>
                  </Press>
                  {isOther && other ? (
                    <View style={styles.otherBox}>
                      <TextInput
                        value={text}
                        onChangeText={(next) => {
                          setText(next);
                          setBlank(false);
                        }}
                        autoFocus
                        multiline
                        placeholder={words.otherPlaceholder}
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel={`${words.fieldName[field]}, ${words.other}`}
                        style={[
                          styles.noteInput,
                          {
                            color: colors.textPrimary,
                            backgroundColor: colors.surface,
                            borderColor: colors.hairlineStrong,
                          },
                        ]}
                      />
                      {blank ? <FieldError text={words.otherBlank} /> : null}
                      <PrimaryButton label={words.done} onPress={done} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Box>
        </ScrollView>
      </KeyboardAvoidingView>
    </Layer>
  );
}

/**
 * Confirm in someone's place (Q8, #145-34): why they can't, with Other in
 * words; the person confirming and the reason are recorded. Confirm, never edit.
 */
export function ConfirmForScreen({
  who,
  me,
  onSubmit,
  onCancel,
}: {
  who: WaitingFor;
  me: string;
  onSubmit: (reason: ConfirmReason, note: string | null) => ConfirmResult;
  onCancel: () => void;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const [reason, setReason] = useState<ConfirmReason | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  useBack(onCancel);
  const submit = () => {
    const problem = confirmForProblemOf(reason, note, who.first);
    if (problem || reason === null) {
      setError(problem);
      return;
    }
    const result = onSubmit(reason, note.trim() === "" ? null : note.trim());
    if (!result.ok)
      setError(
        "field" in result
          ? confirmForProblemOf(reason, note, who.first)
          : words.confirmChanged,
      );
  };
  return (
    <Layer over="page" onClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {words.confirmForTitle(who.name)}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {words.confirmForIntro(who.first)}
            </HumText>
          </View>
          <View style={styles.section}>
            <SectionHead title={words.whyCant(who.first)} trail={null} />
            <Box>
              {confirmReasons.map((r, i) => (
                <Press
                  key={r}
                  label={confirmReasonLabels[r]}
                  role="radio"
                  state={{ checked: reason === r }}
                  onPress={() => {
                    setReason(r);
                    setError(null);
                  }}
                  style={[
                    styles.row,
                    i > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.hairline,
                    },
                  ]}
                >
                  <Radio on={reason === r} />
                  <HumText
                    type="body-large"
                    color={colors.textPrimary}
                    style={styles.fill}
                  >
                    {confirmReasonLabels[r]}
                  </HumText>
                </Press>
              ))}
            </Box>
          </View>
          <View style={styles.section}>
            <SectionHead
              title={words.reason}
              trail={reason === "other" ? words.required : words.optional}
            />
            <TextInput
              value={note}
              onChangeText={(next) => {
                setNote(next);
                setError(null);
              }}
              multiline
              accessibilityLabel={words.reason}
              accessibilityHint={words.reasonHelp(who.first)}
              style={[
                styles.noteInput,
                {
                  color: colors.textPrimary,
                  backgroundColor: colors.surface,
                  borderColor: colors.hairlineStrong,
                },
              ]}
            />
            <HumText type="meta" color={colors.textSecondary}>
              {words.reasonHelp(who.first)}
            </HumText>
          </View>
          <HumText type="body" color={colors.textSecondary}>
            {recordedLineOf(me, who.name, reason, note)}
          </HumText>
          {error ? <FieldError text={error} /> : null}
        </ScrollView>
        <View
          style={[styles.footer, { paddingBottom: bottomInset + spacing.md }]}
        >
          <PrimaryButton
            label={words.confirmForAct(who.first)}
            onPress={submit}
          />
          <TextButton label={words.cancel} tone="neutral" onPress={onCancel} />
        </View>
      </KeyboardAvoidingView>
    </Layer>
  );
}

/** The close-out block on the work order page (P8, P12, P13). */
export function CloseOutBlock({
  closeOut,
  order,
  rule,
  view,
  shown,
  events,
  timeZone,
  onContinue,
  onConfirmFor,
}: {
  closeOut: PhoneCloseOut;
  order: WorkOrderNode;
  rule: CloseOutRule;
  view: CloseOutView;
  shown: CloseOut | null;
  events: readonly WorkOrderEvent[];
  timeZone: string;
  onContinue: () => void;
  onConfirmFor: (who: WaitingFor) => void;
}) {
  const { colors } = useShell();
  const completedAt =
    [...events].reverse().find((e) => e.to_status === "complete")?.made_at ??
    order.status_since;
  const panel: CloseOutPanel = closeOutPanelOf({
    status: order.status,
    closeOut: shown,
    rule,
    role: closeOutRoleOf(view),
    sync: order.sync,
    completedAt,
    late: closeOut.lateOf(order.id),
    timeZone,
  });
  if (panel.kind === "none") return null;
  return (
    <View
      style={[
        styles.block,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {panel.kind === "summary" ? (
        <>
          {panel.saved ? (
            <View style={styles.savedLine}>
              <Icon name="phone" size={18} color={colors.textPrimary} />
              <HumText type="body" color={colors.textPrimary}>
                {panel.saved}
              </HumText>
            </View>
          ) : null}
          {panel.note ? (
            <HumText type="body" color={colors.textSecondary}>
              {panel.note}
            </HumText>
          ) : null}
          {panel.late ? (
            <View style={styles.infoLine}>
              <Icon name="history" size={20} color={colors.textPrimary} />
              <View style={styles.fill}>
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {words.lateTitle}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {words.lateBody}
                </HumText>
              </View>
            </View>
          ) : null}
          <SummaryRows
            rows={panel.rows}
            divided={panel.saved !== null || panel.late}
          />
        </>
      ) : panel.kind === "draft" ? (
        <>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.strong}
          >
            {words.savedNotConfirmed}
          </HumText>
          <SummaryRows rows={panel.rows} divided />
          <PrimaryButton
            label={words.continueCloseOut}
            tone="secondary"
            onPress={onContinue}
          />
        </>
      ) : (
        <WaitingBlock
          panel={panel}
          complete={(order.status as WorkOrderStatus) === "complete"}
          onConfirmFor={onConfirmFor}
        />
      )}
    </View>
  );
}

function WaitingBlock({
  panel,
  complete,
  onConfirmFor,
}: {
  panel: Extract<CloseOutPanel, { kind: "waiting" }>;
  complete: boolean;
  onConfirmFor: (who: WaitingFor) => void;
}) {
  const { colors } = useShell();
  const who = panel.confirmFor;
  return (
    <>
      {complete ? (
        <HumText type="meta" color={colors.textSecondary}>
          {words.cantCloseYet}
        </HumText>
      ) : null}
      {who ? (
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.strong}
        >
          {words.waitingFor(who.name)}
        </HumText>
      ) : null}
      <SummaryRows rows={panel.rows} divided={who !== null} />
      <View style={styles.infoLine}>
        <Icon name="lock" size={18} color={colors.textSecondary} />
        <HumText type="body" color={colors.textSecondary} style={styles.fill}>
          {who ? words.lockNote(who.first) : words.lockNoteNoConfirm}
        </HumText>
      </View>
      {who ? (
        <>
          <InfoLine icon="info">
            <HumText type="meta" color={colors.textSecondary}>
              {words.confirmForLine(who.first)}
            </HumText>
          </InfoLine>
          <PrimaryButton
            label={words.confirmFor(who.first)}
            tone="secondary"
            onPress={() => onConfirmFor(who)}
          />
        </>
      ) : null}
    </>
  );
}

function SummaryRows({
  rows,
  divided,
}: {
  rows: readonly SummaryRow[];
  divided: boolean;
}) {
  const { colors, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  if (rows.length === 0) return null;
  return (
    <View
      style={[
        styles.summaryRows,
        divided && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.hairline,
        },
      ]}
    >
      {rows.map((row) => (
        <View
          key={row.label}
          accessible
          accessibilityLabel={`${row.label}: ${row.value}`}
          style={[styles.summaryRow, large && styles.summaryRowStacked]}
        >
          <HumText
            type="body"
            color={colors.textSecondary}
            style={large ? undefined : styles.summaryLabel}
          >
            {row.label}
          </HumText>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.fill}
          >
            {row.value}
          </HumText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  underline: { textDecorationLine: "underline", fontWeight: "600" },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing["3xl"],
    gap: spacing.xl,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: radius.pill,
    marginTop: spacing.sm,
  },
  scrim: { flex: 1, backgroundColor: shadows.scrim },
  androidSheet: {
    borderTopLeftRadius: radius.sheet + spacing.sm,
    borderTopRightRadius: radius.sheet + spacing.sm,
    overflow: "hidden",
  },
  header: { gap: spacing.sm, paddingTop: spacing.sm },
  cancel: {
    alignSelf: "flex-start",
    minHeight: 44,
    justifyContent: "center",
  },
  back: {
    alignSelf: "flex-start",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  summary: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderRadius: radius.sheet,
  },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  infoLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  section: { gap: spacing.sm },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  sectionHeadStacked: { flexDirection: "column", alignItems: "flex-start" },
  box: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sheet,
    overflow: "hidden",
  },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  pickRow: {
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.unit,
  },
  pickLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  typed: { fontSize: 17, minHeight: 28, paddingVertical: 0 },
  fieldError: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    marginTop: spacing.unit,
  },
  partRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  partRowStacked: { flexDirection: "column", alignItems: "flex-start" },
  partName: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  stepper: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.action,
    paddingHorizontal: spacing.unit,
  },
  step: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  addRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  suggestion: {
    minHeight: 48,
    justifyContent: "center",
    paddingLeft: 20 + spacing.md,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 8, height: 8, borderRadius: radius.pill },
  noteInput: {
    minHeight: 76,
    borderWidth: 1,
    borderRadius: radius.sheet,
    padding: spacing.md,
    textAlignVertical: "top",
    fontSize: 17,
  },
  timeStacked: { flexDirection: "column", alignItems: "flex-start" },
  timeValueStacked: { paddingLeft: 20 + spacing.md },
  skeletonRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  bar: { height: 12, borderRadius: radius.pill },
  barTall: { height: 16 },
  otherBox: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.unit,
  },
  block: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sheet,
    padding: spacing.lg,
    gap: spacing.md,
  },
  savedLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  summaryRows: { paddingTop: spacing.sm, gap: spacing.md },
  summaryRow: { flexDirection: "row", gap: spacing.md },
  summaryRowStacked: { flexDirection: "column", gap: spacing.unit },
  summaryLabel: { width: 96 },
});
