import {
  type AiFeatureRow,
  type AiSettingsView,
  afterFeatureSave,
  aiFeatureRows,
  aiFeatures,
  aiOverviewCopy,
  aiSummary,
  languageLabel,
  languageOptions,
  MAX_RECORDING_KEEP_DAYS,
  type RecordingDraft,
  recordingChanges,
  recordingDraftOf,
  recordingKeeps,
  type SiteLanguage,
  type SiteMediaSettings,
  siteToggleRequest,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type DimensionValue,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Picker } from "../auth/Picker";
import {
  BusyForm,
  ChoiceField,
  Field,
  FieldGroup,
  PrimaryButton,
} from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { barShowsTitle, largeTextScale, touchTarget } from "../shell/layout.ts";
import { Radio, SheetButton, SheetSection } from "../shell/SiteSheet";
import type { Connection } from "../shell/sync.ts";
import { HumText, useShell } from "../shell/ui";
import { sitesApi } from "../sites/api.ts";
import { RETRY_MS, type Reach } from "../sites/list.ts";
import {
  Banner,
  BarButton,
  BarIcon,
  NoConnectionBanner,
  ScreenBar,
} from "../sites/ui";
import { aiApi } from "./api.ts";
import { aiCopy } from "./copy.ts";
import {
  type AiLoad,
  aiScreenStatus,
  answerEffect,
  lostOf,
  type Recordings,
  recordingsOf,
  recordingsSaved,
  refreshedRecordingDraft,
} from "./model.ts";

const languages = languageOptions();
const languageValues = languages.map((l) => l.value);

type Line = { text: string; tone: "info" | "error" };

/**
 * Manage › AI settings (#407): the web page's overview (#164) and its
 * recording and language settings (#165), for an Admin at the open site.
 * Online only: the view lives in this screen's memory, every change is a call
 * to Hum that lands or says why not, and provider setup stays on the web.
 */
