import {
  checkPmDraft,
  dayWithYear,
  newPmDraft,
  PM_DEFAULT_SHARE,
  type PmDraft,
  type PmField,
  type PmMeterField,
  type PmRow,
  type PmStatusReceipt,
  pmChecklistLine,
  pmDraftOf,
  pmHasTime,
  pmInstructionsLine,
  pmPartsLine,
  pmPercent,
  pmPreview,
  pmTolerance,
  urgencies,
  urgencyLabels,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { InfoRow, OptionSheet, Section } from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import {
  BusyForm,
  ChoiceField,
  Field,
  FieldGroup,
  Footnote,
  Note,
  PrimaryButton,
  SegmentedField,
  useBackground,
} from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { useShell } from "../shell/ui";
import { useLeaveAsking } from "../sites/leave-form.ts";
import { ScreenBar } from "../sites/ui";
import type { PmDetail } from "./api.ts";
import { contentsProblem } from "./contents.ts";
import { pmCopy, pmFieldProblemText } from "./copy.ts";
import { useDraftWithHum } from "./drafts/DraftWithHum";
import {
  type AwaitedMeter,
  awaitedMeter,
  meterBlock,
  meterPreview,
  meterSave,
  modeHelp,
  pickMeter,
  pickTrigger,
  toleranceHelp,
  withRefusal,
} from "./meter-form.ts";
import { intervalText } from "./meter-text.ts";
import {
  draftChanged,
  lastRecordedDue,
  nextText,
  type PmEntry,
  type PmSaveFailure,
  pmSaveFailure,
  previewRows,
  saveBaseOf,
  saveFailureText,
  saveState,
  toleranceSource,
  toleranceText,
} from "./model.ts";
import { ChecklistSetup, InstructionsSetup } from "./PmContents";
import { PmMeterPreview } from "./PmMeterPreview";
import { Layer } from "./PmPages";
import { PartsSetup } from "./PmPlannedParts";
import type { PhonePms } from "./PmsScreen";
import { PmTriggerSetup } from "./PmTriggerSetup";
import { useProblemFocus } from "./problem-focus.ts";

type Setup = "checklist" | "instructions" | "parts" | null;

type Picking = "asset" | "sub_type" | "crew" | "urgency" | null;

/**
 * `New PM` and `Edit PM` (DESIGN.md, PM setup). A save needs a connection;
 * offline, the open form keeps its draft with Save off.
 */
export function PmForm({
  data,
  entry,
  assetId,
  onSaved,
  onInstructionsChanged,
  onGone,
  onClose,
}: {
  data: PhonePms;
  /** The PM being edited; null for `New PM`. */
  entry: PmEntry | null;
  assetId?: string;
  onSaved: (detail: PmDetail, created: boolean) => void;
  /** An upload or approval changed this PM: reads it again, then settles. */
  onInstructionsChanged: (
    pmId: string,
    status?: PmStatusReceipt,
  ) => Promise<void>;
  /** The PM, its asset or the permission went away: close with this. */
  onGone: (message: string) => void;
  /**
   * Closed. An instruction change saved on its own may have made a newer
   * version: then this is the PM as it is now, for the after-save check.
   */
  onClose: (changed: PmDetail | null) => void;
}) {
  const { platform } = useShell();
  const ios = platform === "ios";
  const bottomInset = useBottomInset();
  const problem = useProblemFocus();
  const background = useBackground();
  const [start] = useState<PmDraft>(() =>
    entry ? pmDraftOf(entry.node.pm) : newPmDraft(data.today, assetId),
  );
  const [draft, setDraft] = useState(start);
  const [touched, setTouched] = useState<ReadonlySet<PmField | PmMeterField>>(
    new Set(),
  );
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<PmSaveFailure | null>(null);
  const [savedFirst, setSavedFirst] = useState<PmRow | null>(null);
  const [picking, setPicking] = useState<Picking>(null);
  const [setup, setSetup] = useState<Setup>(null);
  const [awaited, setAwaited] = useState<AwaitedMeter | null>(null);
  const [instructionsChanged, setInstructionsChanged] = useState(false);
  /** Reads of the PM an instruction change still waits for: Save would conflict. */
  const [rereading, setRereading] = useState(0);
  const waitingForPm = rereading > 0 || entry?.awaitingStatus === true;
  const [opened] = useState(entry?.node.pm);
  const hum = useDraftWithHum({
    data,
    form: draft,
    enabled: !entry,
    onSaved: (detail) => onSaved(detail, true),
    onGone,
  });

  // With this phone's due facts: the preview shows the PM's current next due.
  const base = savedFirst ?? entry?.view.pm;
  const saveBase = saveBaseOf(savedFirst ?? opened, entry?.node.pm);
  const siteShare = data.facts.siteShare ?? PM_DEFAULT_SHARE;
  const trigger = draft.trigger ?? "time";
  const meters = data.meters.of(draft.asset_id);
  // `Add meter` saved: its meter reaches the phone with the next pull.
  useEffect(() => {
    if (!awaited || !meters) return;
    const next = awaitedMeter(draft, awaited, meters);
    if (next === "waiting") return;
    setAwaited(null);
    setDraft(next);
  }, [awaited, draft, meters]);
  const at = {
    today: data.today,
    now: new Date().toISOString(),
    timeZone: data.timeZone,
    siteShare,
    meters,
  };
  const check = checkPmDraft(draft, {
    today: data.today,
    siteShare,
    ...(meters && { meters }),
  });
  const asset = data.facts.assets.find((a) => a.id === draft.asset_id);
  const previewAt = {
    ...(asset && { assetState: asset.state }),
    ...(base && { current: base }),
    open: entry?.open ?? null,
    lastDue: lastRecordedDue(entry?.history ?? []),
  };
  const preview =
    trigger === "time"
      ? pmPreview(draft, { today: data.today, siteShare, ...previewAt })
      : meterPreview(draft, { ...at, ...previewAt });
  const block = withRefusal(
    meterBlock(draft, at, { touched: [...touched], attempted }),
    failure?.kind === "field" ? failure.field : null,
    pmCopy.fieldRefused,
  );
  const gate = meterSave(draft, {
    ...at,
    editTolerance: data.may.editTolerance,
    ...(saveBase && { current: saveBase }),
  });
  const save = saveState(check, data.online, busy);

  const set = <K extends keyof PmDraft>(key: K, value: PmDraft[K]) => {
    setDraft((was) => ({ ...was, [key]: value }));
    if (failure?.kind === "field" || failure?.kind === "contents")
      setFailure(null);
  };
  const touch = (field: PmField | PmMeterField) => () =>
    setTouched((was) => new Set([...was, field]));
  const errorFor = (field: PmField): string | undefined => {
    const problem = check.problems[field];
    if (problem && (attempted || touched.has(field)))
      return pmFieldProblemText(field, problem);
    if (failure?.kind === "field" && failure.field === field)
      return pmCopy.fieldRefused;
    return undefined;
  };

  const pmId = base?.id ?? null;
  const finish = useCallback(async () => {
    if (!instructionsChanged || !pmId) return onClose(null);
    setBusy(true);
    const detail = await data.api.detail(pmId);
    setBusy(false);
    onClose(detail.kind === "ok" ? detail.value : null);
  }, [instructionsChanged, pmId, data.api, onClose]);
  const leaveForm = useLeaveAsking(
    !busy && draftChanged(draft, start)
      ? entry
        ? pmCopy.discardBody
        : pmCopy.discardNew
      : null,
  );
  const close = () => {
    if (!busy) leaveForm(() => void finish());
  };
  useBack(close);

  const submit = async () => {
    setAttempted(true);
    if (gate.kind === "fix") {
      AccessibilityInfo.announceForAccessibility(gate.title);
      problem.focus(gate.fields[0]);
    }
    if (gate.kind !== "save" || !save.enabled || waitingForPm) return;
    Keyboard.dismiss();
    setBusy(true);
    setFailure(null);
    const body = gate.body;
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
    if (failed.kind === "contents" && failed.refusal.field === "parts")
      setSetup("parts");
    if (failed.kind === "changed" && base) {
      const detail = await data.api.detail(base.id);
      if (detail.kind === "ok") setSavedFirst(detail.value.pm);
    }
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
  const modeField = (
    <SegmentedField
      label={pmCopy.mode}
      value={draft.mode}
      onChange={(mode) => set("mode", mode)}
      help={
        modeHelp(trigger, draft.mode) ??
        (draft.mode === "fixed" ? pmCopy.fixedLine : pmCopy.floatingLine)
      }
      choices={[
        { value: "fixed", label: pmCopy.fixed },
        { value: "floating", label: pmCopy.floating },
      ]}
    />
  );
  const carried = contentsProblem(check.contents, failure, attempted);
  const cachedDetail = pmId ? data.reads.get<PmDetail>(`detail:${pmId}`) : null;
  const toForm = {
    label: entry ? pmCopy.editPm : pmCopy.newPm,
    onPress: () => setSetup(null),
  };

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={close}
      style={[StyleSheet.absoluteFill, { backgroundColor: background }]}
    >
      <Layer covered={setup !== null || hum.covers}>
        <ScreenBar
          kind="sheet"
          title={entry ? pmCopy.editPm : pmCopy.newPm}
          dismiss={{
            cancel: pmCopy.cancel,
            close: pmCopy.close,
            onPress: close,
          }}
        />
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <PinnedBarScope
            bar={
              <PinnedActionBar>
                <PrimaryButton
                  label={pmCopy.savePm}
                  disabled={!data.online || waitingForPm}
                  loading={busy}
                  onPress={submit}
                />
              </PinnedActionBar>
            }
          >
            {(clearance) => (
              <BusyForm value={busy}>
                <ScrollView
                  ref={problem.scroll}
                  keyboardDismissMode={ios ? "interactive" : "on-drag"}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={[
                    styles.body,
                    {
                      paddingHorizontal: spacing.lg,
                      paddingBottom:
                        (clearance ?? bottomInset) + spacing["2xl"],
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
                  ) : failure && failure.kind !== "contents" ? (
                    <Note
                      tone="redline"
                      icon="alert"
                      body={saveFailureText(failure)}
                    />
                  ) : null}
                  {carried ? (
                    <Note
                      tone="redline"
                      icon="alert"
                      body={
                        carried.field === "checklist"
                          ? pmCopy.checklistProblem
                          : pmCopy.partsProblem
                      }
                    />
                  ) : null}
                  {attempted && gate.kind === "fix" ? (
                    <Note
                      tone="redline"
                      icon="alert"
                      title={gate.title}
                      body={gate.body}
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
                        ref={problem.choice("asset_id")}
                        label={pmCopy.asset}
                        value={asset?.name ?? pmCopy.chooseAsset}
                        error={errorFor("asset_id")}
                        onPress={() => setPicking("asset")}
                      />
                    )}
                    <Field
                      ref={problem.input("title")}
                      label={pmCopy.titleLabel}
                      value={draft.title}
                      onChangeText={(text) => set("title", text)}
                      onEndEditing={touch("title")}
                      error={errorFor("title")}
                      autoCapitalize="sentences"
                    />
                  </FieldGroup>
                  {hum.entry}
                  <PmTriggerSetup
                    draft={draft}
                    block={block}
                    problem={problem}
                    failed={data.meters.failed}
                    addMeter={
                      data.online && asset
                        ? data.meters.add({
                            id: asset.id,
                            name: asset.name,
                            code: asset.code,
                          })
                        : null
                    }
                    onPickAsset={() => setPicking("asset")}
                    onPickTrigger={(next) =>
                      setDraft((was) => pickTrigger(was, next))
                    }
                    onPickMeter={(id) =>
                      setDraft((was) => pickMeter(was, meters ?? [], id))
                    }
                    onChange={(field, text) => set(field, text)}
                    onTouch={(field) => touch(field)()}
                    onRetry={data.meters.retry}
                    onMeterAdded={() =>
                      setAwaited({
                        asset_id: draft.asset_id,
                        meter_id: draft.meter_id,
                        before: meters ?? [],
                      })
                    }
                  >
                    <FieldGroup>
                      <Field
                        ref={problem.input("interval_days")}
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
                      <DateField
                        ref={problem.choice("start_on")}
                        label={pmCopy.startDate}
                        value={draft.start_on}
                        empty={pmCopy.startDate}
                        today={data.today}
                        error={errorFor("start_on")}
                        help={pmCopy.startHelp}
                        onChange={(day) => set("start_on", day)}
                      />
                    </FieldGroup>
                    {modeField}
                    <FieldGroup>
                      <Field
                        ref={problem.input("lead_days")}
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
                  </PmTriggerSetup>
                  {trigger === "meter" ? modeField : null}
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
                      ref={problem.input("estimated_hours")}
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
                            ref={problem.input("tolerance_share")}
                            label={pmCopy.tolerancePercent}
                            value={draft.tolerance_percent}
                            onChangeText={(text) =>
                              set("tolerance_percent", text)
                            }
                            onEndEditing={touch("tolerance_share")}
                            error={errorFor("tolerance_share")}
                            help={
                              toleranceHelp(trigger, true) ??
                              pmCopy.toleranceHelp
                            }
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
                        help={
                          toleranceHelp(trigger, false) ??
                          toleranceSource(tolerance)
                        }
                        editable={false}
                      />
                    </FieldGroup>
                  )}
                  <Section title={pmCopy.contents}>
                    <InfoRow
                      label={pmCopy.checklist}
                      detail={pmChecklistLine(draft.checklist)}
                      onPress={() => setSetup("checklist")}
                    />
                    <InfoRow
                      label={pmCopy.instructions}
                      detail={
                        !pmId
                          ? pmCopy.saveFirstTitle
                          : cachedDetail
                            ? pmInstructionsLine(
                                cachedDetail.value.instructions,
                              )
                            : undefined
                      }
                      onPress={() => setSetup("instructions")}
                    />
                    <InfoRow
                      label={pmCopy.parts}
                      detail={pmPartsLine(draft.parts)}
                      onPress={() => setSetup("parts")}
                    />
                  </Section>
                  {trigger === "time" ? (
                    <>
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
                        <Note
                          tone="redline"
                          icon="alert"
                          body={pmCopy.previewFailed}
                        />
                      ) : null}
                    </>
                  ) : preview.kind !== "ready" ? (
                    <PmMeterPreview
                      preview={preview}
                      unit={block.kind === "ready" ? block.unit : null}
                    />
                  ) : null}
                </ScrollView>
              </BusyForm>
            )}
          </PinnedBarScope>
        </KeyboardAvoidingView>
      </Layer>
      {setup === "checklist" ? (
        <ChecklistSetup
          data={data}
          steps={draft.checklist}
          refusal={carried}
          back={toForm}
          onChange={(steps) => set("checklist", steps)}
        />
      ) : setup === "parts" ? (
        <PartsSetup
          key={data.siteId}
          data={data}
          parts={draft.parts}
          refusal={carried}
          back={toForm}
          onChange={(parts) => set("parts", parts)}
        />
      ) : setup === "instructions" ? (
        <InstructionsSetup
          data={data}
          pmId={pmId}
          back={toForm}
          onChanged={(status) => {
            if (!pmId) return;
            setInstructionsChanged(true);
            setRereading((n) => n + 1);
            void onInstructionsChanged(pmId, status).finally(() =>
              setRereading((n) => n - 1),
            );
          }}
        />
      ) : null}
      {hum.pages}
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

function CurrentPm({ pm }: { pm: PmRow }) {
  return (
    <Section title={pmCopy.current}>
      <InfoRow label={pmCopy.titleLabel} value={pm.title} plain />
      <InfoRow label={pmCopy.interval} value={intervalText(pm)} plain />
      <InfoRow
        label={pmCopy.mode}
        value={pm.mode === "fixed" ? pmCopy.fixed : pmCopy.floating}
        plain
      />
      {pmHasTime(pm) ? (
        <InfoRow
          label={pmCopy.startDate}
          value={dayWithYear(pm.start_on)}
          plain
        />
      ) : null}
      {pmHasTime(pm) ? (
        <InfoRow
          label={pmCopy.leadDays}
          value={pmCopy.days(pm.lead_days)}
          plain
        />
      ) : null}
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
