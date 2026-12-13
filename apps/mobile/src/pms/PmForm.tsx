import {
  checkPmDraft,
  dayWithYear,
  newPmDraft,
  PM_DEFAULT_SHARE,
  type Pm,
  type PmDraft,
  type PmField,
  pmDraftOf,
  pmPercent,
  pmPreview,
  pmSaveBody,
  pmTolerance,
  urgencies,
  urgencyLabels,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { useCallback, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { InfoRow, OptionSheet, Section } from "../asset-types/ui";
import {
  BusyForm,
  ChoiceField,
  Field,
  FieldGroup,
  Footnote,
  Note,
  SegmentedField,
  useBackground,
} from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { useShell } from "../shell/ui";
import { showDiscardSheet } from "../sites/ask-discard";
import { BarButton, ScreenBar } from "../sites/ui";
import type { PmDetail } from "./api.ts";
import { pmCopy, pmFieldProblemText } from "./copy.ts";
import {
  draftChanged,
  lastRecordedDue,
  nextText,
  type PmEntry,
  type PmSaveFailure,
  pmSaveFailure,
  previewRows,
  saveFailureText,
  saveState,
  toleranceSource,
  toleranceText,
} from "./model.ts";
import type { PhonePms } from "./PmsScreen";

type Picking = "asset" | "sub_type" | "crew" | "urgency" | null;

function calendarDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

/**
 * `New PM` and `Edit PM` (DESIGN.md, PM setup). A save needs a connection;
 * offline, the open form keeps its draft with Save off.
 */
export function PmForm({
  data,
  entry,
  onSaved,
  onGone,
  onClose,
}: {
  data: PhonePms;
  /** The PM being edited; null for `New PM`. */
  entry: PmEntry | null;
  onSaved: (detail: PmDetail, created: boolean) => void;
  /** The PM, its asset or the permission went away: close with this. */
  onGone: (message: string) => void;
  onClose: () => void;
}) {
  const { platform } = useShell();
  const ios = platform === "ios";
  const bottomInset = useBottomInset();
  const background = useBackground();
  const [start] = useState<PmDraft>(() =>
    entry ? pmDraftOf(entry.node.pm) : newPmDraft(data.today),
  );
  const [draft, setDraft] = useState(start);
  const [touched, setTouched] = useState<ReadonlySet<PmField>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<PmSaveFailure | null>(null);
  const [savedFirst, setSavedFirst] = useState<Pm | null>(null);
  const [picking, setPicking] = useState<Picking>(null);
  const [choosingDay, setChoosingDay] = useState(false);

  const base = savedFirst ?? entry?.node.pm;
  const siteShare = data.facts.siteShare ?? PM_DEFAULT_SHARE;
  const check = checkPmDraft(draft, { today: data.today, siteShare });
  const asset = data.facts.assets.find((a) => a.id === draft.asset_id);
  const preview = pmPreview(draft, {
    today: data.today,
    siteShare,
    ...(asset && { assetState: asset.state }),
    ...(base && { current: base }),
    open: entry?.view.open ?? null,
    lastDue: lastRecordedDue(entry?.history ?? []),
  });
  const save = saveState(check, data.online, busy);

  const set = <K extends keyof PmDraft>(key: K, value: PmDraft[K]) => {
    setDraft((was) => ({ ...was, [key]: value }));
    if (failure?.kind === "field") setFailure(null);
  };
  const touch = (field: PmField) => () =>
    setTouched((was) => new Set([...was, field]));
  const errorFor = (field: PmField): string | undefined => {
    const problem = check.problems[field];
    if (problem && (attempted || touched.has(field)))
      return pmFieldProblemText(field, problem);
    if (failure?.kind === "field" && failure.field === field)
      return pmCopy.fieldRefused;
    return undefined;
  };

  const close = useCallback(() => {
    if (busy) return;
    if (!draftChanged(draft, start)) return onClose();
    Keyboard.dismiss();
    showDiscardSheet(entry ? pmCopy.discardBody : pmCopy.discardNew, onClose);
  }, [busy, draft, start, entry, onClose]);
  useBack(close);

  const submit = async () => {
    setAttempted(true);
    if (!save.enabled) return;
    Keyboard.dismiss();
    setBusy(true);
    setFailure(null);
    const body = pmSaveBody(draft, {
      editTolerance: data.may.editTolerance,
      ...(base && { current: base }),
    });
    const answer = base
      ? await data.api.update(base.id, body)
      : await data.api.create(body);
    setBusy(false);
    if (answer.kind === "ok") return onSaved(answer.value, !base);
    const failed = pmSaveFailure(answer);
    if (failed.kind === "signed_out" && answer.kind === "refused")
      return data.onLost(
        answer.error.error === "session_ended" ? "session_ended" : "signed_out",
      );
    if (failed.kind === "gone" || failed.kind === "retired")
      return onGone(saveFailureText(failed));
    if (failed.kind === "not_allowed") return onGone(pmCopy.notAllowed);
    setFailure(failed);
    if (failed.kind === "changed" && base) {
      const detail = await data.api.detail(base.id);
      if (detail.kind === "ok") setSavedFirst(detail.value.pm);
    }
  };

  const chooseDay = () => {
    const value = new Date(`${draft.start_on || data.today}T12:00:00`);
    if (platform === "android")
      DateTimePickerAndroid.open({
        mode: "date",
        value,
        onValueChange: (_, date) => set("start_on", calendarDay(date)),
      });
    else setChoosingDay((was) => !was);
  };

  const subType = data.subTypes.find((s) => s.id === draft.sub_type_id);
  const crew = data.crews.find((c) => c.id === draft.default_crew_id);
  const interval = Number(draft.interval_days);
  const hasInterval = Number.isInteger(interval) && interval > 0;
  const tolerance = pmTolerance(
    {
      tolerance_share: base?.tolerance_share ?? null,
      interval_days: hasInterval ? interval : 0,
    },
    siteShare,
  );
  const rows = previewRows(preview);

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={close}
      style={[StyleSheet.absoluteFill, { backgroundColor: background }]}
    >
      <ScreenBar
        kind="sheet"
        title={entry ? pmCopy.editPm : pmCopy.newPm}
        dismiss={{ cancel: pmCopy.cancel, close: pmCopy.close, onPress: close }}
        trailing={
          <BarButton
            label={pmCopy.savePm}
            strong
            align="end"
            disabled={!data.online || busy}
            onPress={submit}
          />
        }
      />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <BusyForm value={busy}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.body,
              {
                paddingHorizontal: spacing.lg,
                paddingBottom: bottomInset + spacing["2xl"],
              },
            ]}
          >
            {save.offline ? (
              <Note
                tone="neutral"
                icon="no-connection"
                title={pmCopy.connectToSave}
                body={pmCopy.editsStay}
              />
            ) : null}
            {failure?.kind === "changed" ? (
              <Note
                tone="amber"
                icon="alert"
                title={pmCopy.changedTitle}
                body={pmCopy.changedBody}
              />
            ) : failure ? (
              <Note
                tone="redline"
                icon="alert"
                body={saveFailureText(failure)}
              />
            ) : null}
            {savedFirst ? <CurrentPm pm={savedFirst} /> : null}
            <FieldGroup>
              {entry ? (
                <Field
                  label={pmCopy.asset}
                  value={asset?.name ?? entry.asset.name}
                  editable={false}
                />
              ) : (
                <ChoiceField
                  label={pmCopy.asset}
                  value={asset?.name ?? pmCopy.chooseAsset}
                  error={errorFor("asset_id")}
                  onPress={() => setPicking("asset")}
                />
              )}
              <Field
                label={pmCopy.titleLabel}
                value={draft.title}
                onChangeText={(text) => set("title", text)}
                onEndEditing={touch("title")}
                error={errorFor("title")}
                autoCapitalize="sentences"
              />
            </FieldGroup>
            <FieldGroup>
              <Field
                label={pmCopy.interval}
                spoken={pmCopy.intervalLabel}
                value={draft.interval_days}
                onChangeText={(text) => set("interval_days", text)}
                onEndEditing={touch("interval_days")}
                error={errorFor("interval_days")}
                help={pmCopy.intervalHelp}
                keyboardType="number-pad"
              />
            </FieldGroup>
            <FieldGroup>
              <ChoiceField
                label={pmCopy.startDate}
                value={
                  draft.start_on
                    ? dayWithYear(draft.start_on)
                    : pmCopy.startDate
                }
                error={errorFor("start_on")}
                help={pmCopy.startHelp}
                onPress={chooseDay}
              />
            </FieldGroup>
            {ios && choosingDay ? (
              <DateTimePicker
                mode="date"
                display="inline"
                value={new Date(`${draft.start_on || data.today}T12:00:00`)}
                onValueChange={(_, date) => set("start_on", calendarDay(date))}
              />
            ) : null}
            <SegmentedField
              label={pmCopy.mode}
              value={draft.mode}
              onChange={(mode) => set("mode", mode)}
              help={
                draft.mode === "fixed" ? pmCopy.fixedLine : pmCopy.floatingLine
              }
              choices={[
                { value: "fixed", label: pmCopy.fixed },
                { value: "floating", label: pmCopy.floating },
              ]}
            />
            <FieldGroup>
              <Field
                label={pmCopy.leadDays}
                value={draft.lead_days}
                onChangeText={(text) => set("lead_days", text)}
                onEndEditing={touch("lead_days")}
                error={errorFor("lead_days")}
                help={
                  check.leadMax === null
                    ? pmCopy.leadHelpNoMax
                    : pmCopy.leadHelp(check.leadMax)
                }
                keyboardType="number-pad"
              />
            </FieldGroup>
            <FieldGroup>
              <Field
                label={pmCopy.workType}
                value={pmCopy.preventive}
                editable={false}
              />
              <ChoiceField
                label={pmCopy.subType}
                value={subType?.name ?? pmCopy.none}
                onPress={() => setPicking("sub_type")}
              />
              <Field
                label={pmCopy.hoursShort}
                spoken={pmCopy.estimatedHours}
                value={draft.estimated_hours}
                onChangeText={(text) => set("estimated_hours", text)}
                onEndEditing={touch("estimated_hours")}
                error={errorFor("estimated_hours")}
                help={pmCopy.hoursHelp}
                keyboardType="decimal-pad"
              />
            </FieldGroup>
            <FieldGroup>
              <ChoiceField
                label={pmCopy.defaultCrew}
                value={crew?.name ?? pmCopy.none}
                onPress={() => setPicking("crew")}
              />
              <ChoiceField
                label={pmCopy.urgency}
                value={urgencyLabels[draft.urgency]}
                onPress={() => setPicking("urgency")}
              />
            </FieldGroup>
            {data.may.editTolerance ? (
              <>
                <SegmentedField
                  label={pmCopy.tolerance}
                  value={draft.tolerance}
                  onChange={(value) => set("tolerance", value)}
                  choices={[
                    {
                      value: "site",
                      label:
                        data.facts.siteShare === null
                          ? pmCopy.toleranceSiteUnknown
                          : pmCopy.toleranceSite(
                              String(pmPercent(data.facts.siteShare)),
                            ),
                    },
                    { value: "pm", label: pmCopy.toleranceOwn },
                  ]}
                />
                {draft.tolerance === "pm" ? (
                  <FieldGroup>
                    <Field
                      label={pmCopy.tolerancePercent}
                      value={draft.tolerance_percent}
                      onChangeText={(text) => set("tolerance_percent", text)}
                      onEndEditing={touch("tolerance_share")}
                      error={errorFor("tolerance_share")}
                      help={pmCopy.toleranceHelp}
                      keyboardType="decimal-pad"
                    />
                  </FieldGroup>
                ) : null}
              </>
            ) : (
              <FieldGroup>
                <Field
                  label={pmCopy.tolerance}
                  value={toleranceText(tolerance, hasInterval)}
                  help={toleranceSource(tolerance)}
                  editable={false}
                />
              </FieldGroup>
            )}
            <Section title={pmCopy.preview}>
              {rows.map((row) => (
                <InfoRow
                  key={row.label}
                  label={row.label}
                  value={row.value}
                  plain
                />
              ))}
            </Section>
            {preview.kind === "none" ? (
              <Footnote>{pmCopy.previewNone}</Footnote>
            ) : preview.kind === "failed" ? (
              <Note tone="redline" icon="alert" body={pmCopy.previewFailed} />
            ) : null}
          </ScrollView>
        </BusyForm>
      </KeyboardAvoidingView>
      {picking === "asset" ? (
        <OptionSheet
          title={pmCopy.chooseAsset}
          options={data.facts.assets
            .filter((a) => a.state !== "retired")
            .map((a) => ({
              id: a.id,
              label: a.name,
              ...((a.code || a.location) && {
                detail: [a.code, a.location].filter(Boolean).join(" · "),
              }),
            }))}
          selected={draft.asset_id}
          onPick={(id) => {
            set("asset_id", id);
            touch("asset_id")();
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : picking === "sub_type" ? (
        <OptionSheet
          title={pmCopy.chooseSubType}
          options={[
            { id: "", label: pmCopy.none },
            ...data.subTypes.map((s) => ({ id: s.id, label: s.name })),
          ]}
          selected={draft.sub_type_id}
          onPick={(id) => {
            set("sub_type_id", id);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : picking === "crew" ? (
        <OptionSheet
          title={pmCopy.chooseCrew}
          options={[
            { id: "", label: pmCopy.none },
            ...data.crews.map((c) => ({ id: c.id, label: c.name })),
          ]}
          selected={draft.default_crew_id}
          onPick={(id) => {
            set("default_crew_id", id);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : picking === "urgency" ? (
        <OptionSheet
          title={pmCopy.chooseUrgency}
          options={urgencies.map((u) => ({ id: u, label: urgencyLabels[u] }))}
          selected={draft.urgency}
          onPick={(id) => {
            const urgency = urgencies.find((u) => u === id);
            if (urgency) set("urgency", urgency);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </View>
  );
}

function CurrentPm({ pm }: { pm: Pm }) {
  return (
    <Section title={pmCopy.current}>
      <InfoRow label={pmCopy.titleLabel} value={pm.title} plain />
      <InfoRow
        label={pmCopy.interval}
        value={pmCopy.every(pm.interval_days)}
        plain
      />
      <InfoRow
        label={pmCopy.mode}
        value={pm.mode === "fixed" ? pmCopy.fixed : pmCopy.floating}
        plain
      />
      <InfoRow
        label={pmCopy.startDate}
        value={dayWithYear(pm.start_on)}
        plain
      />
      <InfoRow
        label={pmCopy.leadDays}
        value={pmCopy.days(pm.lead_days)}
        plain
      />
      <InfoRow
        label={pmCopy.nextDue}
        value={
          pm.next_due_on
            ? nextText({
                kind: "date",
                due_on: pm.next_due_on,
                group_key: pm.group_key ?? "",
              })
            : pmCopy.notScheduled
        }
        plain
      />
    </Section>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { gap: spacing.xl, paddingTop: spacing.xl },
});