export function AiSettingsScreen({
  site,
  server,
  token,
  connection,
  onChanged,
  onLost,
  onClose,
}: {
  site: { id: string; name: string };
  server: string;
  token: string;
  connection: Connection;
  /** Hum refused: the session may have lost the role, so read it again. */
  onChanged: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const api = useMemo(() => aiApi(server, token), [server, token]);
  const sites = useMemo(() => sitesApi(server, token), [server, token]);
  const [load, setLoad] = useState<AiLoad>({ kind: "loading" });
  const [reach, setReach] = useState<Reach>("asking");
  const [pending, setPending] = useState<string | null>(null);
  const [line, setLine] = useState<Line | null>(null);
  const [recordings, setRecordings] = useState<Recordings>({
    kind: "loading",
  });
  const [draft, setDraft] = useState<RecordingDraft | null>(null);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [recordingLine, setRecordingLine] = useState<Line | null>(null);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const status = aiScreenStatus(load, reach, connection);
  const view = load.kind === "loaded" ? load.view : null;
  const connected = status.notice !== "no-connection";
  const offlineBody = view ? aiCopy.offlineBody : aiCopy.offlineLoad;

  const lost = useRef(onLost);
  lost.current = onLost;
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // A read answers only when no save landed after it was sent.
  const seq = useRef(0);
  const recordingSeq = useRef(0);
  const recordingBaseline = useRef<SiteMediaSettings | null>(null);

  const refuse = useCallback(() => {
    seq.current++;
    setLoad({ kind: "refused" });
    changed.current();
  }, []);

  const fetchView = useCallback(() => {
    const n = ++seq.current;
    api.settings(site.id).then((answer) => {
      if (!live.current || n !== seq.current) return;
      if (answer.kind === "ok") {
        setReach("answered");
        if (answer.value.site_id === site.id)
          setLoad((was) =>
            was.kind === "refused"
              ? was
              : { kind: "loaded", view: answer.value },
          );
        return;
      }
      const gone = lostOf(answer);
      if (gone) return lost.current(gone);
      const effect = answerEffect(answer);
      if (effect === "refused") return refuse();
      const offline = effect === "no_connection";
      setReach(offline ? "unreachable" : "answered");
      setLoad((was) =>
        was.kind === "loaded" || was.kind === "refused"
          ? was
          : { kind: "failed" },
      );
    });
  }, [api, site.id, refuse]);

  const readRecordings = useCallback(() => {
    const n = ++recordingSeq.current;
    sites.list().then((answer) => {
      if (!live.current || n !== recordingSeq.current) return;
      if (answer.kind !== "ok") {
        const gone = lostOf(answer);
        if (gone) return lost.current(gone);
      }
      const next = recordingsOf(answer, site.id);
      if (next.kind !== "effect") {
        const previous = recordingBaseline.current;
        recordingBaseline.current = next.saved;
        setRecordings(next);
        setDraft((was) => refreshedRecordingDraft(was, previous, next.saved));
        return;
      }
      if (next.effect === "refused") return refuse();
      if (next.effect === "no_connection") setReach("unreachable");
      setRecordings((was) =>
        was.kind === "loaded" ? was : { kind: "failed" },
      );
    });
  }, [sites, site.id, refuse]);

  const retry = useCallback(() => {
    fetchView();
    if (recordings.kind !== "loaded") readRecordings();
  }, [fetchView, readRecordings, recordings.kind]);

  useEffect(() => {
    if (connection !== "online") return;
    fetchView();
    readRecordings();
  }, [connection, fetchView, readRecordings]);
  useEffect(() => {
    if (connection !== "online" || reach !== "unreachable") return;
    const timer = setInterval(retry, RETRY_MS);
    return () => clearInterval(timer);
  }, [connection, retry, reach]);
  useBack(onClose);

  const say = (text: string, where: "top" | "recordings") => {
    (where === "top" ? setLine : setRecordingLine)({ text, tone: "info" });
    if (ios) AccessibilityInfo.announceForAccessibility(text);
  };
  /** A call Hum didn't carry out: what the screen shows for it. */
  const failed = (
    answer: Parameters<typeof answerEffect>[0],
    where: "top" | "recordings",
  ) => {
    const gone = lostOf(answer);
    if (gone) return lost.current(gone);
    const show = (text: string, tone: Line["tone"] = "error") => {
      (where === "top" ? setLine : setRecordingLine)({ text, tone });
      if (ios) AccessibilityInfo.announceForAccessibility(text);
    };
    switch (answerEffect(answer)) {
      case "no_connection":
        // The no-connection banner says so, and the screen retries.
        setReach("unreachable");
        return;
      case "refused":
        return refuse();
      case "stale":
        show(aiCopy.staleBody);
        return fetchView();
      case "web_only":
        return show(aiCopy.webOnly, "info");
      default:
        return show(aiCopy.serverError);
    }
  };
  const accept = (next: (was: AiSettingsView | null) => AiSettingsView) => {
    seq.current++;
    setReach("answered");
    setLoad((was) =>
      was.kind === "refused"
        ? was
        : {
            kind: "loaded",
            view: next(was.kind === "loaded" ? was.view : null),
          },
    );
  };

  const toggleFeature = async (row: AiFeatureRow, on: boolean) => {
    if (!status.editable || !row.editable || pending !== null) return;
    setPending(row.feature);
    setLine(null);
    const answer = await api.setFeature(site.id, row.feature, on);
    if (!live.current) return;
    setPending(null);
    if (answer.kind !== "ok") return failed(answer, "top");
    accept((was) => afterFeatureSave(was, answer.value));
    say(aiCopy.featureSaved(row.label, on), "top");
  };
  const toggleSite = async (on: boolean) => {
    if (!view || !status.editable || pending !== null) return;
    setLine(null);
    const request = siteToggleRequest(view, on, "phone");
    if (!request) return say(aiCopy.webOnly, "top");
    setPending("site");
    const answer = await api.setProvider(site.id, request);
    if (!live.current) return;
    setPending(null);
    if (answer.kind !== "ok") return failed(answer, "top");
    accept(() => answer.value);
    say(aiCopy.siteChanged(on), "top");
    if (on) fetchView();
  };

  const saved = recordings.kind === "loaded" ? recordings.saved : null;
  const built = saved && draft ? recordingChanges(draft, saved) : null;
  const dirty =
    built !== null && (!built.ok || Object.keys(built.changes).length > 0);
  const recordingsEditable = status.editable && saved !== null && !saving;
  const edit = (next: RecordingDraft) => {
    setDraft(next);
    setDaysError(null);
    setRecordingLine(null);
  };
  const save = async () => {
    if (!recordingsEditable || !built) return;
    if (!built.ok) return setDaysError(built.days);
    if (Object.keys(built.changes).length === 0) return;
    setSaving(true);
    setRecordingLine(null);
    const answer = await sites.update(site.id, built.changes);
    if (!live.current) return;
    setSaving(false);
    if (answer.kind !== "ok" && lostOf(answer)) return failed(answer, "top");
    const result = recordingsSaved(answer);
    if (result.kind === "saved") {
      recordingSeq.current++;
      recordingBaseline.current = result.saved;
      setRecordings({ kind: "loaded", saved: result.saved });
      setDraft(recordingDraftOf(result.saved));
      say(aiCopy.recordingsSaved(site.name), "recordings");
    } else if (result.kind === "days") setDaysError(result.text);
    else if (answer.kind !== "ok") failed(answer, "recordings");
  };

  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const summary = view ? aiSummary(view) : null;
  const busy = !status.editable || pending !== null;
  const retryOffline = view
    ? undefined
    : { label: aiCopy.tryAgain, onPress: retry };
  const bannerTitle =
    view?.status.kind === "unavailable"
      ? aiCopy.unavailableTitle
      : view?.status.kind === "off"
        ? aiCopy.offTitle
        : aiCopy.onTitle;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : aiCopy.title}
        leading={
          ios ? (
            <BarButton
              label={aiCopy.manage}
              icon="chevron-left"
              onPress={onClose}
            />
          ) : (
            <BarIcon label={aiCopy.back} icon="arrow-left" onPress={onClose} />
          )
        }
      />
      {!ios && status.notice === "no-connection" ? (
        <NoConnectionBanner body={offlineBody} action={retryOffline} />
      ) : null}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          ios ? styles.iosBody : styles.androidBody,
          { paddingBottom: bottomInset + spacing["3xl"] * 2 },
        ]}
      >
        {ios || !barShowsTitle(platform, fontScale) ? (
          <HumText
            type="large-title"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={ios ? styles.largeTitle : styles.androidTitle}
          >
            {aiCopy.title}
          </HumText>
        ) : null}
        {ios && status.notice === "no-connection" ? (
          <NoConnectionBanner inset body={offlineBody} action={retryOffline} />
        ) : null}
        {status.notice === "refused" ? (
          <Banner
            icon="lock"
            lead={aiCopy.refusedTitle}
            body={aiCopy.refusedBody(site.name)}
            inset={ios}
            stacked
          />
        ) : null}
        {status.notice === "load-error" ? (
          <Banner
            icon="alert"
            lead={aiCopy.loadFailed}
            body=""
            inset={ios}
            action={{ label: aiCopy.tryAgain, onPress: retry }}
          />
        ) : null}
        {load.kind === "loading" && connected ? (
          <SettingsSkeleton stacked={large} />
        ) : null}
        {view && summary ? (
          <>
            <Banner
              icon={view.status.kind === "unavailable" ? "alert" : "info"}
              lead={bannerTitle}
              body={summary.note ?? aiOverviewCopy.manualWork}
              inset={ios}
              stacked
              action={
                view.status.kind === "unavailable" && status.editable
                  ? { label: aiCopy.tryAgain, onPress: fetchView }
                  : undefined
              }
            />
            {line ? <LineText line={line} /> : null}
            <SheetSection
              title={aiCopy.providerGroup}
              first
              foot={aiCopy.webOnly}
            >
              <SwitchRow
                label={aiCopy.atSite}
                value={view.mode !== "off"}
                disabled={busy}
                stacked={large}
                onChange={toggleSite}
              />
              <ValueRow
                label={aiCopy.provider}
                value={
                  summary.hasProvider || view.mode !== "off"
                    ? `${summary.provider} · ${summary.hasProvider && view.mode === "on" ? aiOverviewCopy.humManaged : summary.mode}`
                    : summary.provider
                }
                detail={aiCopy.noTraining}
              />
            </SheetSection>
            <SheetSection title={aiCopy.features}>
              {aiFeatureRows(view).map((row) => (
                <SwitchRow
                  key={row.feature}
                  label={row.label}
                  detail={row.detail}
                  value={row.on}
                  disabled={busy || !row.editable}
                  stacked={large}
                  onChange={(on) => toggleFeature(row, on)}
                />
              ))}
            </SheetSection>
          </>
        ) : null}
        {view && recordings.kind === "failed" && connected ? (
          <Banner
            icon="alert"
            lead={aiCopy.recordingsFailed}
            body=""
            inset={ios}
            action={{ label: aiCopy.tryAgain, onPress: readRecordings }}
          />
        ) : null}
        {status.notice === "refused" || !draft ? null : (
          <BusyForm value={!recordingsEditable}>
            <SheetSection
              title={aiCopy.retention}
              first={!view}
              foot={aiCopy.retentionDetail}
              radioGroup
            >
              {recordingKeeps.map((keep) => {
                const chosen = draft.keep === keep;
                return (
                  <SheetButton
                    key={keep}
                    label={aiCopy.keep[keep]}
                    radio
                    selected={chosen}
                    chevron={false}
                    trailing={
                      ios ? (
                        chosen ? (
                          <Icon
                            name="check"
                            size={22}
                            color={colors.textPrimary}
                          />
                        ) : null
                      ) : (
                        <Radio chosen={chosen} />
                      )
                    }
                    onPress={
                      recordingsEditable
                        ? () => edit({ ...draft, keep })
                        : undefined
                    }
                  />
                );
              })}
            </SheetSection>
            <View style={ios ? null : styles.androidFields}>
              <FieldGroup>
                {draft.keep === "days" ? (
                  <Field
                    label={aiCopy.days}
                    value={draft.days}
                    mono
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={4}
                    editable={recordingsEditable}
                    help={aiCopy.daysHelp(MAX_RECORDING_KEEP_DAYS)}
                    error={daysError ?? undefined}
                    onChangeText={(days) => edit({ ...draft, days })}
                  />
                ) : null}
                <ChoiceField
                  label={aiCopy.language}
                  value={languageLabel(draft.language)}
                  help={aiCopy.languageHelp}
                  stacked={large}
                  onPress={() => {
                    if (recordingsEditable) setPicking(true);
                  }}
                />
              </FieldGroup>
            </View>
            <View style={ios ? null : styles.androidFields}>
              <PrimaryButton
                label={aiCopy.save}
                loadingLabel={aiCopy.saving}
                loading={saving}
                disabled={!recordingsEditable || !dirty}
                gloved
                onPress={save}
              />
            </View>
            {recordingLine ? <LineText line={recordingLine} /> : null}
          </BusyForm>
        )}
      </ScrollView>
      <Picker
        visible={picking && recordingsEditable}
        title={aiCopy.language}
        options={languageValues}
        selected={draft?.language ?? ""}
        labelOf={(value) => languageLabel(value as SiteLanguage)}
        allowCustom={false}
        onPick={(value) => {
          setPicking(false);
          if (recordingsEditable && draft)
            edit({ ...draft, language: value as SiteLanguage });
        }}
        onClose={() => setPicking(false)}
      />
    </View>
  );
}

