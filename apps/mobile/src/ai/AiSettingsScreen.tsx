import {
  type AiFeatureRow,
  type AiSettingsView,
  afterFeatureSave,
  afterOvertakenRead,
  aiAcceptanceRows,
  aiFeatureRows,
  aiOverviewCopy,
  aiSummary,
  languageLabel,
  languageOptions,
  MAX_RECORDING_KEEP_DAYS,
  pmDraftReviewCopy,
  type RecordingDraft,
  recordingChanges,
  recordingDraftOf,
  recordingKeeps,
  type SiteLanguage,
  type SiteMediaSettings,
  siteToggleRequest,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, Switch, View } from "react-native";
import { Picker } from "../auth/Picker";
import {
  BusyForm,
  ChoiceField,
  Field,
  FieldGroup,
  PrimaryButton,
} from "../auth/ui";
import { useProblemFocus } from "../pms/problem-focus.ts";
import { switchLook } from "../primitives.ts";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import {
  barShowsTitle,
  largeTextScale,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { SheetButton, SheetSection } from "../shell/SiteSheet";
import { SkeletonBars } from "../shell/states";
import type { Connection } from "../shell/sync.ts";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { sitesApi } from "../sites/api.ts";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { RETRY_MS, type Reach } from "../sites/list.ts";
import { Banner, NoConnectionBanner, ScreenBar } from "../sites/ui";
import { aiAcceptanceApi, aiApi } from "./api.ts";
import { aiCopy } from "./copy.ts";
import {
  type AiLoad,
  aiBanner,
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

export type Kept = { line: string; detail: string | null };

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
  onRead,
  onChanged,
  onLost,
  onClose,
}: {
  site: { id: string; name: string };
  server: string;
  token: string;
  connection: Connection;
  /** The settings as Hum has them now, read or changed here. */
  onRead: (view: AiSettingsView) => void;
  /** Hum refused: the session may have lost the role, so read it again. */
  onChanged: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onClose: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const api = useMemo(() => aiApi(server, token), [server, token]);
  const sites = useMemo(() => sitesApi(server, token), [server, token]);
  const acceptance = useMemo(
    () => aiAcceptanceApi(server, token),
    [server, token],
  );
  const [kept, setKept] = useState<ReadonlyMap<string, Kept>>(new Map());
  const [load, setLoad] = useState<AiLoad>({ kind: "loading" });
  const [reach, setReach] = useState<Reach>("asking");
  const [pending, setPending] = useState<string | null>(null);
  const [line, setLine] = useState<Line | null>(null);
  const [recordings, setRecordings] = useState<Recordings>({
    kind: "loading",
  });
  const [draft, setDraft] = useState<RecordingDraft | null>(null);
  const { changed: sinceSent, setSent } = useSentDraft(draft);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [recordingLine, setRecordingLine] = useState<Line | null>(null);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const problem = useProblemFocus<"days">();
  const status = aiScreenStatus(load, reach, connection);
  const view = load.kind === "loaded" ? load.view : null;
  const connected = status.notice !== "no-connection";
  const offlineBody = view ? aiCopy.offlineBody : aiCopy.offlineLoad;

  const lost = useRef(onLost);
  lost.current = onLost;
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const read = useRef(onRead);
  read.current = onRead;
  useEffect(() => {
    if (view) read.current(view);
  }, [view]);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // A read counts until a later read or a provider change. Past a feature save
  // it still says whether the provider answered.
  const seq = useRef(0);
  const featureSaves = useRef(0);
  /** Reads the screen has taken. Nothing else can answer during a feature save. */
  const reads = useRef(0);
  const recordingSeq = useRef(0);
  const recordingBaseline = useRef<SiteMediaSettings | null>(null);

  const refuse = useCallback(() => {
    seq.current++;
    setLoad({ kind: "refused" });
    changed.current();
  }, []);

  const fetchView = useCallback(() => {
    const n = ++seq.current;
    const saves = featureSaves.current;
    api.settings(site.id).then((answer) => {
      if (!live.current || n !== seq.current) return;
      const overtaken = saves !== featureSaves.current;
      if (answer.kind === "ok") {
        setReach("answered");
        const read = answer.value;
        if (read.site_id === site.id) {
          reads.current++;
          setLoad((was) =>
            was.kind === "refused"
              ? was
              : {
                  kind: "loaded",
                  view:
                    overtaken && was.kind === "loaded"
                      ? afterOvertakenRead(was.view, read)
                      : read,
                },
          );
        }
        return;
      }
      if (overtaken) return;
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

  // How often drafts are kept (#525): without it the rows still work.
  const readKept = useCallback(() => {
    acceptance(site.id).then((answer) => {
      if (!live.current || answer.kind !== "ok") return;
      setKept(
        new Map(
          aiAcceptanceRows(answer.value).flatMap((row) =>
            row.kept ? [[row.feature, row.kept] as const] : [],
          ),
        ),
      );
    });
  }, [acceptance, site.id]);

  const retry = useCallback(() => {
    fetchView();
    if (recordings.kind !== "loaded") readRecordings();
  }, [fetchView, readRecordings, recordings.kind]);

  useEffect(() => {
    if (connection !== "online") return;
    fetchView();
    readRecordings();
    readKept();
  }, [connection, fetchView, readRecordings, readKept]);
  useEffect(() => {
    if (connection !== "online" || reach !== "unreachable") return;
    const timer = setInterval(retry, RETRY_MS);
    return () => clearInterval(timer);
  }, [connection, retry, reach]);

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
    const before = reads.current;
    const answer = await api.setFeature(site.id, row.feature, on);
    if (!live.current) return;
    setPending(null);
    if (answer.kind !== "ok") return failed(answer, "top");
    const raced = before !== reads.current;
    featureSaves.current++;
    accept((was) => afterFeatureSave(was, answer.value, raced));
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
    seq.current++;
    accept(() => answer.value);
    say(aiCopy.siteChanged(on), "top");
    if (on) fetchView();
  };

  const saved = recordings.kind === "loaded" ? recordings.saved : null;
  const built = saved && draft ? recordingChanges(draft, saved) : null;
  const dirty =
    built !== null && (!built.ok || Object.keys(built.changes).length > 0);
  const leaveForm = useLeaveForm(!saving && dirty && sinceSent, aiCopy.title);
  const close = () => leaveForm(onClose);
  useBack(close);
  const recordingsEditable = status.editable && saved !== null && !saving;
  const edit = (next: RecordingDraft) => {
    setDraft(next);
    setDaysError(null);
    setRecordingLine(null);
  };
  const wrongDays = (text: string) => {
    setDaysError(text);
    problem.focus("days");
  };
  const save = async () => {
    if (!recordingsEditable || !built) return;
    if (!built.ok) return wrongDays(built.days);
    if (Object.keys(built.changes).length === 0) return;
    setSaving(true);
    setRecordingLine(null);
    const answer = await sites.update(site.id, built.changes);
    if (!live.current) return;
    setSaving(false);
    setSent(answer.kind === "unreachable" ? draft : null);
    if (answer.kind !== "ok" && lostOf(answer)) return failed(answer, "top");
    const result = recordingsSaved(answer);
    if (result.kind === "saved") {
      recordingSeq.current++;
      recordingBaseline.current = result.saved;
      setRecordings({ kind: "loaded", saved: result.saved });
      setDraft(recordingDraftOf(result.saved));
      say(aiCopy.recordingsSaved(site.name), "recordings");
    } else if (result.kind === "days") wrongDays(result.text);
    else if (answer.kind !== "ok") failed(answer, "recordings");
  };

  const recording = status.notice === "refused" ? null : draft;
  const background = colors.canvas;
  const summary = view ? aiSummary(view) : null;
  const busy = !status.editable || pending !== null;
  const retryOffline = view
    ? undefined
    : { label: aiCopy.tryAgain, onPress: retry };
  const banner = view ? aiBanner(view) : null;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : aiCopy.title}
        back={{ label: aiCopy.manage, onPress: close }}
      />
      {!ios && status.notice === "no-connection" ? (
        <NoConnectionBanner body={offlineBody} action={retryOffline} />
      ) : null}
      <KeyboardRoom>
        <PinnedBarScope
          bar={
            recording ? (
              <PinnedActionBar>
                {recordingLine ? <LineText line={recordingLine} /> : null}
                <PrimaryButton
                  label={aiCopy.save}
                  loadingLabel={aiCopy.saving}
                  loading={saving}
                  disabled={!recordingsEditable || !dirty}
                  onPress={save}
                />
              </PinnedActionBar>
            ) : null
          }
        >
          {(clearance) => (
            <SheetScrollView
              ref={problem.scroll}
              obscured={clearance}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                ios ? styles.iosBody : styles.androidBody,
                { paddingBottom: clearance ?? bottomInset + spacing["3xl"] },
              ]}
            >
              {ios || !barShowsTitle(platform, fontScale) ? (
                <LargeTitle
                  text={aiCopy.title}
                  kind="record"
                  style={ios ? undefined : styles.side}
                />
              ) : null}
              {ios && status.notice === "no-connection" ? (
                <NoConnectionBanner
                  inset
                  body={offlineBody}
                  action={retryOffline}
                />
              ) : null}
              {status.notice === "refused" ? (
                <Banner
                  icon="lock"
                  lead={aiCopy.refusedTitle}
                  body={aiCopy.refusedBody(site.name)}
                  inset={ios}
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
                <SkeletonBars shape="settings" label={aiCopy.loading} />
              ) : null}
              {view && summary && banner ? (
                <>
                  <Banner
                    icon={banner.icon}
                    lead={banner.title}
                    body={summary.note ?? aiOverviewCopy.manualWork}
                    inset={ios}
                    action={
                      banner.retry && status.editable
                        ? { label: aiCopy.tryAgain, onPress: fetchView }
                        : undefined
                    }
                  />
                  {line ? (
                    <View style={ios ? undefined : styles.side}>
                      <LineText line={line} />
                    </View>
                  ) : null}
                  <SheetSection
                    title={aiCopy.providerGroup}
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
                  <SheetSection
                    title={aiCopy.features}
                    foot={
                      [
                        view.mode === "off" && aiOverviewCopy.sendsNothingSite,
                        kept.size > 0 &&
                          pmDraftReviewCopy.acceptanceNote(site.name),
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                  >
                    {aiFeatureRows(view).map((row) => (
                      <SwitchRow
                        key={row.feature}
                        label={row.label}
                        detail={row.detail}
                        showDetail={view.mode !== "off" || row.beforeOn}
                        kept={kept.get(row.feature) ?? null}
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
              {!recording ? null : (
                <BusyForm value={!recordingsEditable}>
                  <SheetSection
                    title={aiCopy.retention}
                    foot={aiCopy.retentionDetail}
                    radioGroup
                  >
                    {recordingKeeps.map((keep) => {
                      const chosen = recording.keep === keep;
                      return (
                        <SheetButton
                          key={keep}
                          label={aiCopy.keep[keep]}
                          radio
                          selected={chosen}
                          chevron={false}
                          onPress={
                            recordingsEditable
                              ? () => edit({ ...recording, keep })
                              : undefined
                          }
                        />
                      );
                    })}
                  </SheetSection>
                  <View style={ios ? undefined : styles.side}>
                    <FieldGroup>
                      {recording.keep === "days" ? (
                        <Field
                          ref={problem.input("days")}
                          label={aiCopy.days}
                          value={recording.days}
                          keyboardType="number-pad"
                          inputMode="numeric"
                          maxLength={4}
                          editable={recordingsEditable}
                          help={aiCopy.daysHelp(MAX_RECORDING_KEEP_DAYS)}
                          error={daysError ?? undefined}
                          onChangeText={(days) => edit({ ...recording, days })}
                        />
                      ) : null}
                      <ChoiceField
                        label={aiCopy.language}
                        value={languageLabel(recording.language)}
                        help={aiCopy.languageHelp}
                        onPress={() => {
                          if (recordingsEditable) setPicking(true);
                        }}
                      />
                    </FieldGroup>
                  </View>
                </BusyForm>
              )}
            </SheetScrollView>
          )}
        </PinnedBarScope>
      </KeyboardRoom>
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
    <View accessible accessibilityLiveRegion="polite">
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
  showDetail = true,
  kept = null,
  value,
  disabled,
  stacked,
  onChange,
}: {
  label: string;
  detail?: string;
  showDetail?: boolean;
  kept?: Kept | null;
  value: boolean;
  disabled: boolean;
  stacked: boolean;
  onChange: (on: boolean) => void;
}) {
  const { colors, platform, type } = useShell();
  return (
    <View
      style={[
        stacked ? styles.stackedRow : styles.row,
        { minHeight: touchTarget[platform].size + 8 },
      ]}
    >
      <View style={stacked ? undefined : styles.rowText}>
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {label}
        </HumText>
        {showDetail && detail ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {detail}
          </HumText>
        ) : null}
        {kept ? <KeptLines kept={kept} /> : null}
      </View>
      <Switch
        accessibilityLabel={spokenText(label)}
        accessibilityHint={detail}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        {...switchLook(colors, stacked)}
      />
    </View>
  );
}

/** `14 of 22 drafted fields confirmed unchanged · 64%`, then the days and the rest. */
export function KeptLines({ kept }: { kept: Kept }) {
  const { colors, type } = useShell();
  return (
    <>
      <HumText type="body" text={type.rowMeta} color={colors.textPrimary}>
        {kept.line}
      </HumText>
      {kept.detail ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {kept.detail}
        </HumText>
      ) : null}
    </>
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
  const { colors, platform, type } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(`${label}, ${value}, ${detail}`)}
      style={[styles.stackedRow, { minHeight: touchTarget[platform].size + 8 }]}
    >
      <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
        {label}
      </HumText>
      <HumText type="body-large" text={type.fact} color={colors.textSecondary}>
        {value}
      </HumText>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {detail}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  iosBody: { paddingHorizontal: screenMargin, gap: spacing.xl },
  androidBody: { paddingTop: spacing.sm, gap: spacing.xl },
  side: { marginHorizontal: screenMargin },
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
});
