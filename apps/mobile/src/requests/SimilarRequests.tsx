import {
  createMatchLookup,
  createSimilarRequests,
  type MatchAnswer,
  type MatchLookup,
  type RequestForm,
  type RequestMatch,
  type SimilarView,
  type SiteRequest,
  siteDayTime,
  similarRequestsCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  Keyboard,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import type { Answer } from "../auth/api.ts";
import { TextButton } from "../auth/ui";
import { FullScreenTask, Screen, useBottomInset } from "../shell/frame";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { NoConnectionBanner, ScreenBar } from "../sites/ui";
import { ListRow, Panel } from "../work-orders/blocks";
import { RequestStateLine } from "./MyRequests";
import { type PhotoSource, RequestPhotos } from "./RequestPhotos";

/** What a staff member's report needs to find and show requests like it (#1693). */
export interface SimilarAccess {
  matches: (
    description: string,
  ) => Promise<Answer<RequestMatch[], { error: string }>>;
  request: (id: string) => Promise<Answer<SiteRequest, { error: string }>>;
  content: PhotoSource;
  timeZone: string;
  online: boolean;
}

/** Every refusal is `gone`: the person is told nothing about why. */
const matchAnswer = <T,>(
  answer: Answer<T, { error: string }>,
): MatchAnswer<T> =>
  answer.kind === "ok"
    ? answer
    : { kind: answer.kind === "refused" ? "gone" : "failed" };

/** Whether open requests like the draft are found, for all that follows it. */
export interface DraftMatches {
  found: boolean;
  /** Looks again for the same words, as on return from what was opened. */
  again: () => void;
}

/**
 * Looks for requests like the draft while the person has access. The report
 * sheet stays open as access goes and comes back, so what is found belongs to
 * the stretch of access it was found in and counts for no other. The field's
 * hint, the link and its announcement all follow this one answer.
 */
export function useDraftMatches(
  access: SimilarAccess | undefined,
  description: string,
): DraftMatches {
  const { platform } = useShell();
  const allowed = access !== undefined;
  const online = access?.online ?? false;
  // A new one each time access starts.
  const stretch = useMemo(() => (allowed ? {} : null), [allowed]);
  const [foundIn, setFoundIn] = useState<object | null>(null);
  const found = stretch !== null && foundIn === stretch;
  const now = useRef({ access, description });
  now.current = { access, description };

  const lookup = useRef<MatchLookup | null>(null);
  useEffect(() => {
    if (!stretch) return;
    const made = createMatchLookup({
      ask: async (text) => {
        const answer = await now.current.access?.matches(text);
        return answer?.kind === "ok" ? answer.value : null;
      },
      show: (matches) => setFoundIn(matches.length > 0 ? stretch : null),
    });
    lookup.current = made;
    made.online(now.current.access?.online ?? false);
    made.typed(now.current.description);
    return () => {
      made.stop();
      lookup.current = null;
    };
  }, [stretch]);
  useEffect(() => lookup.current?.typed(description), [description]);
  useEffect(() => lookup.current?.online(online), [online]);
  // Android reads the link's live region; an iPhone has none.
  useEffect(() => {
    if (found && platform === "ios")
      AccessibilityInfo.announceForAccessibility(words.view);
  }, [found, platform]);
  return { found, again: () => lookup.current?.again() };
}

/**
 * The line under a staff member's `What's wrong?`: the usual help, or
 * `View similar requests` in its place once open requests like the draft are
 * found. What it opens covers the report sheet, which stays as it is beneath,
 * photos included (DESIGN.md, *Similar requests on a staff report*).
 */
export function SimilarHelp({
  access,
  place,
  description,
  disabled,
  matches,
  field,
  children,
}: {
  access: SimilarAccess;
  place: RequestForm["place"] | null;
  description: string;
  disabled: boolean;
  matches: DraftMatches;
  /** `What's wrong?`, where focus returns to when the link has gone. */
  field: RefObject<HostInstance | null>;
  /** The usual help. */
  children: ReactNode;
}) {
  const { platform } = useShell();
  const [view, setView] = useState<SimilarView<SiteRequest> | null>(null);
  const now = useRef({ access, description });
  now.current = { access, description };
  const { found } = matches;
  // An iPhone's page is kept as it was until its window has gone.
  const [leaving, setLeaving] = useState<SimilarView<SiteRequest> | null>(null);
  const page = view ?? leaving;
  const link = useRef<HostInstance>(null);
  // Asked for once, as the page goes: an answer that comes later moves nothing.
  const [returned, setReturned] = useState<object | null>(null);
  const linkShows = useRef(found);
  linkShows.current = found;
  useEffect(() => {
    if (!returned) return;
    const to = linkShows.current ? link.current : field.current;
    if (to) AccessibilityInfo.sendAccessibilityEvent(to, "focus");
  }, [returned, field]);
  const [similar] = useState(() =>
    createSimilarRequests<SiteRequest>({
      list: async () =>
        matchAnswer(
          await now.current.access.matches(now.current.description.trim()),
        ),
      read: async (id) => matchAnswer(await now.current.access.request(id)),
      show: setView,
    }),
  );
  return (
    <View style={[styles.line, { minHeight: touchTarget[platform].size }]}>
      {/* Both lines are always laid out, so the taller one sets the height. */}
      <View {...(found ? unseen : null)} style={[styles.one, found && off]}>
        {children}
      </View>
      {/* Only the link is announced: the help coming back is not news. */}
      <View accessibilityLiveRegion="polite" style={[styles.one, styles.over]}>
        <View
          key={found ? "link" : "room"}
          {...(found ? null : unseen)}
          style={!found && off}
        >
          <TextButton
            ref={link}
            label={words.view}
            align="start"
            disabled={disabled}
            onPress={() => {
              Keyboard.dismiss();
              similar.open();
            }}
          />
        </View>
      </View>
      {page ? (
        <SimilarTask
          view={page}
          visible={view !== null}
          onDismiss={() => {
            setLeaving(null);
            setReturned({});
          }}
          access={access}
          place={place}
          onRead={similar.read}
          onBack={similar.back}
          onRetry={similar.retry}
          onClose={() => {
            if (!view) return;
            // Android never says that a window has gone.
            if (platform === "ios") setLeaving(view);
            else setReturned({});
            similar.close();
            matches.again();
          }}
        />
      ) : null}
    </View>
  );
}

/** Laid out to hold its room, and nothing more. */
const unseen = {
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
  pointerEvents: "none",
} as const;
const off = { opacity: 0 };

function SimilarTask({
  view,
  visible,
  onDismiss,
  access,
  place,
  onRead,
  onBack,
  onRetry,
  onClose,
}: {
  view: SimilarView<SiteRequest>;
  visible: boolean;
  /** An iPhone's window has gone: focus moved before then is lost with it. */
  onDismiss: () => void;
  access: SimilarAccess;
  place: RequestForm["place"] | null;
  onRead: (id: string) => void;
  onBack: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { colors, type } = useShell();
  const bottom = useBottomInset();
  const { online, timeZone } = access;
  const list = view.at === "list";
  const leave = list ? onClose : onBack;
  // Loaded by itself once the connection is back, as every saved page is.
  const offline = view.load.kind === "failed" && !online;
  const waited = useRef(false);
  useEffect(() => {
    if (waited.current && online) onRetry();
    waited.current = offline;
  }, [offline, online, onRetry]);
  return (
    <FullScreenTask
      measured
      visible={visible}
      onDismiss={onDismiss}
      onRequestClose={leave}
    >
      <Screen
        accessibilityViewIsModal
        onAccessibilityEscape={leave}
        style={[styles.fill, { backgroundColor: colors.canvas }]}
      >
        <ScreenBar
          kind="sheet"
          title={list ? words.title : words.request}
          back={{ label: list ? words.report : words.title, onPress: leave }}
        />
        <ScrollView
          key={list ? "list" : view.id}
          contentContainerStyle={[
            styles.page,
            { paddingBottom: bottom + spacing.lg },
          ]}
        >
          {view.load.kind === "loading" ? (
            <SkeletonBars
              shape="lines"
              label={list ? words.loadingList : words.loadingRequest}
            />
          ) : view.load.kind === "failed" ? (
            online ? (
              <LoadFailedNote
                title={list ? words.listFailed : words.requestFailed}
                body={words.failedBody}
                action={{ label: words.tryAgain, onPress: onRetry }}
              />
            ) : (
              <NoConnectionBanner inset body={words.connect} />
            )
          ) : view.load.kind === "gone" ? (
            <View accessibilityLiveRegion="polite" style={styles.none}>
              <HumText type="body" color={colors.textPrimary}>
                {list ? words.none : words.unavailable}
              </HumText>
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
                {words.kept}
              </HumText>
            </View>
          ) : view.at === "list" ? (
            <Panel>
              {(view.load.value as readonly RequestMatch[]).map((match) => {
                const sent = words.sent(siteDayTime(match.sent_at, timeZone));
                return (
                  <ListRow
                    key={match.id}
                    title={match.description}
                    titleLines={2}
                    under={sent}
                    label={`${match.description}, ${sent}`}
                    onPress={() => onRead(match.id)}
                  />
                );
              })}
            </Panel>
          ) : (
            <OpenedRequest
              request={view.load.value as SiteRequest}
              access={access}
              place={place}
            />
          )}
        </ScrollView>
      </Screen>
    </FullScreenTask>
  );
}

/** What was reported, to compare with the draft: read only, for everyone. */
function OpenedRequest({
  request,
  access,
  place,
}: {
  request: SiteRequest;
  access: SimilarAccess;
  place: RequestForm["place"] | null;
}) {
  const { colors, type } = useShell();
  const quiet = { type: "body", text: type.rowMeta } as const;
  return (
    <>
      <HumText
        selectable
        type="body-large"
        text={type.fact}
        color={colors.textPrimary}
      >
        {request.description}
      </HumText>
      <RequestPhotos
        ids={request.photos.flatMap((p) => (p.verified_at ? [p.id] : []))}
        content={access.content}
        online={access.online}
      />
      {place ? (
        <HumText {...quiet} color={colors.textSecondary}>
          {place.name}
        </HumText>
      ) : null}
      <RequestStateLine state={request.state} />
      <HumText {...quiet} color={colors.textSecondary}>
        {siteDayTime(request.created_at, access.timeZone)}
      </HumText>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  line: { flexDirection: "row" },
  one: { width: "100%", flexShrink: 0, justifyContent: "center" },
  /** Over the line before it, in the same place. */
  over: { marginLeft: "-100%" },
  page: {
    gap: spacing.md,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  none: { gap: spacing.unit },
});
