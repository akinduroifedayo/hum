import { t } from "@hum/i18n/mobile";
import {
  AI_FEATURES,
  type AskAnswer,
  type AskScope,
  type AskState,
  askAnswerText,
  askCopy,
  askScopeText,
  type BacklogOrder,
  backlogOrderFacts,
  can,
  MAX_ASK_QUESTION_LENGTH,
  MAX_ASK_QUESTIONS,
  type Role,
  spokenText,
} from "@hum/session";
import { disabledOpacity, radius, spacing } from "@hum/tokens";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AccessibilityInfo,
  AppState,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { inputLook } from "../primitives.ts";
import {
  DetentSheet,
  type DetentSheetHandle,
  SheetScrollView,
} from "../shell/DetentSheet";
import { SheetInsets } from "../shell/frame";
import { Icon } from "../shell/icons";
import {
  barText,
  largeTextScale,
  screenMargin,
  touchTarget,
} from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { SheetDismiss } from "../sites/ui";
import { askApi } from "./api.ts";
import { AskIcon } from "./icons";
import {
  ASK_ROWS,
  type AskPlace,
  type AskReview,
  type AskSession,
  type AskStarter,
  askReaderOf,
  askRestoreText,
  askSession,
  askStarters,
  askSwitchText,
  askTriggerCompact,
  askTriggerSize,
} from "./session.ts";

/** One signed-in person's conversation, for the button, the strip and the sheet. */
export interface AskHum {
  /** Changes with the account, the site or the roles held there. */
  reader: string;
  session: AskSession;
  state: AskState;
  place: AskPlace;
  mayDraft: boolean;
  typed: string;
  setTyped: (text: string) => void;
}

/**
 * Call once, above every screen that shows Ask Hum. Another account, site or
 * set of roles reads nothing of the last conversation, from its first draw.
 */
export function useAskHum({
  server,
  token,
  personId,
  siteId,
  held,
  refreshed,
  onSignedOut,
}: {
  server: string;
  token: string;
  personId: string;
  siteId: string | null;
  held: readonly Role[];
  /** Changes when the session is read again: access is then checked again. */
  refreshed: unknown;
  onSignedOut: (error: "signed_out" | "session_ended") => void;
}): AskHum | null {
  const signedOut = useRef(onSignedOut);
  useEffect(() => {
    signedOut.current = onSignedOut;
  });
  const session = useMemo(
    () =>
      askSession({
        ...askApi(server, token),
        onSignedOut: (error) => signedOut.current(error),
      }),
    [server, token],
  );
  useSyncExternalStore(session.subscribe, session.version);
  const reader = siteId === null ? null : askReaderOf(personId, siteId, held);
  const key = reader?.key ?? null;
  useLayoutEffect(() => {
    session.setReader(key === null || siteId === null ? null : { key, siteId });
  }, [session, key, siteId]);
  useEffect(() => () => session.setReader(null), [session]);

  const checked = useRef(refreshed);
  useEffect(() => {
    if (checked.current === refreshed) return;
    checked.current = refreshed;
    session.recheck();
  }, [refreshed, session]);
  useEffect(() => {
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") session.recheck();
    });
    return () => foreground.remove();
  }, [session]);

  const [draft, setDraft] = useState<{ key: string | null; text: string }>({
    key,
    text: "",
  });
  if (key === null) return null;
  const state = session.readFor(key);
  return {
    reader: key,
    session,
    state,
    place: session.placeOf(state),
    mayDraft: held.some((role) => can(role, "planWorkOrders")),
    typed: draft.key === key && state.kind !== "closed" ? draft.text : "",
    setTyped: (text) => setDraft({ key, text }),
  };
}

/** What one page draws of Ask Hum. */
export interface AskParts {
  /** For its bar; `crowded` when the bar has more than the site and Scan. */
  trigger: (crowded: boolean) => ReactNode;
  /** For directly under its bar. */
  strip: ReactNode;
  /** For inside its Modal, when the page is one. */
  panel: ReactNode;
}

/**
 * Puts an open sheet away when the page under it changes: a tapped push opened
 * another, or the record left this phone.
 */
export function useAskPage(ask: AskHum | null, here: AskScope): void {
  const page = JSON.stringify(here);
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    if (ask?.place === "sheet") ask.session.leave();
  });
}

