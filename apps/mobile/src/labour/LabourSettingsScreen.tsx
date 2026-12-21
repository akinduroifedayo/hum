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
import { spacing } from "@hum/tokens";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Field, FieldGroup, PrimaryButton, TextButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { barShowsTitle } from "../shell/layout.ts";
import { Radio, SheetButton, SheetSection } from "../shell/SiteSheet";
import { SkeletonBars } from "../shell/states";
import type { Connection } from "../shell/sync.ts";
import { HumText, useShell } from "../shell/ui";
import { Banner, NoConnectionBanner, ScreenBar } from "../sites/ui";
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

type ExportProblem = "invalid" | "empty" | "failed" | "offline" | null;

function calendarDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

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
  const { colors, platform, scheme, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const api = useMemo(() => labourApi(server, token), [server, token]);
  const [labour, setLabour] = useState<SiteLabour | null>(null);
  const [problem, setProblem] = useState<
    "loading" | "offline" | "refused" | "failed" | null
  >("loading");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [picking, setPicking] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [scope, setScope] = useState<TimeSheetScope | null>(null);
  const [scopePicking, setScopePicking] = useState<{
    field: "from" | "to";
    value: Date;
  } | null>(null);
  const [exportProblem, setExportProblem] = useState<ExportProblem>(null);
  const [exporting, setExporting] = useState(false);
  const exportRequest = useRef<symbol | null>(null);
  const closeExport = useCallback(() => {
    exportRequest.current = null;
    setExporting(false);
    setScopePicking(null);
    setScope(null);
  }, []);
  const [other, setOther] = useState<OtherCostCategories | null>(null);
  const [otherProblem, setOtherProblem] = useState<
    "loading" | "offline" | "failed" | null
  >(null);
  const [setting, setSetting] = useState<SettingDraft | null>(null);
  const [settingError, setSettingError] = useState<string | null>(null);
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

  useBack(
    setting
      ? () => setSetting(null)
      : draft
        ? () => setDraft(null)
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
          setDraft({ target, name, rate, from: today });
        }
      : undefined;

  const save = async () => {
    if (offline || !labour?.may_edit || !draft || !today || saving) return;
    const rate = draft.rate.trim();
    if (rate !== "" && !isRate(rate))
      return setDraftError(t("mobile.labour.rateInvalid"));
    if (draft.from < today) return setDraftError(t("mobile.labour.backdated"));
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
    if (answer.kind === "unreachable")
      return setDraftError(t("mobile.labour.offline"));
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
          setStale(false);
          setSetting(next);
        }
      : undefined;
  const patchCategory = (fields: Partial<TimeCategoryInput>) => {
    setSettingError(null);
    setSetting((s) =>
      s?.kind === "time"
        ? { ...s, category: { ...s.category, ...fields } }
        : s?.kind === "other"
          ? { ...s, category: { ...s.category, ...fields } }
          : s,
    );
  };

  const settingRefused = (answer: Exclude<LabourAnswer, { kind: "ok" }>) => {
    // A refused save keeps the edit on screen so nothing typed is lost.
    if (answer.kind === "unreachable")
      return setSettingError(t("mobile.labour.offline"));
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
    if (setting.kind !== "visibility") {
      const name = setting.category.name.trim();
      if (
        name === "" ||
        [...name].length > MAX_TIME_CATEGORY_LENGTH ||
        (setting.kind === "time" &&
          !isMultiplier(setting.category.multiplier.trim()))
      )
        return setSettingError(t("mobile.labour.categoryInvalid"));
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
      if (answer.kind !== "ok") return settingRefused(answer);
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
    if (answer.kind !== "ok") return settingRefused(answer);
    setLabour(answer.value);
    setSetting(null);
  };

  const choose = () => {
    if (!draft || !today) return;
    const minimumDate = new Date(`${today}T12:00:00`);
    const value = new Date(`${draft.from}T12:00:00`);
    if (platform === "android")
      DateTimePickerAndroid.open({
        mode: "date",
        minimumDate,
        value,
        onValueChange: (_, date) =>
          setDraft((d) => (d ? { ...d, from: calendarDay(date) } : d)),
      });
    else setPicking(value);
  };

  const openExport =
    labour && today && !offline
      ? () => {
          setExportProblem(null);
          setScopePicking(null);
          setScope({ from: `${today.slice(0, 8)}01`, to: today, person: null });
        }
      : undefined;
  const pickScope = (field: "from" | "to") => (date: Date) => {
    setExportProblem(null);
    setScope((s) => (s ? { ...s, [field]: calendarDay(date) } : s));
  };
  const chooseScope = (field: "from" | "to") => {
    if (!scope) return;
    const value = new Date(`${scope[field]}T12:00:00`);
    if (platform === "android")
      DateTimePickerAndroid.open({
        mode: "date",
        value,
        onValueChange: (_, date) => pickScope(field)(date),
      });
    else setScopePicking({ field, value });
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

  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const siteDefault =
    labour && today ? currentDefault(labour, "site_default", today) : null;
  const guestDefault =
    labour && today ? currentDefault(labour, "guest_default", today) : null;

  const leaveScreen = () => {
    closeExport();
    onClose();
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : t("mobile.labour.title")}
        back={{ label: t("mobile.labour.manage"), onPress: leaveScreen }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          ios ? styles.iosBody : styles.androidBody,
          { paddingBottom: bottomInset + spacing["3xl"] * 2 },
        ]}
      >
        {ios || !barShowsTitle(platform, fontScale) ? (
          <HumText
            type="title-page"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={ios ? styles.largeTitle : styles.androidTitle}
          >
            {t("mobile.labour.title")}
          </HumText>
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
            stacked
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
          <View style={styles.padded}>
            <SkeletonBars shape="settings" label={t("mobile.labour.loading")} />
          </View>
        ) : null}
        {labour && draft ? (
          <View style={styles.editor}>
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.padded}
            >
              {draft.name}
            </HumText>
            <FieldGroup>
              <Field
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
            </FieldGroup>
            <View style={styles.padded}>
              <HumText type="body" color={colors.textPrimary}>
                {t("mobile.labour.appliesFrom")}
              </HumText>
              {picking ? (
                <>
                  <DateTimePicker
                    mode="date"
                    display="compact"
                    value={picking}
                    minimumDate={new Date(`${today}T12:00:00`)}
                    onValueChange={(_, date) => setPicking(date)}
                  />
                  <TextButton
                    align="start"
                    label={t("mobile.labour.useDate")}
                    onPress={() => {
                      const from = calendarDay(picking);
                      setDraft((d) => (d ? { ...d, from } : d));
                      setPicking(null);
                    }}
                  />
                </>
              ) : (
                <TextButton
                  align="start"
                  label={dayWithYear(draft.from)}
                  onPress={choose}
                />
              )}
              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.labour.fixed")}
              </HumText>
            </View>
            <View style={styles.padded}>
              <PrimaryButton
                label={t("mobile.labour.save")}
                loadingLabel={t("mobile.labour.saving")}
                loading={saving}
                disabled={offline}
                onPress={save}
              />
              <TextButton
                tone="neutral"
                label={t("mobile.labour.cancel")}
                onPress={() => setDraft(null)}
              />
            </View>
          </View>
        ) : null}
        {labour && setting && !draft && !scope ? (
          <View style={styles.editor}>
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.padded}
            >
              {setting.kind === "visibility"
                ? t("mobile.labour.open")
                : setting.category.key === null
                  ? t("mobile.labour.addCategory")
                  : t("mobile.labour.editCategory", {
                      name: setting.category.name,
                    })}
            </HumText>
            {setting.kind === "visibility" ? (
              <SheetSection
                first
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
                    trailing={<Radio chosen={setting.open === open} />}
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
                <FieldGroup>
                  <Field
                    label={t("mobile.labour.categoryName")}
                    value={setting.category.name}
                    maxLength={4 * MAX_TIME_CATEGORY_LENGTH}
                    editable={!settingSaving}
                    onChangeText={(name) => patchCategory({ name })}
                  />
                  {setting.kind === "time" ? (
                    <Field
                      label={t("mobile.labour.multiplier")}
                      value={setting.category.multiplier}
                      keyboardType="decimal-pad"
                      editable={!settingSaving}
                      onChangeText={(multiplier) =>
                        patchCategory({ multiplier })
                      }
                    />
                  ) : null}
                </FieldGroup>
                {setting.kind === "time" &&
                setting.category.key === NORMAL_CATEGORY ? (
                  <HumText
                    type="meta"
                    color={colors.textSecondary}
                    style={styles.padded}
                  >
                    {t("mobile.labour.normalKept")}
                  </HumText>
                ) : setting.category.key !== null ? (
                  // Retire or bring back; a category is never deleted.
                  <SheetSection title={t("mobile.labour.status")}>
                    {[false, true].map((retired) => (
                      <SheetButton
                        key={String(retired)}
                        label={t(
                          retired
                            ? "mobile.labour.retired"
                            : "mobile.labour.available",
                        )}
                        detail={
                          retired ? t("mobile.labour.retiredHelp") : undefined
                        }
                        radio
                        selected={setting.category.retired === retired}
                        chevron={false}
                        lines={{ normal: 2, large: "wrap" }}
                        trailing={
                          <Radio
                            chosen={setting.category.retired === retired}
                          />
                        }
                        onPress={() => patchCategory({ retired })}
                      />
                    ))}
                  </SheetSection>
                ) : null}
              </>
            )}
            {settingError ? (
              <Banner
                icon="alert"
                lead={settingError}
                body=""
                inset={ios}
                stacked
                action={
                  stale && !offline
                    ? {
                        label: t("mobile.labour.reload"),
                        onPress: () =>
                          void (setting.kind === "other"
                            ? loadOther()
                            : load()),
                      }
                    : undefined
                }
              />
            ) : null}
            <View style={styles.padded}>
              <PrimaryButton
                label={t("mobile.labour.saveSetting")}
                loadingLabel={t("mobile.labour.saving")}
                loading={settingSaving}
                disabled={offline || stale}
                onPress={saveSetting}
              />
              <TextButton
                tone="neutral"
                label={t("mobile.labour.cancel")}
                onPress={() => setSetting(null)}
              />
            </View>
          </View>
        ) : null}
        {labour && scope && !draft ? (
          <View style={styles.editor}>
            <SheetSection first title={t("mobile.labour.people")}>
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
                  detail={person.guest ? t("mobile.labour.guest") : undefined}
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
            {(["from", "to"] as const).map((field) => (
              <View key={field} style={styles.padded}>
                <HumText type="body" color={colors.textPrimary}>
                  {field === "from"
                    ? t("mobile.labour.from")
                    : t("mobile.labour.through")}
                </HumText>
                {scopePicking?.field === field ? (
                  <>
                    <DateTimePicker
                      mode="date"
                      display="compact"
                      value={scopePicking.value}
                      onValueChange={(_, date) =>
                        setScopePicking({ field, value: date })
                      }
                    />
                    <TextButton
                      align="start"
                      label={t("mobile.labour.useDate")}
                      onPress={() => {
                        pickScope(field)(scopePicking.value);
                        setScopePicking(null);
                      }}
                    />
                  </>
                ) : (
                  <TextButton
                    align="start"
                    label={dayWithYear(scope[field])}
                    onPress={() => chooseScope(field)}
                  />
                )}
              </View>
            ))}
            {exportMessage ? (
              <Banner
                icon="alert"
                lead={exportMessage}
                body=""
                inset={ios}
                stacked
              />
            ) : null}
            <View style={styles.padded}>
              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.labour.csvHelp")}
              </HumText>
              <PrimaryButton
                label={t("mobile.labour.shareCsv")}
                loadingLabel={t("mobile.labour.exporting")}
                loading={exporting}
                disabled={offline}
                onPress={exportCsv}
              />
              <TextButton
                tone="neutral"
                label={t("mobile.labour.cancel")}
                onPress={closeExport}
              />
            </View>
          </View>
        ) : null}
        {labour && !draft && !scope && !setting ? (
          <>
            <SheetSection
              first
              title={t("mobile.labour.siteCurrency", {
                site: site.name,
                currency: labour.currency,
              })}
            >
              <SheetButton
                label={t("mobile.labour.siteDefault")}
                detail={
                  scheduled({ kind: "site_default" }) ?? shown(siteDefault)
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
                  scheduled({ kind: "guest_default" }) ?? shown(guestDefault)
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
              <FieldGroup>
                <Field
                  labelUp
                  label={t("mobile.labour.find")}
                  autoCapitalize="none"
                  value={personQuery}
                  onChangeText={setPersonQuery}
                  autoCorrect={false}
                  clearButtonMode="while-editing"
                  returnKeyType="search"
                />
              </FieldGroup>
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
                  const base =
                    admin && person.source === "none"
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
                            size={17}
                            color={colors.textSecondary}
                          />
                        ) : undefined
                      }
                      trailing={
                        compactRate ? (
                          <HumText
                            type="body"
                            color={colors.textPrimary}
                            style={{
                              fontVariant: ["tabular-nums"],
                              fontWeight: "600",
                              maxWidth: "44%",
                            }}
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
                        person.source === "person" || person.source === "guest"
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
              {admin ? (
                <SheetButton
                  label={t("mobile.labour.addCategory")}
                  onPress={editSetting({
                    kind: "time",
                    base: labour.setting,
                    category: {
                      key: null,
                      name: "",
                      multiplier: "1",
                      retired: false,
                    },
                  })}
                />
              ) : null}
            </SheetSection>
            {admin ? (
              <SheetSection title={t("mobile.labour.otherCategories")}>
                {other?.categories.map((row) => (
                  <SheetButton
                    key={row.key}
                    label={row.name}
                    detail={
                      row.retired_at ? t("mobile.labour.retired") : undefined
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
                  <SheetButton
                    label={t("mobile.labour.addCategory")}
                    onPress={editSetting({
                      kind: "other",
                      base: other,
                      category: { key: null, name: "", retired: false },
                    })}
                  />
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
                    detail={offline ? undefined : t("mobile.labour.retry")}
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
              <SheetButton
                label={t("mobile.labour.export")}
                detail={offline ? t("mobile.labour.exportOffline") : undefined}
                chevron={!offline}
                onPress={openExport}
              />
            </SheetSection>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.lg },
  largeTitle: { paddingHorizontal: spacing.unit },
  androidTitle: { marginHorizontal: spacing.lg },
  padded: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  editor: { gap: spacing.lg },
});
