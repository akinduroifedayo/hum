import { t } from "@hum/i18n/mobile";
import {
  siteClock,
  spokenParts,
  spokenText,
  type TimeCategory,
} from "@hum/session";
import { phoneSizes, radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { SheetCard, SheetScrim, useSheetMotion } from "../shell/sheet-motion";
import { LoadFailedNote } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { NoConnectionBanner, SheetHeader } from "../sites/ui";
import { Panel } from "../work-orders/blocks";
import { TimeCategoryField } from "../work-orders/HoldSection";
import { formatPhoneDuration } from "../work-orders/hold-model.ts";
import {
  Indent,
  Lane,
  StepBones,
  StepInput,
  StepNote,
} from "../work-orders/step-blocks";
import type { TimeApi, TimeRead, TimeRefusal } from "./time-api.ts";
import {
  categoryCaption,
  correctedFrom,
  currentEntry,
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

/** Rounded to the minute, as the entry's cost is. */
const duration = (ms: number) =>
  formatPhoneDuration(Math.round(ms / 60_000) * 60_000);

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

  if (!api) return null;
  const state = read?.api === api && read.key === key ? read.state : null;
  const entries = state?.status === "ready" ? state.entries : null;
  const live = draft ? currentEntry(entries, draft.entry) : null;
  // An empty list would still take a gap on the page.
  if (online && !draft && entries?.length === 0) return null;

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
      ) : state === null ? (
        <StepBones label={t("mobile.cost.time.loading")} rows={2} />
      ) : state.status === "failed" ? (
        <LoadFailedNote
          title={t("mobile.cost.time.loadFailedTitle")}
          action={{
            label: t("mobile.cost.CostReadout.retry"),
            onPress: reload,
          }}
        />
      ) : rows?.length ? (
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
          onSave={async (body, onUnanswered) => {
            const result = await api.correct(draft.entry.timeId, body);
            if (result.kind === "saved") {
              setDraft(null);
              reload();
              onCorrected();
              return null;
            }
            if (result.kind === "offline") {
              onUnanswered();
              return t("mobile.cost.time.offlineSave");
            }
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
  const { colors } = useShell();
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
                    tabular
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
    <View style={styles.row}>
      <View
        accessible
        accessibilityLabel={spokenText(
          [entry.personName, time, category].join(". "),
        )}
        style={[styles.rowLine, styles.line]}
      >
        <Lane icon={ICONS.get(entry.categoryKey) ?? "clock"} />
        <HumText
          type="row-title"
          color={colors.textPrimary}
          style={styles.flex}
        >
          {entry.personName}
        </HumText>
        <HumText type={"row-title"} tabular color={colors.textPrimary}>
          {time}
        </HumText>
      </View>
      <Indent>{rest}</Indent>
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
    onUnanswered: () => void,
  ) => Promise<string | null>;
  onClose: () => void;
}) {
  const { colors, fontScale, platform } = useShell();
  const motion = useSheetMotion();
  const [problem, setProblem] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const { changed, sent, setSent } = useSentDraft(draft);
  const entry = t("mobile.cost.time.entry", {
    name: draft.entry.personName,
    duration: duration(draft.entry.ms),
    category: categoryCaption(draft.entry.categoryName, draft.entry.multiplier),
  });
  const leaveForm = useLeaveForm(!busy && changed, sent && entry);
  const close = () => leaveForm(() => motion.leave(onClose));
  useBack(close);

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
      setProblem(await onSave(body, () => setSent(draft)));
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
    <Modal visible transparent {...motion.modal} onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={platform === "ios" ? "padding" : undefined}
        style={styles.backdrop}
      >
        <SheetScrim motion={motion} />
        <SheetCard
          motion={motion}
          style={[
            styles.card,
            {
              backgroundColor: colors.canvas,
              height: fontScale >= largeTextScale ? "88%" : "72%",
            },
          ]}
        >
          <SheetHeader
            title={t("mobile.cost.time.title")}
            cancel={t("mobile.cost.correct.cancel")}
            onClose={close}
          />
          <PinnedBarScope
            style={styles.flex}
            bar={
              <PinnedActionBar>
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
                  {entry}
                </HumText>
                <TimeCategoryField
                  categories={choices}
                  selected={draft.category}
                  current={draft.entry.categoryKey}
                  onChoose={(category) => onDraft({ ...draft, category })}
                />
                <StepInput {...reasonField} />
                {!online ? (
                  <StepNote icon="no-connection">
                    {t("mobile.cost.time.offlineSave")}
                  </StepNote>
                ) : null}
                {note ? (
                  <StepNote icon="alert" color={colors.redlineText}>
                    {note}
                  </StepNote>
                ) : null}
              </ScrollView>
            )}
          </PinnedBarScope>
        </SheetCard>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  prior: { textDecorationLine: "line-through" },
  list: { gap: spacing.sm },
  row: {
    gap: 2,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  line: { alignItems: "flex-start", gap: spacing.md },
  rowLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  card: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  content: { gap: spacing.md, paddingBottom: spacing.lg },
});