/** The header's Ask Hum button: the icon alone where its words won't fit. */
export function AskHumTrigger({
  ask,
  here,
  crowded,
}: {
  ask: AskHum;
  /** What the page shown is about. */
  here: AskScope;
  crowded: boolean;
}) {
  const { colors, platform, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const compact = askTriggerCompact({
    platform,
    fontScale,
    windowWidth: width,
    crowded,
  });
  const label = AI_FEATURES.ask_hum.label;
  return (
    <Press
      label={label}
      hint={t("mobile.ask.hint")}
      state={{ expanded: ask.place === "sheet" }}
      largeContentTitle={platform === "ios" ? label : undefined}
      onPress={() => {
        if (ask.state.kind === "closed") ask.setTyped("");
        ask.session.open(here);
      }}
      hitSlop={(touchTarget[platform].size - askTriggerSize) / 2}
      style={[
        styles.trigger,
        compact ? styles.triggerCompact : styles.triggerWide,
        {
          backgroundColor: colors.tabCurrentBg,
          borderColor: colors.tabCurrentFg,
        },
      ]}
    >
      <AskIcon name="ask" size={18} color={colors.tabCurrentFg} />
      {compact ? null : (
        <HumText
          type="meta"
          color={colors.tabCurrentFg}
          maxScale={barText.maxScale[platform]}
          // A bar item keeps one line; large text draws the icon alone.
          lines={{ normal: 1, large: 1 }}
          style={styles.strong}
        >
          {label}
        </HumText>
      )}
    </Press>
  );
}

/** The minimized conversation, under the header. Draws nothing otherwise. */
export function AskHumRestore({ ask }: { ask: AskHum }) {
  const { colors, platform } = useShell();
  if (ask.place !== "strip") return null;
  const ended = ask.state.kind === "closed";
  const text = askRestoreText(ask.state);
  return (
    <Press
      label={ended ? t("mobile.ask.dismissEnded", { message: text }) : text}
      onPress={ended ? ask.session.end : ask.session.restore}
      style={[
        styles.strip,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: ended ? colors.surfaceSubtle : colors.tabCurrentBg,
        },
      ]}
    >
      <AskIcon
        name="ask"
        size={18}
        color={ended ? colors.textSecondary : colors.tabCurrentFg}
      />
      <HumText
        type="body"
        color={ended ? colors.textPrimary : colors.tabCurrentFg}
        style={styles.fill}
      >
        {text}
      </HumText>
      {ended ? (
        <Icon name="close" size={16} color={colors.textSecondary} />
      ) : null}
    </Press>
  );
}

/**
 * The conversation's sheet. Draw it once, inside whatever covers the screen: a
 * work order page is a Modal, so there it goes inside that page.
 */
export function AskHumPanel({
  ask,
  ...props
}: {
  ask: AskHum;
  /** What the page shown is about. */
  here: AskScope;
  timeZone: string;
  /** Whether this phone holds the job, so its page can open. */
  hasOrder: (id: string) => boolean;
  onOpenOrder: (id: string) => void;
  /** Opens the normal create form, filled in; nothing is saved until then. */
  onReviewDraft: (review: AskReview) => void;
}) {
  return ask.place === "sheet" ? <AskSheet ask={ask} {...props} /> : null;
}

