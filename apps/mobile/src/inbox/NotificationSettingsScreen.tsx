import { t } from "@hum/i18n/mobile";
import {
  type MyNotificationSettings,
  type MySettingsInput,
  myNotificationDraft,
  notificationEventLabel,
  notificationQuietLine,
  notificationSettingChannels,
  notificationSettingsPath,
  parseMyNotificationSettings,
  parseNotificationSettingsError,
  parseQuietHours,
  spokenText,
  notificationSettingsCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import { Section } from "../asset-types/ui";
import { apiCaller } from "../auth/api.ts";
import { Field, PrimaryButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import {
  barShowsTitle,
  largeTextScale,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner, NoConnectionBanner, ScreenBar } from "../sites/ui";

type Editor = { view: MyNotificationSettings; draft: MySettingsInput };
type Problem = "load" | "save" | "changed" | "badTimeZone" | "noAccess";
const refreshMs = 30_000;

export function NotificationSettingsMenu({
  onOpen,
  onPurchasing,
  onClose,
}: {
  onOpen: () => void;
  onPurchasing?: () => void;
  onClose: () => void;
}) {
  useBack(onClose);
  const { colors, fontScale, platform } = useShell();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}>
      <ScreenBar
        kind="screen"
        title={words.settings}
        back={{ label: words.back, onPress: onClose }}
      />
      <View style={styles.menu}>
        {!barShowsTitle(platform, fontScale) ? (
          <HumText
            type="title-page"
            accessibilityRole="header"
            color={colors.textPrimary}
          >
            {words.settings}
          </HumText>
        ) : null}
        {onPurchasing && (
          <Press
            label={t("mobile.purchase-approval.section")}
            style={styles.row}
            onPress={onPurchasing}
          >
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.event}
            >
              {t("mobile.purchase-approval.section")}
            </HumText>
          </Press>
        )}
        <Press label={words.title} style={styles.row} onPress={onOpen}>
          <Icon name="bell" size={20} color={colors.textPrimary} />
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.event}
          >
            {words.title}
          </HumText>
          <Icon name="chevron-right" size={16} color={colors.textSecondary} />
        </Press>
      </View>
    </View>
  );
}

