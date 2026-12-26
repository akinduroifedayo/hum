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
import { iconSize, spacing } from "@hum/tokens";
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
import {
  Field,
  FieldPair,
  PrimaryButton,
  SearchField,
  TextButton,
} from "../auth/ui";
import { switchLook } from "../primitives.ts";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import { barShowsTitle, screenMargin, touchTarget } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { SkeletonBars } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { Banner, NoConnectionBanner, ScreenBar } from "../sites/ui";
import { ListRow, PanelRow, StatusLine } from "../work-orders/blocks";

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
        <Section flush>
          {onPurchasing ? (
            <MenuRow
              icon="vendor"
              label={t("mobile.purchase-approval.section")}
              onPress={onPurchasing}
            />
          ) : null}
          <MenuRow icon="bell" label={words.title} onPress={onOpen} />
        </Section>
      </ScrollView>
    </View>
  );
}

function MenuRow({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <ListRow
      leading={
        <Icon
          name={icon}
          size={iconSize.prominent}
          color={colors.textSecondary}
        />
      }
      title={label}
      titleLines={2}
      label={label}
      onPress={onPress}
    />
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
  const { colors, fontScale, platform, type } = useShell();
  const bottom = useBottomInset();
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
  // Its own Cancel asks in its own words; a pressed notification asks here.
  useLeaveForm(!saving && dirty, words.settings);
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

  const quietText = (text: string, live = false) => (
    <HumText
      type="body"
      text={type.rowMeta}
      color={colors.textSecondary}
      accessibilityLiveRegion={live ? "polite" : undefined}
    >
      {text}
    </HumText>
  );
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
    <KeyboardRoom
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}
    >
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
          <SheetScrollView
            key={panel}
            ref={scroll}
            obscured={clearance}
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
                    <SearchField
                      label={words.find}
                      value={query}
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
                        <PanelRow>
                          <HumText
                            type="body-large"
                            text={type.fact}
                            color={colors.textPrimary}
                            style={styles.fill}
                          >
                            {words.inboxLocked}
                          </HumText>
                          <Icon
                            name="lock"
                            size={iconSize.compact}
                            color={colors.textSecondary}
                          />
                        </PanelRow>
                        {/* With no push and no mail, the Inbox is all an event has. */}
                        {channels.length === 0
                          ? matches.map(({ kind }) => (
                              <PanelRow key={kind}>
                                {quietText(notificationEventLabel(kind))}
                              </PanelRow>
                            ))
                          : null}
                      </Section>
                      {matches.length === 0
                        ? quietText(words.empty, true)
                        : null}
                      {matches.map(({ kind, site_push, site_email }) => {
                        if (channels.length === 0) return null;
                        const label = notificationEventLabel(kind);
                        const choice = editor.draft.choices[kind];
                        const base = { push: site_push, email: site_email };
                        return (
                          <Section flush key={kind} title={label}>
                            {channels.map((channel) => {
                              const follow = words.follow(
                                words[channel],
                                base[channel],
                              );
                              return (
                                <View key={channel}>
                                  <SettingRow
                                    label={words[channel]}
                                    spoken={words.channelFor(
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
                                          [kind]: { ...choice, [channel]: on },
                                        },
                                      })
                                    }
                                  />
                                  {choice?.[channel] === undefined ? null : (
                                    <View style={styles.follow}>
                                      <TextButton
                                        align="start"
                                        label={follow}
                                        accessibilityLabel={spokenText(
                                          words.channelFor(follow, label),
                                        )}
                                        disabled={disabled}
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
                                      />
                                    </View>
                                  )}
                                </View>
                              );
                            })}
                          </Section>
                        );
                      })}
                      {Object.keys(editor.draft.choices).length > 0 &&
                      !query ? (
                        <PrimaryButton
                          tone="secondary"
                          label={words.reset}
                          disabled={disabled}
                          onPress={() => edit({ ...editor.draft, choices: {} })}
                        />
                      ) : null}
                    </>
                  ) : (
                    <Section flush title={words.quietHours}>
                      <PanelRow style={styles.stack}>
                        <HumText
                          type="body-large"
                          text={type.fact}
                          color={colors.textPrimary}
                        >
                          {words.offShift}
                        </HumText>
                        {editor.view.crews.length === 0
                          ? quietText(words.noCrew)
                          : editor.view.crews.map(({ id, name, shift }) => (
                              <View key={id}>
                                {quietText(
                                  shift
                                    ? words.shift(
                                        name,
                                        shift.name,
                                        shift.start_time,
                                        shift.end_time,
                                      )
                                    : words.noShift(name),
                                )}
                              </View>
                            ))}
                      </PanelRow>
                      <SettingRow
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
                      {quiet ? (
                        <PanelRow style={styles.stack}>
                          <FieldPair>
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
                          </FieldPair>
                          {quietText(words.timeZone(quiet.time_zone))}
                          {invalidHours ? (
                            <View accessible accessibilityLiveRegion="polite">
                              <StatusLine
                                icon="alert"
                                label={words.invalidHours}
                                color={colors.redlineText}
                                size="row"
                              />
                            </View>
                          ) : null}
                        </PanelRow>
                      ) : null}
                      <SettingRow
                        label={words.urgent}
                        value={editor.draft.any_hour_urgent}
                        disabled={disabled}
                        onValueChange={(on) =>
                          edit({ ...editor.draft, any_hour_urgent: on })
                        }
                      />
                      <PanelRow>
                        {quietText(
                          notificationQuietLine(editor.view, timeZone),
                          true,
                        )}
                      </PanelRow>
                    </Section>
                  )}
                </View>
                {platform === "android" &&
                (pushMode === "fetch" || pushMode === "sealed") ? (
                  <View style={styles.heading}>
                    {quietText(words.androidForceStop)}
                  </View>
                ) : null}
              </>
            ) : null}
          </SheetScrollView>
        )}
      </PinnedBarScope>
    </KeyboardRoom>
  );
}

/** One setting: its name and the system switch. */
function SettingRow({
  label,
  spoken = label,
  ...props
}: {
  label: string;
  /** What a screen reader says for the switch. */
  spoken?: string;
  value: boolean;
  disabled: boolean;
  onValueChange: (on: boolean) => void;
}) {
  const { colors, platform, type } = useShell();
  return (
    <PanelRow style={{ minHeight: touchTarget[platform].size }}>
      <HumText
        type="body-large"
        text={type.fact}
        color={colors.textPrimary}
        style={styles.fill}
      >
        {label}
      </HumText>
      <Switch
        {...props}
        accessibilityLabel={spokenText(spoken)}
        {...switchLook(colors)}
      />
    </PanelRow>
  );
}

const styles = StyleSheet.create({
  heading: { margin: screenMargin },
  menu: { padding: screenMargin, gap: spacing.md },
  fill: { flex: 1, minWidth: 0 },
  stack: { flexDirection: "column", alignItems: "stretch" },
  panels: { padding: screenMargin, gap: spacing.md },
  page: { paddingHorizontal: screenMargin, gap: spacing.md },
  follow: { paddingHorizontal: spacing.lg, paddingBottom: spacing.unit },
});