function AskSheet({
  ask,
  here,
  timeZone,
  hasOrder,
  onOpenOrder,
  onReviewDraft,
}: Parameters<typeof AskHumPanel>[0]) {
  const { colors } = useShell();
  const { session, state } = ask;
  const sheet = useRef<DetentSheetHandle>(null);
  const input = useRef<TextInputInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const ending = useRef(false);
  const ready = state.kind === "ready" ? state : null;
  const turns = ready?.turns ?? [];
  const switchTo = askSwitchText(state, here);

  const startAt = (scope: AskScope) => {
    ask.setTyped("");
    session.start(scope);
  };
  const send = (question: string) => {
    if (session.ask(question)) ask.setTyped("");
  };
  const pick = (starter: AskStarter) => {
    if (!starter.fills) {
      session.ask(starter.question);
      return;
    }
    ask.setTyped(starter.question);
    input.current?.focus();
  };
  const follow = async (id: string) => {
    if (await session.follow(id)) onOpenOrder(id);
  };
  const review = async (index: number) => {
    const reviewed = await session.review(index);
    if (reviewed) onReviewDraft(reviewed);
  };

  const starters = ready ? askStarters(ready.scope, ask.mayDraft) : [];
  const unasked = starters.filter(
    ({ question }) => !turns.some((turn) => turn.question === question),
  );

  return (
    <DetentSheet
      ref={sheet}
      // Each new answer opens it in full; the grabber shrinks it again.
      full={turns.length > 0}
      onClose={() => {
        if (ending.current) session.end();
        else session.leave();
      }}
    >
      <SheetInsets top={0}>
        <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
          <AskHeader
            scope={ready ? askScopeText(ready.scope, ready.names) : null}
            onNew={
              ready && turns.length > 0 ? () => startAt(ready.scope) : null
            }
            onMinimize={
              turns.length > 0 ? () => sheet.current?.dismiss() : null
            }
            onEnd={() => {
              ending.current = true;
              sheet.current?.dismiss();
            }}
          />
          <PinnedBarScope
            bar={
              state.kind === "closed" ? null : (
                <PinnedActionBar>
                  <Composer
                    input={input}
                    typed={ask.typed}
                    ready={ready !== null}
                    onType={ask.setTyped}
                    onSend={send}
                  />
                </PinnedActionBar>
              )
            }
          >
            {(clearance) => (
              <SheetScrollView
                ref={scroll}
                style={styles.fill}
                obscured={clearance}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={[
                  styles.body,
                  { paddingBottom: (clearance ?? 0) + spacing.lg },
                ]}
              >
                {state.kind === "checking" ? (
                  <SkeletonBars
                    shape="lines"
                    label={t("mobile.ask.checking")}
                  />
                ) : null}
                {state.kind === "unverified" ? (
                  <Message
                    text={askCopy.unverified}
                    action={t("mobile.ask.tryAgain")}
                    onPress={session.recheck}
                  />
                ) : null}
                {state.kind === "closed" && state.ended !== null ? (
                  <Message
                    text={askCopy.ended[state.ended]}
                    action={
                      state.ended === "changed" || state.ended === "no_access"
                        ? t("mobile.ask.startHere")
                        : null
                    }
                    onPress={() => startAt(here)}
                  />
                ) : null}
                {switchTo ? (
                  <TextButton
                    label={switchTo}
                    align="start"
                    onPress={() => startAt(here)}
                  />
                ) : null}
                {ready && turns.length === 0 ? (
                  <Welcome starters={starters} onPick={pick} />
                ) : null}
                {ready && turns.length > 0 ? (
                  <Thread
                    state={ready}
                    timeZone={timeZone}
                    scroll={scroll}
                    hasOrder={hasOrder}
                    onOpen={(id) => void follow(id)}
                    onReview={(index) => void review(index)}
                    onReject={session.reject}
                  />
                ) : null}
                {turns.length > 0 && unasked.length > 0 ? (
                  <View style={styles.chips}>
                    {unasked.map((starter) => (
                      <Chip
                        key={starter.question}
                        label={starter.label}
                        onPress={() => pick(starter)}
                      />
                    ))}
                  </View>
                ) : null}
              </SheetScrollView>
            )}
          </PinnedBarScope>
        </View>
      </SheetInsets>
    </DetentSheet>
  );
}

function AskHeader({
  scope,
  onNew,
  onMinimize,
  onEnd,
}: {
  scope: string | null;
  onNew: (() => void) | null;
  onMinimize: (() => void) | null;
  onEnd: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const target = touchTarget[platform].size;
  const button = [styles.iconButton, { width: target, height: target }];
  const large = fontScale >= largeTextScale;
  return (
    <View
      style={[
        styles.header,
        large && styles.headerLarge,
        { borderBottomColor: colors.hairline },
      ]}
    >
      <View style={large ? styles.titleLarge : styles.fill}>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {AI_FEATURES.ask_hum.label}
        </HumText>
        {scope ? (
          <HumText
            type="body"
            color={colors.textSecondary}
            lines={{ normal: 2, large: "wrap" }}
          >
            {scope}
          </HumText>
        ) : null}
      </View>
      {onNew ? (
        <Press label={t("mobile.ask.new")} onPress={onNew} style={button}>
          <AskIcon name="new" color={colors.textPrimary} />
        </Press>
      ) : null}
      {onMinimize ? (
        <Press
          label={t("mobile.ask.minimize")}
          onPress={onMinimize}
          style={button}
        >
          <Icon name="chevron-down" size={22} color={colors.textPrimary} />
        </Press>
      ) : null}
      <SheetDismiss
        cancel={t("mobile.ask.close")}
        close={t("mobile.ask.close")}
        onPress={onEnd}
      />
    </View>
  );
}

function Message({
  text,
  action,
  onPress,
}: {
  text: string;
  action: string | null;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.group}>
      <View accessibilityLiveRegion="polite">
        <HumText type="body-large" color={colors.textPrimary}>
          {text}
        </HumText>
      </View>
      {action ? (
        <PrimaryButton tone="secondary" label={action} onPress={onPress} />
      ) : null}
    </View>
  );
}