export function NotificationSettingsScreen({
  server,
  token,
  siteId,
  timeZone,
  online,
  returnLabel,
  onClose,
  onLost,
}: {
  server: string;
  token: string;
  siteId: string;
  timeZone: string;
  online: boolean;
  returnLabel: string;
  onClose: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}) {
  useBack(onClose);
  const { colors, fontScale, platform } = useShell();
  const bottom = useBottomInset();
  const large = fontScale >= largeTextScale;
  const path = notificationSettingsPath(siteId);
  const call = useMemo(
    () => apiCaller(server, parseNotificationSettingsError),
    [server],
  );
  const [editor, setEditor] = useState<Editor | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [reload, setReload] = useState(0);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const savePending = useRef(false);
  const lost = useRef(onLost);
  lost.current = onLost;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const loaded = editor !== null;
  useEffect(() => {
    if (!online || loaded) return;
    let live = true;
    setProblem(null);
    setSaved(false);
    setDirty(false);
    void call(
      path,
      { method: "GET", secret: true, token },
      parseMyNotificationSettings,
    ).then((answer) => {
      if (!live) return;
      if (answer.kind === "ok" && answer.value.site_id === siteId) {
        const view = answer.value;
        setEditor({ view, draft: myNotificationDraft(view) });
        return;
      }
      const code = answer.kind === "refused" ? answer.error.error : null;
      if (code === "signed_out" || code === "session_ended") lost.current(code);
      setProblem(
        code === "no_inbox" || code === "not_found" || code === "role_refused"
          ? "noAccess"
          : "load",
      );
    });
    return () => {
      live = false;
    };
  }, [call, siteId, path, token, online, loaded, reload]);

  useEffect(() => {
    if (!online || !loaded || saving || problem === "changed") return;
    let live = true;
    let pending = false;
    const timer = setInterval(async () => {
      if (pending || savePending.current) return;
      pending = true;
      const answer = await call(
        path,
        { method: "GET", secret: true, token },
        parseMyNotificationSettings,
      );
      pending = false;
      if (live && answer.kind === "ok" && answer.value.site_id === siteId) {
        const { now, push_mode } = answer.value;
        setEditor((current) =>
          current
            ? { ...current, view: { ...current.view, now, push_mode } }
            : current,
        );
      }
    }, refreshMs);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [call, loaded, online, path, saving, siteId, token, problem]);

  const disabled =
    !online || saving || problem === "changed" || problem === "noAccess";
  const quiet = editor?.draft.quiet ?? null;
  const invalidHours = quiet !== null && parseQuietHours(quiet) === null;

  const edit = (draft: MySettingsInput) => {
    if (!editor) return;
    setEditor({ ...editor, draft });
    setSaved(false);
    setDirty(true);
    setProblem(null);
  };

  const save = async () => {
    if (!editor || !dirty || disabled || invalidHours || savePending.current)
      return;
    savePending.current = true;
    setProblem(null);
    setSaved(false);
    setSaving(true);
    const answer = await call(
      path,
      {
        method: "PUT",
        secret: true,
        token,
        body: editor.draft,
      },
      parseMyNotificationSettings,
    );
    if (!active.current) return;
    savePending.current = false;
    setSaving(false);
    if (answer.kind === "ok" && answer.value.site_id === siteId) {
      setEditor({
        view: answer.value,
        draft: myNotificationDraft(answer.value),
      });
      setDirty(false);
      setSaved(true);
      return;
    }
    const code = answer.kind === "refused" ? answer.error.error : null;
    if (code === "signed_out" || code === "session_ended") lost.current(code);
    switch (code) {
      case "notification_settings_changed":
      case "no_mail":
        setProblem("changed");
        break;
      case "bad_time_zone":
        setProblem("badTimeZone");
        break;
      case "role_refused":
      case "no_inbox":
      case "not_found":
        setProblem("noAccess");
        break;
      default:
        setProblem("save");
    }
  };

  const pushMode = editor?.view.push_mode;
  const channels = notificationSettingChannels(
    editor?.view.mail ?? false,
    pushMode,
  );
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}>
      <ScreenBar
        kind="screen"
        title={words.title}
        back={{ label: returnLabel, onPress: onClose }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: bottom + spacing["3xl"] }}
      >
        {!barShowsTitle(platform, fontScale) ? (
          <HumText
            type="title-page"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.heading}
          >
            {words.title}
          </HumText>
        ) : null}
        {!online ? <NoConnectionBanner inset body={words.offline} /> : null}
        {online && !editor && problem === null ? (
          <View style={styles.heading}>
            <SkeletonBars shape="settings" label={words.loading} />
          </View>
        ) : null}
        {problem ? (
          <Banner
            icon="alert"
            lead={
              {
                load: words.loadFailed,
                save: words.saveFailed,
                changed: words.changed,
                noAccess: words.noAccess,
                badTimeZone: words.badTimeZone,
              }[problem]
            }
            body=""
            inset
            action={
              online && (problem === "load" || problem === "changed")
                ? {
                    label: problem === "changed" ? words.reload : words.retry,
                    onPress: () => {
                      setEditor(null);
                      setReload((value) => value + 1);
                    },
                  }
                : undefined
            }
          />
        ) : null}
        {editor ? (
          <>
            {pushMode === "off" ? (
              <Banner icon="bell" lead={words.pushOff} body="" inset />
            ) : null}
            <Section bare foot={!editor.view.mail ? words.noMail : undefined}>
              {large ? null : (
                <View style={styles.row}>
                  <HumText
                    type="meta"
                    color={colors.textSecondary}
                    style={styles.event}
                  >
                    {words.event}
                  </HumText>
                  {[
                    words.inbox,
                    ...channels.map((channel) => words[channel]),
                  ].map((label) => (
                    <HumText
                      key={label}
                      type="meta"
                      color={colors.textSecondary}
                      style={styles.columnText}
                    >
                      {label}
                    </HumText>
                  ))}
                </View>
              )}
              {editor.view.events.map(({ kind, site_push, site_email }) => {
                const label = notificationEventLabel(kind);
                const choice = editor.draft.choices[kind];
                const base = { push: site_push, email: site_email };
                return (
                  <View key={kind} style={large ? styles.stack : styles.row}>
                    <HumText
                      type="body"
                      color={colors.textPrimary}
                      style={large ? undefined : styles.event}
                    >
                      {label}
                    </HumText>
                    <View
                      accessible
                      accessibilityLabel={spokenText(
                        words.channelFor(words.inboxLocked, label),
                      )}
                      style={large ? styles.settingRow : styles.column}
                    >
                      {large ? (
                        <HumText type="body" color={colors.textSecondary}>
                          {words.inbox}
                        </HumText>
                      ) : null}
                      <Icon
                        name="lock"
                        size={16}
                        color={colors.textSecondary}
                      />
                    </View>
                    {channels.map((channel) => (
                      <View
                        key={channel}
                        style={large ? styles.settingRow : styles.column}
                      >
                        {large ? (
                          <HumText type="body" color={colors.textSecondary}>
                            {words[channel]}
                          </HumText>
                        ) : null}
                        <SettingSwitch
                          label={words.channelFor(words[channel], label)}
                          value={choice?.[channel] ?? base[channel]}
                          disabled={disabled}
                          onValueChange={(on) =>
                            edit({
                              ...editor.draft,
                              choices: {
                                ...editor.draft.choices,
                                [kind]: { ...choice, [channel]: on },
                              },
                            })
                          }
                        />
                      </View>
                    ))}
                  </View>
                );
              })}
            </Section>
            <View style={styles.actions}>
              <PrimaryButton
                tone="secondary"
                label={words.reset}
                disabled={
                  disabled || Object.keys(editor.draft.choices).length === 0
                }
                onPress={() => edit({ ...editor.draft, choices: {} })}
              />
            </View>
            <Section title={words.quietHours}>
              <View style={styles.stack}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {words.offShift}
                </HumText>
                {editor.view.crews.length === 0 ? (
                  <HumText type="body" color={colors.textSecondary}>
                    {words.noCrew}
                  </HumText>
                ) : (
                  editor.view.crews.map(({ id, name, shift }) => (
                    <HumText key={id} type="body" color={colors.textSecondary}>
                      {shift
                        ? words.shift(
                            name,
                            shift.name,
                            shift.start_time,
                            shift.end_time,
                          )
                        : words.noShift(name)}
                    </HumText>
                  ))
                )}
              </View>
              <View style={styles.toggle}>
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={styles.event}
                >
                  {words.ownQuiet}
                </HumText>
                <SettingSwitch
                  label={words.ownQuiet}
                  value={quiet !== null}
                  disabled={disabled}
                  onValueChange={(on) =>
                    edit({
                      ...editor.draft,
                      quiet: on
                        ? {
                            from: "22:00",
                            to: "06:00",
                            time_zone:
                              Intl.DateTimeFormat().resolvedOptions().timeZone,
                          }
                        : null,
                    })
                  }
                />
              </View>
              {quiet ? (
                <View style={styles.stack}>
                  {(["from", "to"] as const).map((field) => (
                    <Field
                      key={field}
                      label={words[field]}
                      value={quiet[field]}
                      editable={!disabled}
                      autoCorrect={false}
                      maxLength={5}
                      onChangeText={(value) =>
                        edit({
                          ...editor.draft,
                          quiet: { ...quiet, [field]: value },
                        })
                      }
                    />
                  ))}
                  <HumText type="meta" color={colors.textSecondary}>
                    {words.timeZone(quiet.time_zone)}
                  </HumText>
                  {invalidHours ? (
                    <HumText
                      type="body"
                      accessibilityLiveRegion="polite"
                      color={colors.textSecondary}
                    >
                      {words.invalidHours}
                    </HumText>
                  ) : null}
                </View>
              ) : null}
              <View style={styles.toggle}>
                <HumText
                  type="body"
                  color={colors.textPrimary}
                  style={styles.event}
                >
                  {words.urgent}
                </HumText>
                <SettingSwitch
                  label={words.urgent}
                  value={editor.draft.any_hour_urgent}
                  disabled={disabled}
                  onValueChange={(on) =>
                    edit({ ...editor.draft, any_hour_urgent: on })
                  }
                />
              </View>
              <HumText
                type="body"
                color={colors.textSecondary}
                accessibilityLiveRegion="polite"
                style={styles.stack}
              >
                {notificationQuietLine(editor.view, timeZone)}
              </HumText>
            </Section>
            {platform === "android" &&
            (pushMode === "fetch" || pushMode === "sealed") ? (
              <HumText
                type="meta"
                color={colors.textSecondary}
                style={styles.heading}
              >
                {words.androidForceStop}
              </HumText>
            ) : null}
            <View style={styles.actions}>
              <PrimaryButton
                label={words.save}
                loading={saving}
                loadingLabel={words.saving}
                disabled={disabled || !dirty || invalidHours}
                onPress={save}
              />
              {saved ? (
                <HumText
                  type="body"
                  accessibilityLiveRegion="polite"
                  color={colors.textSecondary}
                >
                  {words.saved}
                </HumText>
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function SettingSwitch({
  label,
  ...props
}: {
  label: string;
  value: boolean;
  disabled: boolean;
  onValueChange: (on: boolean) => void;
}) {
  const { colors } = useShell();
  return (
    <Switch
      {...props}
      accessibilityLabel={spokenText(label)}
      trackColor={{ true: colors.textPrimary, false: colors.hairlineStrong }}
      thumbColor={colors.surface}
      ios_backgroundColor={colors.hairlineStrong}
    />
  );
}

const columnWidth = touchTarget.android.size + spacing.xl;
const styles = StyleSheet.create({
  heading: { margin: screenMargin },
  menu: { padding: screenMargin, gap: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.sm,
    minHeight: touchTarget.android.size,
  },
  event: { flex: 1, minWidth: 0 },
  column: { width: columnWidth, alignItems: "center" },
  columnText: { width: columnWidth, textAlign: "center" },
  stack: { padding: spacing.md, gap: spacing.sm },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: touchTarget.android.size,
  },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: touchTarget.android.size,
    paddingHorizontal: spacing.md,
  },
  actions: { padding: screenMargin, gap: spacing.sm },
});
