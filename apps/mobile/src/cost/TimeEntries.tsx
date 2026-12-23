import { t } from "@hum/i18n/mobile";
import {
  siteClock,
  spokenParts,
  spokenText,
  type TimeCategory,
} from "@hum/session";
import { nextPhoneSizes, radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { NoConnectionBanner, SheetHeader } from "../sites/ui";
import { TimeCategoryField } from "../work-orders/HoldSection";
import { Panel } from "../work-orders/next/kit";
import {
  Indent,
  Lane,
  StepBones,
  StepInput,
  StepNote,
} from "../work-orders/next/steps-kit";
import { Input } from "../work-orders/WorkOrdersScreen";
import type { TimeApi, TimeRead, TimeRefusal } from "./time-api.ts";
import {
  categoryCaption,
  correctedFrom,
  currentEntry,
  durationParts,
  mayCorrectTime,
  type TimeEntry,
  timeCorrectionBody,
} from "./time-entries.ts";

// Stopped entries under Time worked, with each one's category and History
// (#416 rule 8). Read live per work order and held in memory only; while
// offline the phone's own time summary above stays as it is and this list
// says it needs a connection.

const ICONS = new Map<string, IconName>([
  ["normal", "clock"],
  ["overtime", "timer"],
  ["travel", "pin"],
]);

const REFUSAL_COPY: Partial<Record<TimeRefusal, () => string>> = {
  time_category_changed: () => t("mobile.cost.time.changed"),
  time_category_unchanged: () => t("mobile.cost.time.unchanged"),
  work_order_time_category_invalid: () => t("mobile.cost.time.categoryInvalid"),
  time_category_not_correctable: () => t("mobile.cost.time.notCorrectable"),
  time_category_role_refused: () => t("mobile.cost.time.notCorrectable"),
  role_refused: () => t("mobile.cost.time.notCorrectable"),
  not_found: () => t("mobile.cost.time.notCorrectable"),
};

/** These mean the entry on screen may no longer be the one to correct. */
const STALE: readonly TimeRefusal[] = [
  "time_category_changed",
  "time_category_not_correctable",
  "time_category_role_refused",
  "work_order_time_category_invalid",
  "role_refused",
  "not_found",
];

const duration = (ms: number) =>
  t("mobile.cost.time.duration", durationParts(ms));

interface Draft {
  entry: TimeEntry;
  category: string;
  reason: string;
}

export function TimeEntries({
  api,
  workOrderId,
  refreshKey,
  mayCorrect,
  online,
  locked,
  categories,
  timeZone,
  onCorrected,
}: {
  api: TimeApi | null;
  workOrderId: string;
  /** Changes when the phone's own time for this order changes. */
  refreshKey: string;
  mayCorrect: boolean;
  online: boolean;
  locked: boolean;
  categories: readonly TimeCategory[];
  timeZone: string;
  onCorrected: () => void;
}) {
  const [read, setRead] = useState<{
    api: TimeApi;
    key: string;
    state: TimeRead;
  } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fixes, setFixes] = useState(0);
  const key = `${workOrderId}|${refreshKey}|${fixes}`;
  const reload = () => setFixes((n) => n + 1);
  useEffect(() => {
    setRead(null);
    if (!api || !online) return;
    let live = true;
    void api.read(workOrderId).then((state) => {
      if (live) setRead({ api, key, state });
    });
    return () => {
      live = false;
    };
  }, [api, online, workOrderId, key]);
  // A different work order never inherits a draft.
  useEffect(() => setDraft(null), [api, workOrderId]);

  const { look } = useShell();
  const next = look === "next";
  if (!api) return null;
  const state = read?.api === api && read.key === key ? read.state : null;
  const entries = state?.status === "ready" ? state.entries : null;
  const live = draft ? currentEntry(entries, draft.entry) : null;
  // An empty list would still take a gap on the page.
  if (next && online && !draft && entries?.length === 0) return null;

  const rows = entries?.map((entry) => (
    <EntryRow
      key={entry.timeId}
      entry={entry}
      timeZone={timeZone}
      onCorrect={
        mayCorrectTime({
          may: mayCorrect,
          online,
          locked,
          categories,
          entry,
        })
          ? () =>
              setDraft({
                entry,
                category: "",
                reason: "",
              })
          : null
      }
    />
  ));
  return (
    <View style={styles.list}>
      {!online ? (
        <NoConnectionBanner inset body={t("mobile.cost.time.offline")} />
      ) : state === null && next ? (
        <StepBones label={t("mobile.cost.time.loading")} rows={2} />
      ) : state === null ? (
        <SkeletonBars shape="lines" label={t("mobile.cost.time.loading")} />
      ) : state.status === "failed" ? (
        <LoadFailedNote
          title={t("mobile.cost.time.loadFailedTitle")}
          action={{
            label: t("mobile.cost.CostReadout.retry"),
            onPress: reload,
          }}
        />
      ) : next && rows?.length ? (
        <Panel>{rows}</Panel>
      ) : (
        rows
      )}
      {draft ? (
        <CorrectTimeSheet
          draft={draft}
          live={live}
          reading={state === null}
          choices={categories.filter(
            (category) => category.retired_at === null,
          )}
          online={online && !locked && mayCorrect}
          onDraft={setDraft}
          onSave={async (body) => {
            const result = await api.correct(draft.entry.timeId, body);
            if (result.kind === "saved") {
              setDraft(null);
              reload();
              onCorrected();
              return null;
            }
            if (result.kind === "offline")
              return t("mobile.cost.time.offlineSave");
            // Re-read so the person sees why; the draft stays as typed.
            if (STALE.includes(result.problem)) reload();
            return (
              REFUSAL_COPY[result.problem] ??
              (() => t("mobile.cost.time.saveFailed"))
            )();
          }}
          onClose={() => setDraft(null)}
        />
      ) : null}
    </View>
  );
}

