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
import { useWindowTurn } from "../shell/window-leave.ts";
import { NoConnectionBanner, ScreenBar } from "../sites/ui";
import { ListRow, Panel } from "../work-orders/blocks";
import { RequestStateLine } from "./MyRequests";
import { PhotoLine, type PhotoSource, usePhotoViewer } from "./RequestPhotos";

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
  /** This stretch of access: a new object each time it starts, null without. */
  stretch: object | null;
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
  return { found, stretch, again: () => lookup.current?.again() };
}

/**
 * The line under a staff member's `What's wrong?`: the usual help, or
 * `View similar requests` in its place once open requests like the draft are
 * found. What it opens covers the report sheet, which stays as it is beneath,
 * photos included (DESIGN.md, *Similar requests on a staff report*).
 *
 * It stays as long as the field does, with no line while there is no access,
 * so a screen reader finds its way back also when access goes with a page open.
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
  access: SimilarAccess | undefined;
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
  const { found, stretch } = matches;
  const now = useRef({ access, description });
  now.current = { access, description };
  // What was opened is for the stretch of access it was opened in, as `found`.
  const [opened, setOpened] = useState<Opened | null>(null);
  const [left, setLeft] = useState<Opened | null>(null);
  const viewIn = (of: Opened | null) =>
    stretch !== null && of?.stretch === stretch ? of.view : null;
  const view = viewIn(opened);
  const open = view !== null;
  const similar = useMemo(
    () =>
      createSimilarRequests<SiteRequest>({
        list: async () => {
          const { access, description } = now.current;
          return access
            ? matchAnswer(await access.matches(description.trim()))
            : { kind: "gone" };
        },
        read: async (id) => {
          const { access } = now.current;
          return access
            ? matchAnswer(await access.request(id))
            : { kind: "gone" };
        },
        show: (view) => setOpened(stretch && view && { stretch, view }),
      }),
    [stretch],
  );
  // Nothing read under access is kept past it.
  useEffect(
    () => () => {
      similar.close();
      setLeft(null);
    },
    [similar],
  );

  // As it was while it slides away, and empty once access has gone.
  const page = view ?? viewIn(left);
  const photos = {
    ids:
      page?.at === "request" && page.load.kind === "ready"
        ? page.load.value.photos.flatMap((p) => (p.verified_at ? [p.id] : []))
        : [],
    content: access?.content ?? (() => null),
    online: access?.online ?? false,
  };
  const viewer = usePhotoViewer(photos, page);
  const link = useRef<HostInstance>(null);
  const back = () => {
    setLeft(null);
    // Once, as the page goes: an answer that comes later moves nothing.
    const to = found ? link.current : field.current;
    if (to) AccessibilityInfo.sendAccessibilityEvent(to, "focus");
  };
  // The window outlives access, and a request's photo over it goes first.
  const { up, modal } = useWindowTurn(open, { over: viewer.up, onGone: back });
  return (
    <>
      {access ? (
        <View style={[styles.line, { minHeight: touchTarget[platform].size }]}>
          {/* Both lines are always laid out, so the taller one sets the height. */}
          <View {...(found ? unseen : null)} style={[styles.one, found && off]}>
            {children}
          </View>
          {/* Only the link is announced: the help coming back is not news. */}
          <View
            accessibilityLiveRegion="polite"
            style={[styles.one, styles.over]}
          >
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
                  // One still on its way out is still over the link.
                  if (up) return;
                  Keyboard.dismiss();
                  similar.open();
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
      {up ? (
        <SimilarTask
          view={page}
          modal={modal}
          photo={<PhotoLine {...photos} viewer={viewer} />}
          photoWindow={viewer.window}
          access={access}
          place={place}
          onRead={similar.read}
          onBack={similar.back}
          onRetry={similar.retry}
          onClose={() => {
            if (!open) return;
            setLeft(opened);
            similar.close();
            matches.again();
          }}
        />
      ) : null}
    </>
  );
}

/** What the page shows, and the stretch of access it was opened in. */
interface Opened {
  stretch: object;
  view: SimilarView<SiteRequest>;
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
  modal,
  photo,
  photoWindow,
  access,
  place,
  onRead,
  onBack,
  onRetry,
  onClose,
}: {
  /** Null once access has gone: an empty page, until its window has too. */
  view: SimilarView<SiteRequest> | null;
  modal: ReturnType<typeof useWindowTurn>["modal"];
  photo: ReactNode;
  /** The photo at full size, in its own window over this one. */
  photoWindow: ReactNode;
  access: SimilarAccess | undefined;
  place: RequestForm["place"] | null;
  onRead: (id: string) => void;
  onBack: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { colors, type } = useShell();
  const bottom = useBottomInset();
  const online = access?.online ?? false;
  const list = view?.at !== "request";
  const leave = list ? onClose : onBack;
  // Loaded by itself once the connection is back, as every saved page is.
  const offline = view?.load.kind === "failed" && !online;
  const waited = useRef(false);
  useEffect(() => {
    if (waited.current && online) onRetry();
    waited.current = offline;
  }, [offline, online, onRetry]);
  return (
    <FullScreenTask measured {...modal} onRequestClose={leave}>
      <Screen
        accessibilityViewIsModal
        onAccessibilityEscape={leave}
        style={[styles.fill, { backgroundColor: colors.canvas }]}
      >
        {view && access ? (
          <>
            <ScreenBar
              kind="sheet"
              title={list ? words.title : words.request}
              back={{
                label: list ? words.report : words.title,
                onPress: leave,
              }}
            />
            <ScrollView
              key={view.at === "list" ? "list" : view.id}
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
                    const sent = words.sent(
                      siteDayTime(match.sent_at, access.timeZone),
                    );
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
                  photo={photo}
                  access={access}
                  place={place}
                />
              )}
            </ScrollView>
          </>
        ) : null}
        {photoWindow}
      </Screen>
    </FullScreenTask>
  );
}

/** What was reported, to compare with the draft: read only, for everyone. */
function OpenedRequest({
  request,
  photo,
  access,
  place,
}: {
  request: SiteRequest;
  photo: ReactNode;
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
      {photo}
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
