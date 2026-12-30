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
  creditedWords,
  type FirstWeekQuestion,
  type FirstWeekStep,
  type FirstWeekSuggestion,
  MAX_ASK_QUESTION_LENGTH,
  MAX_ASK_QUESTIONS,
  type Role,
  spokenText,
} from "@hum/session";
import { nativeFontFamilies, radius, spacing } from "@hum/tokens";
import {
  Children,
  Fragment,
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
  findNodeHandle,
  type HostInstance,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { fieldBox, inputLineHeight } from "../auth/look.ts";
import { TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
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
import { PanelRow } from "../work-orders/blocks";
import { askApi } from "./api.ts";
import type { AskedChart } from "./chart-scope.ts";
import { chartSource } from "./chart-source.ts";
import { AskIcon } from "./icons";
import {
  ASK_ROWS,
  type AskPlace,
  type AskReview,
  type AskSession,
  type AskStarter,
  askCites,
  askReaderOf,
  askRestoreText,
  askSession,
  askStarters,
  askSwitchText,
  askTriggerCompact,
  askTriggerSize,
  CITED_WAIT_MS,
} from "./session.ts";

/** One signed-in person's conversation, for the button, the strip and the sheet. */
export interface AskHum {
  /** Changes with the account, the site or the roles held there. */
  reader: string;
  session: AskSession;
  state: AskState;
  place: AskPlace;
  mayDraft: boolean;
  /** It is the first week's, and nothing is asked until Hum can be reached. */
  needsConnection: boolean;
  typed: string;
  setTyped: (text: string) => void;
  /**
   * A new conversation about one chart, which ends once the person can't open
   * that chart. `title` is their own name for its pin, if they gave one.
   */
  startChart: (asked: AskedChart, title: string | null) => void;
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
  syncedAt,
  online,
  onSignedOut,
}: {
  server: string;
  token: string;
  personId: string;
  siteId: string | null;
  held: readonly Role[];
  /** Changes when the session is read again: access is then checked again. */
  refreshed: unknown;
  /** Changes with every successful sync, even one that reads the same session. */
  syncedAt: number | null;
  online: boolean;
  onSignedOut: (error: "signed_out" | "session_ended") => void;
}): AskHum | null {
  const signedOut = useRef(onSignedOut);
  useEffect(() => {
    signedOut.current = onSignedOut;
  });
  const api = useMemo(() => askApi(server, token), [server, token]);
  const reachable = useRef(online);
  useLayoutEffect(() => {
    reachable.current = online;
  }, [online]);
  const session = useMemo(() => {
    const made = askSession({
      ask: async (site, request) =>
        !reachable.current && made.forFirstWeek()
          ? { state: "unverified" }
          : api.ask(site, request),
      onSignedOut: (error) => signedOut.current(error),
    });
    return made;
  }, [api]);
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
  const wasOnline = useRef(online);
  useEffect(() => {
    if (wasOnline.current === online) return;
    wasOnline.current = online;
    session.recheck();
  }, [online, session]);
  const synced = useRef(syncedAt);
  useEffect(() => {
    if (synced.current === syncedAt) return;
    synced.current = syncedAt;
    session.synced();
  }, [syncedAt, session]);
  useEffect(() => {
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") session.recheck();
      else session.cover();
    });
    return () => foreground.remove();
  }, [session]);

  const [draft, setDraft] = useState<{ key: string | null; text: string }>({
    key,
    text: "",
  });
  if (key === null || siteId === null) return null;
  const state = session.readFor(key);
  return {
    reader: key,
    session,
    state,
    place: session.placeOf(state),
    mayDraft: held.some((role) => can(role, "planWorkOrders")),
    needsConnection: !online && session.forFirstWeek(),
    typed: draft.key === key && state.kind !== "closed" ? draft.text : "",
    setTyped: (text) => setDraft({ key, text }),
    startChart: (asked, title) =>
      session.start(asked.scope, chartSource(api.charts(siteId), asked, title)),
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
 * another, or the record left this phone. Pages can share a scope, so `screen`
 * names the one shown.
 */
export function useAskPage(
  ask: AskHum | null,
  here: AskScope,
  screen: string,
): void {
  const page = JSON.stringify([screen, here]);
  const session = ask?.session;
  useLayoutEffect(() => session?.pageIs(here));
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    if (ask?.place === "sheet") ask.session.leave();
  });
}