function Welcome({
  starters,
  onPick,
}: {
  starters: readonly AskStarter[];
  onPick: (starter: AskStarter) => void;
}) {
  const { colors, platform } = useShell();
  return (
    <View style={styles.group}>
      <HumText type="title-section" color={colors.textPrimary}>
        {t("mobile.ask.welcome")}
      </HumText>
      <View>
        {starters.map((starter) => (
          <Press
            key={starter.question}
            label={starter.label}
            onPress={() => onPick(starter)}
            style={[
              styles.row,
              {
                minHeight: touchTarget[platform].size,
                borderBottomColor: colors.hairline,
              },
            ]}
          >
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {starter.label}
            </HumText>
            <Icon name="chevron-right" size={16} color={colors.textSecondary} />
          </Press>
        ))}
      </View>
      {starters.some(({ fills }) => fills) ? (
        <HumText type="meta" color={colors.textSecondary}>
          {askCopy.draftHelp}
        </HumText>
      ) : null}
    </View>
  );
}

function Chip({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.chip,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: colors.surface,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <HumText type="body" color={colors.textPrimary}>
        {label}
      </HumText>
    </Press>
  );
}

function Thread({
  state,
  timeZone,
  scroll,
  hasOrder,
  onOpen,
  onReview,
  onReject,
}: {
  state: Extract<AskState, { kind: "ready" }>;
  timeZone: string;
  scroll: RefObject<ScrollViewInstance | null>;
  hasOrder: (id: string) => boolean;
  onOpen: (id: string) => void;
  onReview: (index: number) => void;
  onReject: (index: number) => void;
}) {
  const { colors, reduceMotion } = useShell();
  const { turns, as_of } = state;
  const placed = useRef(false);
  const last = turns.at(-1);
  const said = last ? askAnswerText(last.answer, as_of, timeZone) : null;
  useEffect(() => {
    if (said) AccessibilityInfo.announceForAccessibility(spokenText(said));
  }, [said]);
  return (
    <>
      {turns.length === MAX_ASK_QUESTIONS ? (
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.ask.limit", { count: MAX_ASK_QUESTIONS })}
        </HumText>
      ) : null}
      {turns.map(({ question, answer }, index) => (
        <View
          key={`${index}:${question}`}
          style={styles.group}
          onLayout={
            index === turns.length - 1
              ? (e) => {
                  if (placed.current) return;
                  placed.current = true;
                  if (index === 0) return;
                  scroll.current?.scrollTo({
                    y: e.nativeEvent.layout.y,
                    animated: !reduceMotion,
                  });
                }
              : undefined
          }
        >
          <View
            style={[styles.bubble, { backgroundColor: colors.tabCurrentBg }]}
          >
            <HumText
              type="body-large"
              color={colors.textPrimary}
              accessibilityLabel={spokenText(
                t("mobile.ask.youAsked", { question }),
              )}
            >
              {question}
            </HumText>
          </View>
          <HumText type="body-large" color={colors.textPrimary}>
            {askAnswerText(answer, as_of, timeZone)}
          </HumText>
          <AnswerDetail
            answer={answer}
            hasOrder={hasOrder}
            onOpen={onOpen}
            onReview={() => onReview(index)}
            onReject={() => onReject(index)}
          />
        </View>
      ))}
    </>
  );
}