function EntryRow({
  entry,
  timeZone,
  onCorrect,
}: {
  entry: TimeEntry;
  timeZone: string;
  onCorrect: (() => void) | null;
}) {
  const { colors, look } = useShell();
  const next = look === "next";
  const category = categoryCaption(entry.categoryName, entry.multiplier);
  const time = duration(entry.ms);
  const rest = (
    <>
      <HumText type="meta" color={colors.textSecondary}>
        {category}
      </HumText>
      {[...entry.corrections].reverse().map((change) => {
        const note = t("mobile.cost.time.history", {
          name: change.byName,
          time: siteClock(change.at, timeZone),
          reason: change.reason,
        });
        const was = correctedFrom(change);
        return (
          <View
            key={change.id}
            accessible
            accessibilityLabel={spokenParts([
              note,
              was.category ?? "",
              was.amount ?? "",
            ])}
          >
            <HumText type="meta" color={colors.textSecondary}>
              {note}
            </HumText>
            {was.category || was.amount ? (
              <View style={styles.rowLine}>
                <Icon name="history" size={16} color={colors.textSecondary} />
                <HumText
                  type="meta"
                  color={colors.textSecondary}
                  style={[styles.flex, styles.prior]}
                >
                  {was.category}
                </HumText>
                {was.amount ? (
                  <HumText
                    type="meta"
                    mono={!next}
                    tabular={next}
                    color={colors.textSecondary}
                    style={styles.prior}
                  >
                    {was.amount}
                  </HumText>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
      {onCorrect ? (
        <TextButton
          align="start"
          label={t("mobile.cost.time.correct")}
          onPress={onCorrect}
        />
      ) : null}
    </>
  );
  return (
    <View
      style={
        next ? styles.nextRow : [styles.row, { borderColor: colors.hairline }]
      }
    >
      <View
        accessible
        accessibilityLabel={spokenText(
          [entry.personName, time, category].join(". "),
        )}
        style={[styles.rowLine, next && styles.nextLine]}
      >
        {next ? (
          <Lane icon={ICONS.get(entry.categoryKey) ?? "clock"} />
        ) : (
          <Icon
            name={ICONS.get(entry.categoryKey) ?? "clock"}
            size={16}
            color={colors.textSecondary}
          />
        )}
        <HumText
          type="row-title"
          color={colors.textPrimary}
          style={styles.flex}
        >
          {entry.personName}
        </HumText>
        <HumText
          type={next ? "row-title" : "body"}
          mono={!next}
          tabular={next}
          color={colors.textPrimary}
        >
          {time}
        </HumText>
      </View>
      {next ? <Indent>{rest}</Indent> : rest}
    </View>
  );
}

function CorrectTimeSheet({
  draft,
  live,
  reading,
  choices,
  online,
  onDraft,
  onSave,
  onClose,
}: {
  draft: Draft;
  /** The entry as last read; null once replaced, gone or re-reading. */
  live: TimeEntry | null;
  reading: boolean;
  choices: readonly TimeCategory[];
  online: boolean;
  onDraft: (draft: Draft) => void;
  /** Answers the problem to show, or null once saved. */
  onSave: (
    body: NonNullable<ReturnType<typeof timeCorrectionBody>>,
  ) => Promise<string | null>;
  onClose: () => void;
}) {
  const { colors, fontScale, platform, reduceMotion, look } = useShell();
  const next = look === "next";
  const [problem, setProblem] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  useBack(onClose);

  // Never retarget: once the row on screen is replaced, saving stops until
  // the person closes and starts again from the newer entry.
  const stale = !reading && live === null;
  const note = stale ? t("mobile.cost.time.changed") : problem;
  const allowed =
    draft.category !== draft.entry.categoryKey &&
    choices.some((category) => category.key === draft.category);
  const body = allowed
    ? timeCorrectionBody(draft.entry, draft.category, draft.reason)
    : null;

  const save = async () => {
    if (inFlight.current || reading || stale || !online || !allowed) return;
    if (!body) {
      setReasonError(t("mobile.cost.time.reasonRequired"));
      return;
    }
    setReasonError(null);
    inFlight.current = true;
    setBusy(true);
    try {
      setProblem(await onSave(body));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const reasonField = {
    label: t("mobile.cost.time.reason"),
    value: draft.reason,
    multiline: true,
    error: reasonError,
    onChange: (reason: string) => onDraft({ ...draft, reason }),
  };

  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={platform === "ios" ? "padding" : undefined}
        style={styles.backdrop}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              height: fontScale >= largeTextScale ? "88%" : "72%",
            },
          ]}
        >
          <SheetHeader
            title={t("mobile.cost.time.title")}
            cancel={t("mobile.cost.correct.cancel")}
            onClose={onClose}
          />
          <PinnedBarScope
            style={styles.flex}
            bar={
              <PinnedActionBar background={colors.surface}>
                <PrimaryButton
                  label={t("mobile.cost.time.save")}
                  disabled={busy || reading || stale || !online || !body}
                  onPress={() => void save()}
                />
              </PinnedActionBar>
            }
          >
            {(clearance) => (
              <ScrollView
                contentContainerStyle={[
                  styles.content,
                  clearance === null ? null : { paddingBottom: clearance },
                ]}
                keyboardShouldPersistTaps="handled"
              >
                <HumText type="body" color={colors.textPrimary}>
                  {t("mobile.cost.time.entry", {
                    name: draft.entry.personName,
                    duration: duration(draft.entry.ms),
                    category: categoryCaption(
                      draft.entry.categoryName,
                      draft.entry.multiplier,
                    ),
                  })}
                </HumText>
                <TimeCategoryField
                  categories={choices}
                  selected={draft.category}
                  current={draft.entry.categoryKey}
                  onChoose={(category) => onDraft({ ...draft, category })}
                />
                {next ? (
                  <StepInput {...reasonField} />
                ) : (
                  <Input {...reasonField} />
                )}
                {!online && next ? (
                  <StepNote icon="no-connection">
                    {t("mobile.cost.time.offlineSave")}
                  </StepNote>
                ) : null}
                {note && next ? (
                  <StepNote icon="alert" color={colors.redlineText}>
                    {note}
                  </StepNote>
                ) : null}
                {!online && !next ? (
                  <HumText
                    type="meta"
                    color={colors.textSecondary}
                    accessibilityLiveRegion="polite"
                  >
                    {t("mobile.cost.time.offlineSave")}
                  </HumText>
                ) : null}
                {note && !next ? (
                  <HumText
                    type="meta"
                    color={colors.textPrimary}
                    accessibilityLiveRegion="polite"
                  >
                    {note}
                  </HumText>
                ) : null}
              </ScrollView>
            )}
          </PinnedBarScope>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  prior: { textDecorationLine: "line-through" },
  list: { gap: spacing.sm },
  row: {
    gap: spacing.unit,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  nextRow: {
    gap: 2,
    paddingHorizontal: nextPhoneSizes.panel.padding,
    paddingVertical: nextPhoneSizes.row.paddingVertical,
  },
  nextLine: { alignItems: "flex-start", gap: spacing.md },
  rowLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  card: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  content: { gap: spacing.md, paddingBottom: spacing.lg },
});