/** The cited job this phone is still getting, or that hasn't come in time. */
export interface CitedWait {
  id: string;
  late: boolean;
}

/**
 * Opens a cited job after a live check. One this phone lacks is synced first,
 * and opens when it arrives, unless the sheet or its conversation has gone.
 */
export function useCitedJob({
  session,
  state,
  hasOrder,
  onFetchOrder,
  onOpenOrder,
}: {
  session: Pick<AskSession, "cites" | "follow">;
  state: AskState;
  hasOrder: (id: string) => boolean;
  onFetchOrder: () => void;
  onOpenOrder: (id: string) => void;
}): {
  waiting: CitedWait | null;
  open: (id: string) => Promise<void>;
  drop: () => void;
} {
  const [waiting, setWaiting] = useState<CitedWait | null>(null);
  const asked = useRef(0);
  const checking = useRef(false);
  // The check takes the answers away and brings them back, so the job arrives
  // again while it runs.
  const follow = async (id: string) => {
    if (checking.current) return;
    checking.current = true;
    const cited = await session.follow(id);
    checking.current = false;
    if (!cited) return;
    drop();
    onOpenOrder(id);
  };
  const latest = useRef(follow);
  useEffect(() => {
    latest.current = follow;
  });
  useEffect(
    () => () => {
      asked.current += 1;
    },
    [],
  );
  const drop = () => {
    asked.current += 1;
    setWaiting(null);
  };
  const open = async (id: string) => {
    drop();
    if (hasOrder(id)) return follow(id);
    const mine = asked.current;
    setWaiting({ id, late: false });
    const cited = await session.cites(id);
    if (mine !== asked.current) return;
    if (cited) onFetchOrder();
    else setWaiting(null);
  };

  const wanted = waiting && !waiting.late ? waiting.id : null;
  const arrived =
    wanted !== null && askCites(state, wanted) && hasOrder(wanted);
  useEffect(() => {
    if (wanted !== null && arrived) void latest.current(wanted);
  }, [wanted, arrived]);
  useEffect(() => {
    if (wanted === null) return;
    const timer = setTimeout(
      () => setWaiting({ id: wanted, late: true }),
      CITED_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [wanted]);
  return { waiting, open, drop };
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
        // Words typed before a first question wait for the next opening.
        if (ask.state.kind === "closed" && !ask.session.unasked())
          ask.setTyped("");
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
  const { colors, platform, type } = useShell();
  if (ask.place !== "strip") return null;
  const ended = ask.state.kind === "closed";
  const text = askRestoreText(ask.state);
  const color = ended ? colors.textPrimary : colors.link;
  return (
    <Press
      label={ended ? t("mobile.ask.dismissEnded", { message: text }) : text}
      onPress={ended ? ask.session.end : ask.session.restore}
      style={[
        styles.strip,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: ended ? colors.surfaceElevated : colors.focusBg,
        },
      ]}
    >
      <AskIcon
        name="ask"
        size={18}
        color={ended ? colors.textSecondary : color}
      />
      <HumText type="body" text={type.status} color={color} style={styles.fill}>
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
  /** What a conversation about this page leaves out, when it covers less. */
  note?: string | null;
  /** What the chart this conversation started from is, in place of `note`. */
  chartNote?: string | null;
  /** The first week's next step, which its suggested questions fit. */
  step?: FirstWeekStep | null;
  onOpenSource?: (source: FirstWeekSuggestion["sources"][number]) => void;
  timeZone: string;
  /** Whether this phone holds the job, so its page can open. */
  hasOrder: (id: string) => boolean;
  /** Syncs now, to bring a cited job this phone lacks. */
  onFetchOrder: () => void;
  onOpenOrder: (id: string) => void;
  /** Opens the normal create form, filled in; nothing is saved until then. */
  onReviewDraft: (review: AskReview) => void;
}) {
  return ask.place === "sheet" ? <AskSheet ask={ask} {...props} /> : null;
}

function AskSheet({
  ask,
  here,
  note = null,
  chartNote = null,
  step = null,
  onOpenSource,
  timeZone,
  hasOrder,
  onFetchOrder,
  onOpenOrder,
  onReviewDraft,
}: Parameters<typeof AskHumPanel>[0]) {
  const { colors, type } = useShell();
  const { session, state } = ask;
  const sheet = useRef<DetentSheetHandle>(null);
  // The sheet stands over the page it was asked from, and either may be a
  // window: what opens next takes its place only once it has gone.
  const leaveFor = (open: () => void) => sheet.current?.dismiss(open);
  const cited = useCitedJob({
    session,
    state,
    hasOrder,
    onFetchOrder,
    onOpenOrder: (id) => leaveFor(() => onOpenOrder(id)),
  });
  const input = useRef<TextInputInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const title = useRef<HostInstance>(null);
  const ending = useRef(false);
  const ready = state.kind === "ready" ? state : null;
  const turns = ready?.turns ?? [];
  const switchTo = askSwitchText(state, here);
  const about = chartNote ?? (switchTo === null ? note : null);

  // A message's button goes once it is pressed; the title stays.
  const toTitle = () => {
    const node = findNodeHandle(title.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };
  const startHere = () => {
    cited.drop();
    ask.setTyped("");
    session.start(here);
  };
  const startOver = () => {
    cited.drop();
    ask.setTyped("");
    session.startOver();
  };
  const send = (question: string) => {
    if (!session.ask(question)) return;
    cited.drop();
    ask.setTyped("");
  };
  const pick = (starter: AskStarter) => {
    if (!starter.fills) {
      if (session.ask(starter.question)) cited.drop();
      return;
    }
    ask.setTyped(starter.question);
    input.current?.focus();
  };
  const review = async (index: number) => {
    cited.drop();
    const reviewed = await session.review(index);
    if (reviewed) leaveFor(() => onReviewDraft(reviewed));
  };

  const starters = ready ? askStarters(ready.scope, ask.mayDraft, step) : [];
  const unasked = starters.filter(
    ({ question }) => !turns.some((turn) => turn.question === question),
  );

  return (
    <DetentSheet
      ref={sheet}
      // Each new answer opens it in full; the grabber shrinks it again.
      full={turns.length > 0}
      background={colors.surface}
      onClose={() => {
        if (ending.current) session.end();
        else session.leave();
      }}
    >
      <SheetInsets top={0}>
        <View style={[styles.fill, { backgroundColor: colors.surface }]}>
          <AskHeader
            title={title}
            scope={ready ? askScopeText(ready.scope, ready.names) : null}
            onNew={turns.length > 0 ? startOver : null}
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
                    firstWeek={(ready?.scope ?? here).source === "first_week"}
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
                    text={
                      ask.needsConnection
                        ? t("mobile.ask.needsConnection")
                        : askCopy.unverified
                    }
                    action={
                      ask.needsConnection ? null : t("mobile.ask.tryAgain")
                    }
                    onPress={() => {
                      toTitle();
                      session.recheck();
                    }}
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
                    onPress={() => {
                      toTitle();
                      startHere();
                    }}
                  />
                ) : null}
                {about && ready ? (
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                  >
                    {about}
                  </HumText>
                ) : null}
                {switchTo ? (
                  <TextButton
                    label={switchTo}
                    align="start"
                    onPress={startHere}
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
                    waiting={cited.waiting}
                    onOpen={async (id, source) => {
                      if (!source) return cited.open(id);
                      const { kind, code } = source;
                      if (onOpenSource && (await session.follow(id, kind))) {
                        leaveFor(() =>
                          onOpenSource({
                            id,
                            kind: kind === "pms_off" ? "pm" : "asset",
                            code,
                          }),
                        );
                      }
                    }}
                    onReview={(index) => void review(index)}
                    onReject={session.reject}
                  />
                ) : null}
                {turns.length > 0 && unasked.length > 0 ? (
                  <View style={styles.chips}>
                    {unasked.map((starter) => (
                      <ActionButton
                        key={starter.question}
                        label={starter.label}
                        tone="secondary"
                        size="list"
                        style={styles.chip}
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
  title,
  scope,
  onNew,
  onMinimize,
  onEnd,
}: {
  title: RefObject<HostInstance | null>;
  scope: string | null;
  onNew: (() => void) | null;
  onMinimize: (() => void) | null;
  onEnd: () => void;
}) {
  const { colors, platform, fontScale, type } = useShell();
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
          ref={title}
          type="title-section"
          text={type.barButton}
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {AI_FEATURES.ask_hum.label}
        </HumText>
        {scope ? (
          <HumText
            type="body"
            text={{ ...type.rowMeta, lineHeight: type.status.lineHeight }}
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
  const { colors, type } = useShell();
  return (
    <View style={styles.group}>
      <View accessibilityLiveRegion="polite">
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {text}
        </HumText>
      </View>
      {action ? (
        <ActionButton
          tone="secondary"
          size="list"
          label={action}
          onPress={onPress}
        />
      ) : null}
    </View>
  );
}

/** Rows with a line between them and above and below, and no box round them. */
function Rows({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  const line = (
    <View style={[styles.line, { backgroundColor: colors.hairline }]} />
  );
  return (
    <View style={styles.rows}>
      {line}
      {Children.toArray(children).map((row, i) => (
        <Fragment key={i}>
          {row}
          {line}
        </Fragment>
      ))}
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
  const { colors, type } = useShell();
  return (
    <View style={styles.group}>
      <HumText
        type="title-section"
        text={{ ...type.barButton, fontSize: 18, lineHeight: 24 }}
        color={colors.textPrimary}
      >
        {t("mobile.ask.welcome")}
      </HumText>
      <Rows>
        {starters.map((starter) => (
          <PanelRow
            key={starter.question}
            label={starter.label}
            onPress={() => onPick(starter)}
          >
            <HumText
              type="body-large"
              text={{ ...type.fact, fontWeight: "500" }}
              color={colors.textPrimary}
              style={styles.fill}
            >
              {starter.label}
            </HumText>
            <Icon name="chevron-right" size={16} color={colors.textSecondary} />
          </PanelRow>
        ))}
      </Rows>
      {starters.some(({ fills }) => fills) ? (
        <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
          {askCopy.draftHelp}
        </HumText>
      ) : null}
    </View>
  );
}

type OpenCitation = (
  id: string,
  source?: { kind: FirstWeekQuestion; code: string },
) => void;

function Thread({
  state,
  timeZone,
  scroll,
  waiting,
  onOpen,
  onReview,
  onReject,
}: {
  state: Extract<AskState, { kind: "ready" }>;
  timeZone: string;
  scroll: RefObject<ScrollViewInstance | null>;
  waiting: CitedWait | null;
  onOpen: OpenCitation;
  onReview: (index: number) => void;
  onReject: (index: number) => void;
}) {
  const { colors, reduceMotion, type } = useShell();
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
        <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
          {t("mobile.ask.limit", { count: MAX_ASK_QUESTIONS })}
        </HumText>
      ) : null}
      {turns.map(({ question, answer }, index) => (
        <View
          key={`${index}:${question}`}
          style={styles.turn}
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
          <View style={[styles.asked, { backgroundColor: colors.focusBg }]}>
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textPrimary}
              accessibilityLabel={spokenText(
                t("mobile.ask.youAsked", { question }),
              )}
            >
              {question}
            </HumText>
          </View>
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textPrimary}
          >
            {askAnswerText(answer, as_of, timeZone)}
          </HumText>
          <AnswerDetail
            answer={answer}
            waiting={waiting}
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
  waiting,
  onOpen,
  onReview,
  onReject,
}: {
  answer: AskAnswer;
  waiting: CitedWait | null;
  onOpen: OpenCitation;
  onReview: () => void;
  onReject: () => void;
}) {
  const { colors, type } = useShell();
  const [all, setAll] = useState(false);
  if (answer.kind === "draft")
    return (
      <View style={[styles.draft, { borderColor: colors.hairline }]}>
        <HumText
          type="title-section"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {answer.draft.title}
        </HumText>
        <ActionButton
          tone="secondary"
          size="list"
          label={t("mobile.ask.review")}
          onPress={onReview}
        />
        <TextButton
          label={t("mobile.ask.reject")}
          align="stretch"
          onPress={onReject}
        />
      </View>
    );
  if (answer.kind !== "jobs" && !("records" in answer)) return null;
  const records = answer.kind === "jobs" ? answer.orders : answer.records;
  if (records.length === 0) return null;
  const limit = all ? records.length : ASK_ROWS;
  return (
    <View>
      <Rows>
        {answer.kind === "jobs"
          ? answer.orders
              .slice(0, limit)
              .map((order) => (
                <JobRow
                  key={order.id}
                  order={order}
                  waiting={waiting?.id === order.id ? waiting : null}
                  onOpen={() => onOpen(order.id)}
                />
              ))
          : answer.records
              .slice(0, limit)
              .map(({ id, code, name }) => (
                <TextButton
                  key={id}
                  align="start"
                  label={[code, name].filter(Boolean).join(" · ")}
                  onPress={() =>
                    onOpen(id, { kind: answer.kind, code: code ?? name })
                  }
                />
              ))}
      </Rows>
      {records.length > ASK_ROWS ? (
        <TextButton
          align="start"
          label={
            all
              ? t("mobile.ask.showFewer")
              : t("mobile.ask.showAll", { count: records.length })
          }
          onPress={() => setAll(!all)}
        />
      ) : null}
    </View>
  );
}

function JobRow({
  order,
  waiting,
  onOpen,
}: {
  order: BacklogOrder;
  waiting: CitedWait | null;
  onOpen: () => void;
}) {
  const { colors, type } = useShell();
  const facts = backlogOrderFacts(order).join(" · ");
  const note = waiting
    ? t(waiting.late ? "mobile.ask.jobLate" : "mobile.ask.gettingJob")
    : null;
  useEffect(() => {
    if (note) AccessibilityInfo.announceForAccessibility(spokenText(note));
  }, [note]);
  const quiet = {
    type: "meta" as const,
    text: type.rowMeta,
    color: colors.textSecondary,
  };
  return (
    <PanelRow
      label={[
        creditedWords(order.title, order.title_by),
        order.code,
        facts,
        note,
      ]
        .filter(Boolean)
        .join(" · ")}
      hint={t("mobile.ask.openHint")}
      onPress={onOpen}
    >
      <View style={styles.fill}>
        <HumText
          type="body-large"
          text={type.checkTitle}
          color={colors.textPrimary}
        >
          {order.title}
        </HumText>
        <WordsBy by={order.title_by} />
        <HumText {...quiet}>
          {order.code ? (
            <HumText {...quiet} text={{ ...type.rowMeta, fontSize: 13 }} mono>
              {order.code}
            </HumText>
          ) : null}
          {order.code ? ` · ${facts}` : facts}
        </HumText>
        {note ? <HumText {...quiet}>{note}</HumText> : null}
      </View>
      <Icon name="chevron-right" size={16} color={colors.textSecondary} />
    </PanelRow>
  );
}

function Composer({
  firstWeek,
  input,
  typed,
  ready,
  onType,
  onSend,
}: {
  firstWeek: boolean;
  input: RefObject<TextInputInstance | null>;
  typed: string;
  ready: boolean;
  onType: (text: string) => void;
  onSend: (question: string) => void;
}) {
  const { colors, platform, type } = useShell();
  const [focused, setFocused] = useState(false);
  const target = touchTarget[platform].size;
  const sends = ready && typed.trim() !== "";
  const box = fieldBox(colors, platform, { focused });
  return (
    <View
      style={[
        styles.composer,
        box,
        // Less its outline, so the thicker one in use moves nothing.
        { padding: spacing.unit + 1 - box.borderWidth },
      ]}
    >
      <TextInput
        ref={input}
        accessibilityLabel={spokenText(t("mobile.ask.question"))}
        placeholder={
          firstWeek ? t("mobile.ask.question") : t("mobile.ask.placeholder")
        }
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
        style={[
          styles.input,
          {
            minHeight: target,
            paddingVertical: (target - type.fact.lineHeight) / 2,
            fontFamily: nativeFontFamilies.sans,
            fontSize: type.fact.fontSize,
            lineHeight: inputLineHeight({ platform, wraps: true }),
            color: colors.textPrimary,
          },
        ]}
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
            backgroundColor: sends
              ? colors.ctaPrimaryBg
              : colors.surfaceElevated,
          },
        ]}
      >
        <AskIcon
          name="send"
          color={sends ? colors.ctaPrimaryFg : colors.textSecondary}
        />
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
    borderBottomWidth: 1,
  },
  headerLarge: { flexWrap: "wrap" },
  titleLarge: { width: "100%" },
  iconButton: { alignItems: "center", justifyContent: "center" },
  body: {
    gap: spacing["2xl"],
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  group: { gap: spacing.md },
  // A pressed row's fill reaches the sheet's edges; its lines keep the margins.
  rows: { marginHorizontal: -screenMargin },
  line: { height: 1, marginHorizontal: screenMargin },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { maxWidth: "100%" },
  turn: { gap: spacing.lg },
  asked: {
    alignSelf: "flex-end",
    maxWidth: "85%",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.action,
  },
  draft: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderWidth: 1,
    borderRadius: radius.action,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    paddingHorizontal: spacing.sm,
    textAlignVertical: "center",
  },
});