/** A save's acknowledgement or why it didn't land, read out politely. */
function LineText({ line }: { line: Line }) {
  const { colors } = useShell();
  return (
    <View accessible accessibilityLiveRegion="polite" style={styles.padded}>
      <HumText
        type="body"
        color={
          line.tone === "error" ? colors.redlineText : colors.textSecondary
        }
      >
        {line.text}
      </HumText>
    </View>
  );
}

function SwitchRow({
  label,
  detail,
  value,
  disabled,
  stacked,
  onChange,
}: {
  label: string;
  detail?: string;
  value: boolean;
  disabled: boolean;
  stacked: boolean;
  onChange: (on: boolean) => void;
}) {
  const { colors, platform } = useShell();
  return (
    <View
      style={[
        stacked ? styles.stackedRow : styles.row,
        { minHeight: touchTarget[platform].size + 8 },
      ]}
    >
      <View style={stacked ? undefined : styles.rowText}>
        <HumText type="body-large" color={colors.textPrimary}>
          {label}
        </HumText>
        {detail ? (
          <HumText type="body" color={colors.textSecondary}>
            {detail}
          </HumText>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={spokenText(label)}
        accessibilityHint={detail}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        style={stacked ? styles.leadingSwitch : undefined}
        trackColor={{ true: colors.textPrimary, false: colors.hairlineStrong }}
        thumbColor={colors.surface}
        ios_backgroundColor={colors.hairlineStrong}
      />
    </View>
  );
}

function ValueRow({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  const { colors, platform } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(`${label}, ${value}, ${detail}`)}
      style={[styles.stackedRow, { minHeight: touchTarget[platform].size + 8 }]}
    >
      <HumText type="body-large" color={colors.textPrimary}>
        {label}
      </HumText>
      <HumText type="body-large" color={colors.textSecondary}>
        {value}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {detail}
      </HumText>
    </View>
  );
}

function SettingsSkeleton({ stacked }: { stacked: boolean }) {
  const { colors, platform } = useShell();
  const bar = (width: DimensionValue) => (
    <View
      style={[
        styles.skeletonBar,
        { width, backgroundColor: colors.surfaceSubtle },
      ]}
    />
  );
  const rowHeight = { minHeight: touchTarget[platform].size + 8 };
  const switchRow = [stacked ? styles.stackedRow : styles.row, rowHeight];
  return (
    <View
      accessible
      accessibilityLabel={spokenText(aiCopy.loading)}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.skeletonGroups}
      >
        <View style={[styles.stackedRow, { backgroundColor: colors.surface }]}>
          {bar("50%")}
          {bar("75%")}
        </View>
        <SheetSection title={aiCopy.providerGroup} first>
          <View style={switchRow}>
            <View style={stacked ? undefined : styles.rowText}>
              {bar("55%")}
            </View>
            {bar(spacing["2xl"])}
          </View>
          <View style={[styles.stackedRow, rowHeight]}>
            {bar("35%")}
            {bar("60%")}
            {bar("80%")}
          </View>
        </SheetSection>
        <SheetSection title={aiCopy.features}>
          {aiFeatures.map((feature) => (
            <View key={feature} style={switchRow}>
              <View style={[!stacked && styles.rowText, styles.skeletonLines]}>
                {bar("60%")}
                {bar("85%")}
              </View>
              {bar(spacing["2xl"])}
            </View>
          ))}
        </SheetSection>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.lg },
  largeTitle: { paddingHorizontal: spacing.unit },
  androidTitle: { marginHorizontal: spacing.lg },
  androidFields: { paddingHorizontal: spacing.lg },
  padded: { paddingHorizontal: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  stackedRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    justifyContent: "center",
    gap: spacing.unit,
  },
  rowText: { flex: 1, flexShrink: 1 },
  leadingSwitch: { alignSelf: "flex-start" },
  skeletonGroups: { gap: spacing.lg },
  skeletonLines: { gap: spacing.unit },
  skeletonBar: { height: spacing.sm, borderRadius: radius.xs },
});