function AnswerDetail({
  answer,
  hasOrder,
  onOpen,
  onReview,
  onReject,
}: {
  answer: AskAnswer;
  hasOrder: (id: string) => boolean;
  onOpen: (id: string) => void;
  onReview: () => void;
  onReject: () => void;
}) {
  const { colors } = useShell();
  const [all, setAll] = useState(false);
  if (answer.kind === "draft")
    return (
      <View
        style={[
          styles.draft,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        <HumText type="title-section" color={colors.textPrimary}>
          {answer.draft.title}
        </HumText>
        <PrimaryButton
          tone="secondary"
          label={t("mobile.ask.review")}
          onPress={onReview}
        />
        <TextButton label={t("mobile.ask.reject")} onPress={onReject} />
      </View>
    );
  if (answer.kind !== "jobs" || answer.orders.length === 0) return null;
  const shown = all ? answer.orders : answer.orders.slice(0, ASK_ROWS);
  return (
    <View>
      {shown.map((order) => (
        <JobRow
          key={order.id}
          order={order}
          onOpen={hasOrder(order.id) ? () => onOpen(order.id) : null}
        />
      ))}
      {answer.orders.length > ASK_ROWS ? (
        <TextButton
          align="start"
          label={
            all
              ? t("mobile.ask.showFewer")
              : t("mobile.ask.showAll", { count: answer.orders.length })
          }
          onPress={() => setAll(!all)}
        />
      ) : null}
    </View>
  );
}

function JobRow({
  order,
  onOpen,
}: {
  order: BacklogOrder;
  onOpen: (() => void) | null;
}) {
  const { colors, platform } = useShell();
  const facts = backlogOrderFacts(order).join(" · ");
  const row = [
    styles.row,
    {
      minHeight: touchTarget[platform].size,
      borderBottomColor: colors.hairline,
    },
  ];
  const words = (
    <View style={styles.fill}>
      <HumText type="body-large" color={colors.textPrimary}>
        {order.title}
      </HumText>
      {order.code ? (
        <HumText type="meta" mono color={colors.focus}>
          {order.code}
        </HumText>
      ) : null}
      <HumText type="meta" color={colors.textSecondary}>
        {facts}
      </HumText>
      {onOpen ? null : (
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.ask.notOnPhone")}
        </HumText>
      )}
    </View>
  );
  if (!onOpen) return <View style={row}>{words}</View>;
  return (
    <Press
      label={[order.title, order.code, facts].filter(Boolean).join(" · ")}
      hint={t("mobile.ask.openHint")}
      onPress={onOpen}
      style={row}
    >
      {words}
      <Icon name="chevron-right" size={16} color={colors.textSecondary} />
    </Press>
  );
}

function Composer({
  input,
  typed,
  ready,
  onType,
  onSend,
}: {
  input: RefObject<TextInputInstance | null>;
  typed: string;
  ready: boolean;
  onType: (text: string) => void;
  onSend: (question: string) => void;
}) {
  const { colors, platform } = useShell();
  const [focused, setFocused] = useState(false);
  const look = inputLook(colors, "default");
  const target = touchTarget[platform].size;
  const sends = ready && typed.trim() !== "";
  return (
    <View
      style={[
        styles.composer,
        {
          backgroundColor: look.backgroundColor,
          borderColor: focused ? colors.focus : look.borderColor,
        },
      ]}
    >
      <TextInput
        ref={input}
        accessibilityLabel={spokenText(t("mobile.ask.question"))}
        placeholder={t("mobile.ask.placeholder")}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.focus}
        maxLength={MAX_ASK_QUESTION_LENGTH}
        multiline
        returnKeyType="send"
        submitBehavior="submit"
        value={typed}
        onChangeText={onType}
        onSubmitEditing={() => {
          if (sends) onSend(typed);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.input, { minHeight: target, color: colors.textPrimary }]}
      />
      <Press
        label={t("mobile.ask.send")}
        onPress={sends ? () => onSend(typed) : undefined}
        style={[
          styles.iconButton,
          {
            width: target,
            height: target,
            borderRadius: radius.md,
            backgroundColor: colors.ctaPrimaryBg,
            opacity: sends ? 1 : disabledOpacity,
          },
        ]}
      >
        <AskIcon name="send" color={colors.ctaPrimaryFg} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  trigger: {
    height: askTriggerSize,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.unit,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  triggerCompact: { width: askTriggerSize },
  triggerWide: { paddingHorizontal: spacing.sm },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: screenMargin,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.action,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: screenMargin,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLarge: { flexWrap: "wrap" },
  titleLarge: { width: "100%" },
  iconButton: { alignItems: "center", justifyContent: "center" },
  body: {
    gap: spacing.xl,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  group: { gap: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    justifyContent: "center",
    maxWidth: "100%",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.action,
  },
  bubble: {
    alignSelf: "flex-end",
    maxWidth: "85%",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.action,
  },
  draft: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.action,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    padding: spacing.unit,
    borderWidth: 1,
    borderRadius: radius.action,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    fontSize: 16,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    textAlignVertical: "center",
  },
});
