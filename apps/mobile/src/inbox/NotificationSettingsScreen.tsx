import { t } from "@hum/i18n/mobile";
import {
  containsRecordText,
  followSiteChannel,
  type MyNotificationSettings,
  type MySettingsInput,
  myNotificationDraft,
  notificationDraftChanged,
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
import { radius, spacing } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Section, Segments } from "../asset-types/ui";
import { apiCaller } from "../auth/api.ts";
import { Field, PrimaryButton } from "../auth/ui";
import { switchLook } from "../primitives.ts";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import {
  barShowsTitle,
  largeTextScale,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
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
      <ScrollView contentContainerStyle={styles.menu}>
        {!barShowsTitle(platform, fontScale) ? (
          <HumText
            type="title-page"
            accessibilityRole="header"
            color={colors.textPrimary}
          >
            {words.settings}
          </HumText>
        ) : null}
        <View
          style={[
            styles.menuOptions,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {onPurchasing && (
            <Press
              label={t("mobile.purchase-approval.section")}
              style={[
                styles.row,
                styles.menuRow,
                {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.hairline,
                },
              ]}
              pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
              onPress={onPurchasing}
            >
              <Icon name="vendor" size={20} color={colors.textPrimary} />
              <HumText
                type="body-large"
                color={colors.textPrimary}
                style={styles.event}
              >
                {t("mobile.purchase-approval.section")}
              </HumText>
              <Icon
                name="chevron-right"
                size={16}
                color={colors.textSecondary}
              />
            </Press>
          )}
          <Press
            label={words.title}
            style={[styles.row, styles.menuRow]}
            pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
            onPress={onOpen}
          >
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
      </ScrollView>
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
  const [panel, setPanel] = useState<"events" | "hours">("events");
  const [query, setQuery] = useState("");
  const scroll = useRef<ScrollViewInstance>(null);
  const dirty = !!editor && notificationDraftChanged(editor.view, editor.draft);
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const savePending = useRef(false);
  const close = () => {
    if (savePending.current) return;
    if (!dirty) onClose();
    else
      Alert.alert(words.leave, undefined, [
        { text: words.keep, style: "cancel" },
        {
          text: words.discard,
          style: "destructive",
          onPress: onClose,
        },
      ]);
  };
  useBack(close);
  useEffect(() => {
    if (problem) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [problem]);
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

  const matches =
    editor?.view.events.filter(({ kind }) =>
      containsRecordText(notificationEventLabel(kind), query),
    ) ?? [];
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
        back={{ label: returnLabel, onPress: close }}
      />
      <PinnedBarScope
        bar={
          editor && (dirty || saved) ? (
            <PinnedActionBar>
              {saved || invalidHours ? (
                <HumText
                  type="body"
                  accessibilityLiveRegion="polite"
                  color={colors.textSecondary}
                >
                  {saved ? words.saved : words.invalidHours}
                </HumText>
              ) : null}
              {dirty ? (
                <PrimaryButton
                  label={words.save}
                  loading={saving}
                  loadingLabel={words.saving}
                  disabled={disabled || invalidHours}
                  onPress={save}
                />
              ) : null}
            </PinnedActionBar>
          ) : null
        }
      >
        {(clearance) => (
          <ScrollView
            key={panel}
            ref={scroll}
            automaticallyAdjustKeyboardInsets
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingBottom: clearance ?? bottom + spacing["3xl"],
            }}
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
                        label:
                          problem === "changed" ? words.reload : words.retry,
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
                <View style={styles.panels}>
                  <Segments<"events" | "hours">
                    label={words.title}
                    stackLarge
                    choices={[
                      { value: "events", label: words.events },
                      { value: "hours", label: words.quietHours },
                    ]}
                    value={panel}
                    onChange={setPanel}
                  />
                  {panel === "events" ? (
                    <Field
                      label={words.find}
                      value={query}
                      autoCorrect={false}
                      clearButtonMode="while-editing"
                      autoCapitalize="none"
                      returnKeyType="search"
                      onChangeText={setQuery}
                    />
                  ) : null}
                </View>
                <View style={styles.page}>
                  {panel === "events" ? (
                    <>
                      <Section
                        flush
                        foot={!editor.view.mail ? words.noMail : undefined}
                      >
                        {matches.length === 0 ? (
                          <HumText
                            type="body"
                            color={colors.textSecondary}
                            style={styles.stack}
                            accessibilityLiveRegion="polite"
                          >
                            {words.empty}
                          </HumText>
                        ) : null}
                        {large || !matches.length ? null : (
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
                        {matches.map(({ kind, site_push, site_email }) => {
                          const label = notificationEventLabel(kind);
                          const choice = editor.draft.choices[kind];
                          const base = { push: site_push, email: site_email };
                          return (
                            <View key={kind}>
                              <View style={large ? styles.stack : styles.row}>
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
                                  style={
                                    large ? styles.settingRow : styles.column
                                  }
                                >
                                  {large ? (
                                    <HumText
                                      type="body"
                                      color={colors.textSecondary}
                                    >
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
                                    style={
                                      large ? styles.settingRow : styles.column
                                    }
                                  >
                                    {large ? (
                                      <HumText
                                        type="body"
                                        color={colors.textSecondary}
                                      >
                                        {words[channel]}
                                      </HumText>
                                    ) : null}
                                    <SettingSwitch
                                      label={words.channelFor(
                                        words[channel],
                                        label,
                                      )}
                                      value={choice?.[channel] ?? base[channel]}
                                      disabled={disabled}
                                      onValueChange={(on) =>
                                        edit({
                                          ...editor.draft,
                                          choices: {
                                            ...editor.draft.choices,
                                            [kind]: {
                                              ...choice,
                                              [channel]: on,
                                            },
                                          },
                                        })
                                      }
                                    />
                                  </View>
                                ))}
                              </View>
                              {channels.map((channel) => {
                                if (choice?.[channel] === undefined)
                                  return null;
                                const follow = words.follow(
                                  words[channel],
                                  base[channel],
                                );
                                return (
                                  <Press
                                    key={channel}
                                    style={styles.follow}
                                    state={{ disabled }}
                                    label={words.channelFor(follow, label)}
                                    onPress={() =>
                                      edit({
                                        ...editor.draft,
                                        choices: followSiteChannel(
                                          editor.draft.choices,
                                          kind,
                                          channel,
                                        ),
                                      })
                                    }
                                  >
                                    <HumText
                                      type="meta"
                                      color={colors.textPrimary}
                                      style={styles.followText}
                                    >
                                      {follow}
                                    </HumText>
                                  </Press>
                                );
                              })}
                            </View>
                          );
                        })}
                      </Section>
                      {Object.keys(editor.draft.choices).length > 0 &&
                      !query ? (
                        <View style={styles.actions}>
                          <PrimaryButton
                            tone="secondary"
                            label={words.reset}
                            disabled={disabled}
                            onPress={() =>
                              edit({ ...editor.draft, choices: {} })
                            }
                          />
                        </View>
                      ) : null}
                    </>
                  ) : (
                    <Section flush title={words.quietHours}>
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
                            <HumText
                              key={id}
                              type="body"
                              color={colors.textSecondary}
                            >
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
                                      Intl.DateTimeFormat().resolvedOptions()
                                        .timeZone,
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
                  )}
                </View>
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
              </>
            ) : null}
          </ScrollView>
        )}
      </PinnedBarScope>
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
      {...switchLook(colors)}
    />
  );
}

const columnWidth = touchTarget.android.size + spacing.xl;
const styles = StyleSheet.create({
  heading: { margin: screenMargin },
  menu: { padding: screenMargin, gap: spacing.md },
  menuOptions: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  menuRow: {
    padding: spacing.lg,
    paddingRight: spacing.lg,
    gap: spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    minHeight: touchTarget.android.size,
  },
  event: { flex: 1, minWidth: 0 },
  column: { width: columnWidth, alignItems: "center" },
  columnText: { width: columnWidth, textAlign: "center" },
  stack: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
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
    paddingHorizontal: spacing.lg,
  },
  panels: { padding: screenMargin, gap: spacing.md },
  page: { paddingHorizontal: screenMargin },
  follow: {
    paddingHorizontal: spacing.lg,
    minHeight: touchTarget.android.size,
    justifyContent: "center",
  },
  followText: { textDecorationLine: "underline" },
  actions: { paddingVertical: screenMargin, gap: spacing.sm },
});
