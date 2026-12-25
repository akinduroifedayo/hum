import { t } from "@hum/i18n/mobile";
import {
  dayIn,
  dayWithYear,
  isMultiplier,
  isRate,
  type LabourRateTarget,
  type LabourSetting,
  MAX_TIME_CATEGORY_LENGTH,
  NORMAL_CATEGORY,
  type OtherCostCategories,
  type OtherCostCategoryInput,
  parseLabourSettingInput,
  parseOtherCostCategoriesInput,
  type TimeCategoryInput,
} from "@hum/session";
import { iconSize, spacing } from "@hum/tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { DateField, DateRow } from "../auth/DateField";
import {
  Field,
  FieldGroup,
  PrimaryButton,
  SearchField,
  TextButton,
} from "../auth/ui";
import { useProblemFocus } from "../pms/problem-focus.ts";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import { barShowsTitle, screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { SheetButton, SheetSection } from "../shell/SiteSheet";
import { SkeletonBars } from "../shell/states";
import type { Connection } from "../shell/sync.ts";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { leaveForm } from "../sites/leave-form.ts";
import { Banner, NoConnectionBanner, ScreenBar } from "../sites/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
import {
  currentDefault,
  type LabourAnswer,
  type LabourError,
  labourApi,
  labourSettingInput,
  nextRate,
  otherCategoriesInput,
  type SiteLabour,
  type TimeSheetScope,
  timeSheetQuery,
} from "./api.ts";
import { shareTimeSheetCsv } from "./share-csv.ts";

interface Draft {
  target: LabourRateTarget;
  name: string;
  /** "" ends the earlier rate from that day (the default applies). */
  rate: string;
  from: string;
}

/**
 * An Admin's edit of the site's settings (rules 2, 5 and 7). `base` is the
 * list as the edit opened: its version goes with the save, so a list another
 * Admin changed meanwhile is refused rather than overwritten.
 */
type SettingDraft =
  | { kind: "time"; base: LabourSetting; category: TimeCategoryInput }
  | {
      kind: "other";
      base: OtherCostCategories;
      category: OtherCostCategoryInput;
    }
  | { kind: "visibility"; base: LabourSetting; open: boolean };

type CategoryField = "name" | "multiplier";

/** The first field of a category that Save can't send, in the form's order. */
function wrongCategoryField(setting: SettingDraft): CategoryField | null {
  if (setting.kind === "visibility") return null;
  const name = setting.category.name.trim();
  if (name === "" || [...name].length > MAX_TIME_CATEGORY_LENGTH) return "name";
  return setting.kind === "time" &&
    !isMultiplier(setting.category.multiplier.trim())
    ? "multiplier"
    : null;
}

type ExportProblem = "invalid" | "empty" | "failed" | "offline" | null;

function refusal(error: LabourError["error"]): string {
  switch (error) {
    case "labour_rate_backdated":
      return t("mobile.labour.backdated");
    case "labour_rate_person_invalid":
      return t("mobile.labour.personUnavailable");
    case "labour_changed":
      return t("mobile.labour.changed");
    case "time_category_name_taken":
    case "other_cost_category_name_taken":
      return t("mobile.labour.nameTaken");
    case "other_cost_categories_none_live":
      return t("mobile.labour.keepOther");
    case "time_category_normal_kept":
      return t("mobile.labour.normalKept");
    case "invalid":
      return t("mobile.labour.categoryInvalid");
    case "role_refused":
    case "labour_rate_role_refused":
    case "not_found":
      return t("mobile.labour.refused");
    default:
      return t("mobile.labour.tryAgain");
  }
}

/**
 * Manage › Labour and cost on the phone (#416): the web page's rates,
 * settings (#583) and time sheet export for the open site. The CSV is shared
 * through the system sheet from a cache file that's deleted once the sheet
 * resolves. A Manager reads rates and time categories; only an Admin
 * (`may_edit`) sees other-cost categories and visibility, and only an Admin
 * changes anything, online. Nothing is cached: the answer lives in this
 * screen's state, and SignedIn keys the screen by site and person so it
 * starts empty after any site, person or session change.
 */
export function LabourSettingsScreen({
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
  const { colors, platform, fontScale, type } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const pad = [styles.group, !ios && styles.side];
  const wrong = useProblemFocus<"rate" | CategoryField>();
  const api = useMemo(() => labourApi(server, token), [server, token]);
  const [labour, setLabour] = useState<SiteLabour | null>(null);
  const [problem, setProblem] = useState<
    "loading" | "offline" | "refused" | "failed" | null
  >("loading");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [scope, setScope] = useState<TimeSheetScope | null>(null);
  const [exportProblem, setExportProblem] = useState<ExportProblem>(null);
  const [exporting, setExporting] = useState(false);
  const exportRequest = useRef<symbol | null>(null);
  const closeExport = useCallback(() => {
    exportRequest.current = null;
    setExporting(false);
    setScope(null);
  }, []);
  const [other, setOther] = useState<OtherCostCategories | null>(null);
  const [otherProblem, setOtherProblem] = useState<
    "loading" | "offline" | "failed" | null
  >(null);
  const [setting, setSetting] = useState<SettingDraft | null>(null);
  /** The open form as it opened, to know what leaving it would drop. */
  const [formAtOpen, setFormAtOpen] = useState("");
  /** The form as a save that Hum never answered sent it, and what it's about. */
  const [sent, setSent] = useState<{ form: string; about: string } | null>(
    null,
  );
  const [settingError, setSettingError] = useState<string | null>(null);
  /** The field `settingError` is about; the rest stands above Save. */
  const [settingField, setSettingField] = useState<CategoryField | null>(null);
  const [stale, setStale] = useState(false);
  const [settingSaving, setSettingSaving] = useState(false);
  const offline = connection === "offline";
  const [personQuery, setPersonQuery] = useState("");
  const search = personQuery.trim().toLocaleLowerCase();
  const visiblePeople =
    labour?.people.filter((person) =>
      person.name.toLocaleLowerCase().includes(search),
    ) ?? [];
  const admin = labour?.may_edit === true;

  const lost = useRef(onLost);
  lost.current = onLost;
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      exportRequest.current = null;
    };
  }, []);

  const load = useCallback(async () => {
    setProblem("loading");
    const answer = await api.read(site.id);
    if (!live.current) return;
    if (answer.kind === "ok") {
      setLabour(answer.value);
      setProblem(null);
      return;
    }
    // Rates never outlive the access that read them.
    setLabour(null);
    setOther(null);
    setDraft(null);
    closeExport();
    setSetting(null);
    if (answer.kind === "unreachable") return setProblem("offline");
    const { error } = answer.error;
    if (error === "signed_out" || error === "session_ended")
      return lost.current(error);
    if (error === "role_refused" || error === "not_found") changed.current();
    setProblem(
      error === "role_refused" || error === "not_found" ? "refused" : "failed",
    );
  }, [api, site.id, closeExport]);

  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);

  const loadOther = useCallback(async () => {
    setOtherProblem("loading");
    const answer = await api.readOther(site.id);
    if (!live.current) return;
    if (answer.kind === "ok") {
      setOther(answer.value);
      setOtherProblem(null);
      return;
    }
    setOther(null);
    if (answer.kind === "unreachable") return setOtherProblem("offline");
    const { error } = answer.error;
    if (error === "signed_out" || error === "session_ended")
      return lost.current(error);
    setOtherProblem("failed");
  }, [api, site.id]);

  // Other-cost categories are an Admin's list on the web (#583) too.
  useEffect(() => {
    if (!offline && admin) void loadOther();
  }, [loadOther, offline, admin]);

  const form = setting ?? draft;
  const leave = (onLeave: () => void) =>
    leaveForm(
      !saving &&
        !settingSaving &&
        form !== null &&
        JSON.stringify(form) !== formAtOpen &&
        JSON.stringify(form) !== sent?.form,
      draft?.name ?? sent?.about ?? null,
      onLeave,
    );
  useBack(
    setting
      ? () => leave(() => setSetting(null))
      : draft
        ? () => leave(() => setDraft(null))
        : scope
          ? closeExport
          : onClose,
  );

  const today = labour ? dayIn(labour.time_zone, new Date()) : null;
  const shown = (rate: string | null) =>
    rate === null ? t("mobile.labour.unset") : `${rate} ${labour?.currency}`;
  const scheduled = (target: LabourRateTarget) => {
    if (!labour || !today) return undefined;
    const next = nextRate(labour, target, today);
    return next
      ? t("mobile.labour.scheduled", {
          rate: shown(next.rate),
          date: dayWithYear(next.from),
        })
      : undefined;
  };
  const edit = (target: LabourRateTarget, name: string, rate: string) =>
    labour?.may_edit && today
      ? () => {
          setDraftError(null);
          const next = { target, name, rate, from: today };
          setDraft(next);
          setFormAtOpen(JSON.stringify(next));
          setSent(null);
        }
      : undefined;

  const save = async () => {
    if (offline || !labour?.may_edit || !draft || !today || saving) return;
    const rate = draft.rate.trim();
    const refused =
      rate !== "" && !isRate(rate)
        ? t("mobile.labour.rateInvalid")
        : draft.from < today
          ? t("mobile.labour.backdated")
          : null;
    if (refused) {
      setDraftError(refused);
      return wrong.focus("rate");
    }
    setSaving(true);
    const answer = await api.rate(site.id, {
      target: draft.target,
      rate: rate === "" ? null : rate,
      from: draft.from,
    });
    if (!live.current) return;
    setSaving(false);
    if (answer.kind === "ok") {
      setLabour(answer.value);
      setDraft(null);
      setDraftError(null);
      return;
    }
    // A refused save keeps the draft so nothing typed is lost.
    if (answer.kind === "unreachable") {
      setSent({ form: JSON.stringify(draft), about: draft.name });
      return setDraftError(t("mobile.labour.offline"));
    }
    const { error } = answer.error;
    if (error === "signed_out" || error === "session_ended")
      return lost.current(error);
    if (error === "role_refused" || error === "labour_rate_role_refused") {
      setLabour(null);
      setDraft(null);
      setProblem("refused");
      changed.current();
      return;
    }
    setDraftError(refusal(error));
  };

  const editSetting = (next: SettingDraft) =>
    admin
      ? () => {
          setSettingError(null);
          setSettingField(null);
          setStale(false);
          setSetting(next);
          setFormAtOpen(JSON.stringify(next));
          setSent(null);
        }
      : undefined;
  const patchCategory = (fields: Partial<TimeCategoryInput>) => {
    setSettingError(null);
    setSettingField(null);
    setSetting((s) =>
      s?.kind === "time"
        ? { ...s, category: { ...s.category, ...fields } }
        : s?.kind === "other"
          ? { ...s, category: { ...s.category, ...fields } }
          : s,
    );
  };

  const settingRefused = (
    answer: Exclude<LabourAnswer, { kind: "ok" }>,
    sending: SettingDraft,
  ) => {
    // A refused save keeps the edit on screen so nothing typed is lost.
    if (answer.kind === "unreachable") {
      setSent({
        form: JSON.stringify(sending),
        about:
          sending.kind === "visibility"
            ? t("mobile.labour.open")
            : sending.category.name,
      });
      return setSettingError(t("mobile.labour.offline"));
    }
    const { error } = answer.error;
    if (error === "signed_out" || error === "session_ended")
      return lost.current(error);
    if (error === "role_refused" || error === "not_found") {
      setLabour(null);
      setOther(null);
      setSetting(null);
      setProblem("refused");
      changed.current();
      return;
    }
    if (
      error === "labour_changed" ||
      error === "other_cost_categories_changed" ||
      error === "time_category_kept" ||
      error === "other_cost_category_kept"
    ) {
      // Never resent at a newer version behind the Admin's back.
      setStale(true);
      return setSettingError(t("mobile.labour.stale"));
    }
    setSettingError(refusal(error));
  };

  const saveSetting = async () => {
    if (offline || !admin || !setting || settingSaving || stale) return;
    const field = wrongCategoryField(setting);
    setSettingField(field);
    if (field) {
      setSettingError(t("mobile.labour.categoryInvalid"));
      return wrong.focus(field);
    }
    setSettingSaving(true);
    if (setting.kind === "other") {
      const body = parseOtherCostCategoriesInput(
        otherCategoriesInput(setting.base, setting.category),
      );
      if (!body) {
        setSettingSaving(false);
        return setSettingError(t("mobile.labour.categoryInvalid"));
      }
      const answer = await api.saveOther(site.id, body);
      if (!live.current) return;
      setSettingSaving(false);
      if (answer.kind !== "ok") return settingRefused(answer, setting);
      setOther(answer.value);
      setOtherProblem(null);
      setSetting(null);
      return;
    }
    const body = parseLabourSettingInput(
      labourSettingInput(
        setting.base,
        setting.kind === "time"
          ? {
              category: {
                ...setting.category,
                multiplier: setting.category.multiplier.trim(),
              },
            }
          : { open: setting.open },
      ),
    );
    if (!body) {
      setSettingSaving(false);
      return setSettingError(t("mobile.labour.categoryInvalid"));
    }
    const answer = await api.save(site.id, body);
    if (!live.current) return;
    setSettingSaving(false);
    if (answer.kind !== "ok") return settingRefused(answer, setting);
    setLabour(answer.value);
    setSetting(null);
  };

  const openExport =
    labour && today && !offline
      ? () => {
          setExportProblem(null);
          setScope({ from: `${today.slice(0, 8)}01`, to: today, person: null });
        }
      : undefined;
  const pickScope = (field: "from" | "to") => (day: string) => {
    setExportProblem(null);
    setScope((s) => (s ? { ...s, [field]: day } : s));
  };
  const exportCsv = async () => {
    if (!scope || exportRequest.current !== null) return;
    if (offline) return setExportProblem("offline");
    if (!timeSheetQuery(scope)) return setExportProblem("invalid");
    const request = Symbol();
    exportRequest.current = request;
    const current = () => live.current && exportRequest.current === request;
    setExportProblem(null);
    setExporting(true);
    try {
      const answer = await api.timeSheet(site.id, scope);
      if (!current()) return;
      if (answer.kind === "ok") {
        if (answer.value.empty) return setExportProblem("empty");
        await shareTimeSheetCsv(answer.value.csv, answer.value.name, current);
        return;
      }
      if (answer.kind === "unreachable") return setExportProblem("offline");
      const { error } = answer.error;
      if (error === "signed_out" || error === "session_ended")
        return lost.current(error);
      if (error === "role_refused" || error === "not_found") {
        setLabour(null);
        closeExport();
        setProblem("refused");
        changed.current();
        return;
      }
      setExportProblem(error === "bad_request" ? "invalid" : "failed");
    } catch {
      if (current()) setExportProblem("failed");
    } finally {
      if (current()) {
        exportRequest.current = null;
        setExporting(false);
      }
    }
  };
  const exportMessage =
    exportProblem === "invalid"
      ? t("mobile.labour.periodInvalid")
      : exportProblem === "empty"
        ? t("mobile.labour.emptyExport")
        : exportProblem === "offline"
          ? t("mobile.labour.offline")
          : exportProblem === "failed"
            ? t("mobile.labour.tryAgain")
            : null;

  const background = colors.canvas;
  const siteDefault =
    labour && today ? currentDefault(labour, "site_default", today) : null;
  const guestDefault =
    labour && today ? currentDefault(labour, "guest_default", today) : null;

  const cancel = (onPress: () => void) => (
    <TextButton
      tone="neutral"
      align="stretch"
      label={t("mobile.labour.cancel")}
      onPress={onPress}
    />
  );
  // One of the three forms is open, or none: its actions stay in view.
  const actions = !labour ? null : draft && today ? (
    <PinnedActionBar>
      <PrimaryButton
        label={t("mobile.labour.save")}
        loadingLabel={t("mobile.labour.saving")}
        loading={saving}
        disabled={offline}
        onPress={save}
      />
      {cancel(() => leave(() => setDraft(null)))}
    </PinnedActionBar>
  ) : setting && !scope ? (
    <PinnedActionBar>
      {settingError && !settingField ? (
        <Banner
          icon="alert"
          lead={settingError}
          body=""
          inset
          action={
            stale && !offline
              ? {
                  label: t("mobile.labour.reload"),
                  onPress: () =>
                    void (setting.kind === "other" ? loadOther() : load()),
                }
              : undefined
          }
        />
      ) : null}
      <PrimaryButton
        label={t("mobile.labour.saveSetting")}
        loadingLabel={t("mobile.labour.saving")}
        loading={settingSaving}
        disabled={offline || stale}
        onPress={saveSetting}
      />
      {cancel(() => leave(() => setSetting(null)))}
    </PinnedActionBar>
  ) : scope && today ? (
    <PinnedActionBar>
      {exportMessage ? (
        <Banner icon="alert" lead={exportMessage} body="" inset />
      ) : null}
      <PrimaryButton
        label={t("mobile.labour.shareCsv")}
        loadingLabel={t("mobile.labour.exporting")}
        loading={exporting}
        disabled={offline}
        onPress={exportCsv}
      />
      {cancel(closeExport)}
    </PinnedActionBar>
  ) : null;

  const errorAt = (field: CategoryField) =>
    settingField === field ? (settingError ?? undefined) : undefined;
  const heading = (words: string) => (
    <HumText
      type="body-large"
      text={type.rowTitle}
      color={colors.textPrimary}
      accessibilityRole="header"
      style={ios ? undefined : styles.side}
    >
      {words}
    </HumText>
  );
  /** An action among a card's rows, blue as every action in words. */
  const act = (icon: IconName, label: string, onPress?: () => void) =>
    onPress ? (
      <PanelRow>
        <TextButton align="start" icon={icon} label={label} onPress={onPress} />
      </PanelRow>
    ) : null;

  const leaveScreen = () =>
    leave(() => {
      closeExport();
      onClose();
    });

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : t("mobile.labour.title")}
        back={{ label: t("mobile.labour.manage"), onPress: leaveScreen }}
      />
      <KeyboardRoom>
        <PinnedBarScope bar={actions}>
          {(clearance) => (
            <SheetScrollView
              key={
                draft ? "rate" : (setting?.kind ?? (scope ? "export" : "list"))
              }
              ref={wrong.scroll}
              obscured={clearance}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                ios ? styles.iosBody : styles.androidBody,
                { paddingBottom: clearance ?? bottomInset + spacing["3xl"] },
              ]}
            >
              {ios || !barShowsTitle(platform, fontScale) ? (
                <LargeTitle
                  text={t("mobile.labour.title")}
                  kind="record"
                  style={ios ? undefined : styles.androidTitle}
                />
              ) : null}
              {offline || problem === "offline" ? (
                <NoConnectionBanner
                  inset={ios}
                  body={t("mobile.labour.offlineBody")}
                  // Offline it reloads on reconnect; Try again is for a server
                  // that didn't answer while the phone has a connection.
                  action={
                    offline
                      ? undefined
                      : { label: t("mobile.labour.retry"), onPress: load }
                  }
                />
              ) : null}
              {problem === "refused" ? (
                <Banner
                  icon="lock"
                  lead={t("mobile.labour.refused")}
                  body=""
                  inset={ios}
                />
              ) : null}
              {problem === "failed" ? (
                <Banner
                  icon="alert"
                  lead={t("mobile.labour.tryAgain")}
                  body=""
                  inset={ios}
                  action={{ label: t("mobile.labour.retry"), onPress: load }}
                />
              ) : null}
              {problem === "loading" && !labour && !offline ? (
                <View style={pad}>
                  <SkeletonBars
                    shape="settings"
                    label={t("mobile.labour.loading")}
                  />
                </View>
              ) : null}
              {labour && today && draft ? (
                <View style={styles.editor}>
                  {heading(draft.name)}
                  <View style={pad}>
                    <FieldGroup>
                      <Field
                        ref={wrong.input("rate")}
                        label={t("mobile.labour.hourly")}
                        value={draft.rate}
                        placeholder={t("mobile.labour.useDefault")}
                        keyboardType="decimal-pad"
                        editable={!saving}
                        error={draftError ?? undefined}
                        onChangeText={(rate) => {
                          setDraftError(null);
                          setDraft((d) => (d ? { ...d, rate } : d));
                        }}
                      />
                      <DateField
                        label={t("mobile.labour.appliesFrom")}
                        value={draft.from}
                        today={today}
                        minimum={today}
                        disabled={saving}
                        help={t("mobile.labour.fixed")}
                        onChange={(from) =>
                          setDraft((d) => (d ? { ...d, from } : d))
                        }
                      />
                    </FieldGroup>
                  </View>
                </View>
              ) : null}
              {labour && setting && !draft && !scope ? (
                <View style={styles.editor}>
                  {heading(
                    setting.kind === "visibility"
                      ? t("mobile.labour.open")
                      : setting.category.key === null
                        ? t("mobile.labour.addCategory")
                        : t("mobile.labour.editCategory", {
                            name: setting.category.name,
                          }),
                  )}
                  {setting.kind === "visibility" ? (
                    <SheetSection
                      radioGroup
                      title={t("mobile.labour.openLabel")}
                      foot={t(
                        setting.open
                          ? "mobile.labour.visibilityOn"
                          : "mobile.labour.visibilityOff",
                      )}
                    >
                      {[false, true].map((open) => (
                        <SheetButton
                          key={String(open)}
                          label={t(
                            open
                              ? "mobile.labour.openEveryone"
                              : "mobile.labour.openManagers",
                          )}
                          radio
                          selected={setting.open === open}
                          chevron={false}
                          lines={{ normal: 2, large: "wrap" }}
                          onPress={() => {
                            setSettingError(null);
                            setSetting((s) =>
                              s?.kind === "visibility" ? { ...s, open } : s,
                            );
                          }}
                        />
                      ))}
                    </SheetSection>
                  ) : (
                    <>
                      <View style={pad}>
                        <FieldGroup>
                          <Field
                            ref={wrong.input("name")}
                            label={t("mobile.labour.categoryName")}
                            value={setting.category.name}
                            maxLength={4 * MAX_TIME_CATEGORY_LENGTH}
                            editable={!settingSaving}
                            error={errorAt("name")}
                            onChangeText={(name) => patchCategory({ name })}
                          />
                          {setting.kind === "time" ? (
                            <Field
                              ref={wrong.input("multiplier")}
                              label={t("mobile.labour.multiplier")}
                              value={setting.category.multiplier}
                              keyboardType="decimal-pad"
                              editable={!settingSaving}
                              error={errorAt("multiplier")}
                              onChangeText={(multiplier) =>
                                patchCategory({ multiplier })
                              }
                            />
                          ) : null}
                        </FieldGroup>
                      </View>
                      {setting.kind === "time" &&
                      setting.category.key === NORMAL_CATEGORY ? (
                        <View style={pad}>
                          <HumText type="body" color={colors.textSecondary}>
                            {t("mobile.labour.normalKept")}
                          </HumText>
                        </View>
                      ) : setting.category.key !== null ? (
                        // Retire or bring back; a category is never deleted.
                        <SheetSection
                          radioGroup
                          title={t("mobile.labour.status")}
                        >
                          {[false, true].map((retired) => (
                            <SheetButton
                              key={String(retired)}
                              label={t(
                                retired
                                  ? "mobile.labour.retired"
                                  : "mobile.labour.available",
                              )}
                              detail={
                                retired
                                  ? t("mobile.labour.retiredHelp")
                                  : undefined
                              }
                              radio
                              selected={setting.category.retired === retired}
                              chevron={false}
                              lines={{ normal: 2, large: "wrap" }}
                              onPress={() => patchCategory({ retired })}
                            />
                          ))}
                        </SheetSection>
                      ) : null}
                    </>
                  )}
                </View>
              ) : null}
              {labour && today && scope && !draft ? (
                <View style={styles.editor}>
                  <SheetSection radioGroup title={t("mobile.labour.people")}>
                    <SheetButton
                      label={t("mobile.labour.everyone", {
                        site: site.name,
                        count: labour.people.length,
                      })}
                      radio
                      selected={scope.person === null}
                      chevron={false}
                      onPress={() =>
                        setScope((s) => (s ? { ...s, person: null } : s))
                      }
                    />
                    {labour.people.map((person) => (
                      <SheetButton
                        key={person.person_id}
                        label={person.name}
                        detail={
                          person.guest ? t("mobile.labour.guest") : undefined
                        }
                        radio
                        selected={scope.person === person.person_id}
                        chevron={false}
                        onPress={() =>
                          setScope((s) =>
                            s ? { ...s, person: person.person_id } : s,
                          )
                        }
                      />
                    ))}
                  </SheetSection>
                  <View style={pad}>
                    <Panel>
                      <DateRow
                        label={t("mobile.labour.from")}
                        value={scope.from}
                        today={today}
                        onChange={pickScope("from")}
                      />
                      <DateRow
                        label={t("mobile.labour.through")}
                        value={scope.to}
                        today={today}
                        onChange={pickScope("to")}
                      />
                    </Panel>
                  </View>
                  <View style={pad}>
                    <HumText type="body" color={colors.textSecondary}>
                      {t("mobile.labour.csvHelp")}
                    </HumText>
                  </View>
                </View>
              ) : null}
              {labour && !draft && !scope && !setting ? (
                <>
                  <SheetSection
                    title={t("mobile.labour.siteCurrency", {
                      site: site.name,
                      currency: labour.currency,
                    })}
                  >
                    <SheetButton
                      label={t("mobile.labour.siteDefault")}
                      detail={
                        scheduled({ kind: "site_default" }) ??
                        shown(siteDefault)
                      }
                      chevron={labour.may_edit}
                      onPress={edit(
                        { kind: "site_default" },
                        t("mobile.labour.siteDefault"),
                        siteDefault ?? "",
                      )}
                    />
                    <SheetButton
                      label={t("mobile.labour.guestDefault")}
                      detail={
                        scheduled({ kind: "guest_default" }) ??
                        shown(guestDefault)
                      }
                      chevron={labour.may_edit}
                      onPress={edit(
                        { kind: "guest_default" },
                        t("mobile.labour.guestDefault"),
                        guestDefault ?? "",
                      )}
                    />
                  </SheetSection>
                  {labour.people.length > 0 ? (
                    <View style={pad}>
                      <SearchField
                        label={t("mobile.labour.find")}
                        value={personQuery}
                        onChangeText={setPersonQuery}
                      />
                    </View>
                  ) : null}
                  <SheetSection title={t("mobile.labour.rates")}>
                    {labour.people.length === 0 ? (
                      <SheetButton
                        label={t("mobile.labour.noPeople")}
                        chevron={false}
                      />
                    ) : visiblePeople.length === 0 ? (
                      <SheetButton
                        label={t("mobile.labour.noResults")}
                        chevron={false}
                      />
                    ) : (
                      visiblePeople.map((person) => {
                        const target = {
                          kind: "person",
                          person_id: person.person_id,
                        } as const;
                        const unset = admin && person.source === "none";
                        const base = unset
                          ? t("mobile.labour.noRate")
                          : shown(person.rate);
                        const next = scheduled(target);
                        const rateDetail = [
                          person.guest ? t("mobile.labour.guest") : null,
                          next ?? base,
                        ]
                          .filter(Boolean)
                          .join(" · ");
                        const compactRate =
                          !next &&
                          !person.guest &&
                          fontScale <= 1.15 &&
                          base.length <= 15;
                        return (
                          <SheetButton
                            key={person.person_id}
                            spokenLabel={`${person.name}, ${rateDetail}`}
                            icon={
                              fontScale <= 1.15 ? (
                                <Icon
                                  name="person"
                                  size={iconSize.standard}
                                  color={colors.textSecondary}
                                />
                              ) : undefined
                            }
                            trailing={
                              compactRate ? (
                                <HumText
                                  type="body-large"
                                  text={type.fact}
                                  color={
                                    unset
                                      ? colors.textSecondary
                                      : colors.textPrimary
                                  }
                                  style={styles.rate}
                                >
                                  {base}
                                </HumText>
                              ) : undefined
                            }
                            label={person.name}
                            detail={compactRate ? undefined : rateDetail}
                            chevron={labour.may_edit}
                            onPress={edit(
                              target,
                              person.name,
                              person.source === "person" ||
                                person.source === "guest"
                                ? person.rate
                                : "",
                            )}
                          />
                        );
                      })
                    )}
                  </SheetSection>
                  <SheetSection title={t("mobile.labour.timeCategories")}>
                    {labour.setting.categories.map((row) => (
                      <SheetButton
                        key={row.key}
                        label={row.name}
                        detail={[
                          t("mobile.labour.multiplierValue", {
                            value: row.multiplier,
                          }),
                          row.retired_at
                            ? t("mobile.labour.retired")
                            : row.key === NORMAL_CATEGORY
                              ? t("mobile.labour.default")
                              : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        lines={{ normal: 1, large: "wrap" }}
                        chevron={admin}
                        onPress={editSetting({
                          kind: "time",
                          base: labour.setting,
                          category: {
                            key: row.key,
                            name: row.name,
                            multiplier: row.multiplier,
                            retired: row.retired_at !== null,
                          },
                        })}
                      />
                    ))}
                    {admin
                      ? act(
                          "plus",
                          t("mobile.labour.addCategory"),
                          editSetting({
                            kind: "time",
                            base: labour.setting,
                            category: {
                              key: null,
                              name: "",
                              multiplier: "1",
                              retired: false,
                            },
                          }),
                        )
                      : null}
                  </SheetSection>
                  {admin ? (
                    <SheetSection title={t("mobile.labour.otherCategories")}>
                      {other?.categories.map((row) => (
                        <SheetButton
                          key={row.key}
                          label={row.name}
                          detail={
                            row.retired_at
                              ? t("mobile.labour.retired")
                              : undefined
                          }
                          onPress={editSetting({
                            kind: "other",
                            base: other,
                            category: {
                              key: row.key,
                              name: row.name,
                              retired: row.retired_at !== null,
                            },
                          })}
                        />
                      ))}
                      {other ? (
                        act(
                          "plus",
                          t("mobile.labour.addCategory"),
                          editSetting({
                            kind: "other",
                            base: other,
                            category: { key: null, name: "", retired: false },
                          }),
                        )
                      ) : otherProblem === "loading" ? (
                        <SheetButton
                          label={t("mobile.labour.loading")}
                          chevron={false}
                        />
                      ) : otherProblem ? (
                        <SheetButton
                          label={t(
                            otherProblem === "offline"
                              ? "mobile.labour.offline"
                              : "mobile.labour.tryAgain",
                          )}
                          detail={
                            offline ? undefined : t("mobile.labour.retry")
                          }
                          lines={{ normal: 2, large: "wrap" }}
                          chevron={false}
                          onPress={offline ? undefined : () => void loadOther()}
                        />
                      ) : null}
                    </SheetSection>
                  ) : null}
                  {admin ? (
                    <SheetSection
                      title={t("mobile.labour.open")}
                      foot={t(
                        labour.setting.labour_cost_open
                          ? "mobile.labour.visibilityOn"
                          : "mobile.labour.visibilityOff",
                      )}
                    >
                      <SheetButton
                        label={t(
                          labour.setting.labour_cost_open
                            ? "mobile.labour.openEveryone"
                            : "mobile.labour.openManagers",
                        )}
                        lines={{ normal: 2, large: "wrap" }}
                        onPress={editSetting({
                          kind: "visibility",
                          base: labour.setting,
                          open: labour.setting.labour_cost_open,
                        })}
                      />
                    </SheetSection>
                  ) : null}
                  <SheetSection title={t("mobile.labour.timeSheets")}>
                    {openExport ? (
                      act("share", t("mobile.labour.export"), openExport)
                    ) : (
                      <SheetButton
                        label={t("mobile.labour.export")}
                        detail={t("mobile.labour.exportOffline")}
                        chevron={false}
                      />
                    )}
                  </SheetSection>
                </>
              ) : null}
            </SheetScrollView>
          )}
        </PinnedBarScope>
      </KeyboardRoom>
    </View>
  );
}

const styles = StyleSheet.create({
  iosBody: { paddingHorizontal: screenMargin, gap: spacing.xl },
  androidBody: { paddingTop: spacing.sm, gap: spacing.xl },
  androidTitle: { marginHorizontal: screenMargin },
  group: { gap: spacing.sm },
  side: { paddingHorizontal: screenMargin },
  editor: { gap: spacing.lg },
  rate: { fontVariant: ["tabular-nums"], maxWidth: "44%" },
});
