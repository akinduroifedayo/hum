import {
  createMatchLookup,
  createSimilarRequests,
  type MatchLookup,
  type RequestForm,
  type RequestMatch,
  type SimilarView,
  type SiteRequest,
  siteDayTime,
  similarRequestsCopy as words,
} from "@hum/session";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { CloseButton } from "@/close-button.tsx";
import { useModalDialog } from "../modal-dialog.ts";
import type { RequestsApi } from "../requests-api.ts";
import { requestsCopy } from "../requests-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { useLoadingPhase } from "../shell/useLoadingPhase.ts";
import { matchAnswer } from "../similar-requests-model.ts";
import { triageCopy } from "../triage-copy.ts";
import { RequestPhotoLinks } from "./RequestRecord.tsx";
import { RequestStatePill } from "./StatePill.tsx";

/** What a staff member's report needs to find and show requests like it (#1693). */
export interface SimilarPlace {
  siteId: string;
  timeZone: string;
  online: boolean;
}

/**
 * The line under a staff member's `What's wrong?`: the usual help, or
 * `View similar requests` in its place once open requests like the draft are
 * found. The dialog it opens lies over the form, so the draft and its photos
 * stay as they are (DESIGN.md, *Similar requests on a staff report*).
 */
export function SimilarHelp({
  api,
  token,
  place,
  about,
  draft,
  fieldId,
  disabled,
}: {
  api: RequestsApi;
  token: string;
  place: SimilarPlace;
  about: RequestForm["place"];
  draft: { id: string; text: string };
  /** `What's wrong?`, which takes focus if the link goes while it holds it. */
  fieldId: string;
  disabled: boolean;
}) {
  const [found, setFound] = useState(false);
  const [view, setView] = useState<SimilarView<SiteRequest> | null>(null);
  const link = useRef<HTMLButtonElement>(null);
  const lookup = useRef<MatchLookup | null>(null);
  const { online } = place;
  const now = useRef({ draft, siteId: place.siteId, online });
  now.current = { draft, siteId: place.siteId, online };

  useEffect(() => {
    const made = createMatchLookup({
      ask: async (text) => {
        const answer = await api.matches(token, text, now.current.draft.id);
        return answer.ok ? answer.value : null;
      },
      show: (matches) => {
        const held = document.activeElement === link.current;
        setFound(matches.length > 0);
        if (matches.length === 0 && held && link.current)
          document.getElementById(fieldId)?.focus();
      },
    });
    lookup.current = made;
    made.online(now.current.online);
    made.typed(now.current.draft.text);
    return () => made.stop();
  }, [api, token, fieldId]);
  useEffect(() => lookup.current?.typed(draft.text), [draft.text]);
  useEffect(() => lookup.current?.online(online), [online]);
  // The link may have gone while the dialog was open: focus then goes to the
  // field, not to the page.
  const opened = view !== null;
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !opened)
      (link.current ?? document.getElementById(fieldId))?.focus();
    wasOpen.current = opened;
  }, [opened, fieldId]);

  const [similar] = useState(() =>
    createSimilarRequests<SiteRequest>({
      list: async () =>
        matchAnswer(
          await api.matches(
            token,
            now.current.draft.text.trim(),
            now.current.draft.id,
          ),
        ),
      read: async (id) =>
        matchAnswer(await api.request(now.current.siteId, id)),
      show: setView,
    }),
  );
  const close = () => {
    similar.close();
    lookup.current?.again();
  };

  return (
    <div className="req-help">
      {/* Both lines are always laid out, so the taller one sets the height. */}
      <div id={`${fieldId}-help`} className="req-help-line">
        <p className="req-muted" data-off={found || undefined}>
          {requestsCopy.whatsWrongHint}
        </p>
        <div aria-live="polite">
          {found ? (
            <button
              ref={link}
              type="button"
              className="req-text-link req-similar-link"
              aria-haspopup="dialog"
              disabled={disabled}
              onClick={similar.open}
            >
              {words.view}
            </button>
          ) : (
            <span
              className="req-text-link req-similar-link"
              aria-hidden="true"
              data-off
            >
              {words.view}
            </span>
          )}
        </div>
      </div>
      {view ? (
        <SimilarDialog
          view={view}
          about={about}
          timeZone={place.timeZone}
          online={online}
          onRead={similar.read}
          onBack={similar.back}
          onRetry={similar.retry}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

function SimilarDialog({
  view,
  about,
  timeZone,
  online,
  onRead,
  onBack,
  onRetry,
  onClose,
}: {
  view: SimilarView<SiteRequest>;
  about: RequestForm["place"];
  timeZone: string;
  online: boolean;
  onRead: (id: string) => void;
  onBack: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const head = useModalDialog(ref);
  const title = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const page = view.at === "list" ? "list" : view.id;
  // Each page starts at its title, so focus never falls out of the dialog.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page moves focus.
  useEffect(() => title.current?.focus(), [page]);
  // Try again goes as it is pressed, and its focus with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new state may take the focused control away.
  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) title.current?.focus();
  }, [view.load.kind]);
  // Back in the list, the request just read has focus.
  const opened = useRef<string | null>(null);
  const read = (id: string) => {
    opened.current = id;
    onRead(id);
  };
  return (
    <dialog
      ref={ref}
      className="at-dialog req-similar"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header ref={head} className="at-dialog-head">
        <h2
          ref={title}
          id={titleId}
          tabIndex={-1}
          className="hum-type-title-section at-dialog-title"
        >
          {view.at === "list" ? words.title : words.request}
        </h2>
        <CloseButton aria-label={words.backToReport} onPress={onClose} />
      </header>
      <div className="at-dialog-body">
        {view.load.kind === "failed" ? (
          <LoadFailed
            title={view.at === "list" ? words.listFailed : words.requestFailed}
            body={online ? words.failedBody : words.connect}
            offline={!online}
            onRetry={onRetry}
          />
        ) : view.load.kind === "gone" ? (
          <div role="status">
            <p>{view.at === "list" ? words.none : words.unavailable}</p>
            <p className="req-muted">{words.kept}</p>
          </div>
        ) : view.load.kind === "loading" ? (
          <Loading
            key={page}
            label={
              view.at === "list" ? words.loadingList : words.loadingRequest
            }
          />
        ) : view.at === "list" ? (
          <MatchRows
            matches={view.load.value as readonly RequestMatch[]}
            timeZone={timeZone}
            focus={opened.current}
            onRead={read}
          />
        ) : (
          <OpenedRequest
            request={view.load.value as SiteRequest}
            about={about}
            timeZone={timeZone}
          />
        )}
      </div>
      <footer className="at-dialog-foot">
        {view.at === "request" ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary req-similar-back"
            onClick={onBack}
          >
            {words.backToList}
          </button>
        ) : null}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onClose}
        >
          {words.backToReport}
        </button>
      </footer>
    </dialog>
  );
}

function Loading({ label }: { label: string }): ReactNode {
  return useLoadingPhase() === "frame" ? null : <SkeletonLines label={label} />;
}

function MatchRows({
  matches,
  timeZone,
  focus,
  onRead,
}: {
  matches: readonly RequestMatch[];
  timeZone: string;
  focus: string | null;
  onRead: (id: string) => void;
}) {
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => row.current?.focus(), []);
  return (
    <ul className="req-similar-rows">
      {matches.map((match) => (
        <li key={match.id}>
          <button
            ref={match.id === focus ? row : undefined}
            type="button"
            onClick={() => onRead(match.id)}
          >
            <span className="req-similar-words">{match.description}</span>
            <span className="req-muted">
              {words.sent(siteDayTime(match.sent_at, timeZone))}
            </span>
            <Icon id="chevron-right" size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What was reported, to compare with the draft: read only, for everyone. */
function OpenedRequest({
  request,
  about,
  timeZone,
}: {
  request: SiteRequest;
  about: RequestForm["place"];
  timeZone: string;
}) {
  return (
    <div className="req-similar-request">
      <p className="req-similar-text">{request.description}</p>
      {request.photos.length > 0 ? (
        <div className="rq-photos">
          <RequestPhotoLinks photos={request.photos} />
        </div>
      ) : null}
      <p className="req-muted">{about.name}</p>
      <p className="rq-state">
        <RequestStatePill
          state={request.state}
          label={triageCopy.states[request.state]}
        />
        <span className="req-muted">
          {siteDayTime(request.created_at, timeZone)}
        </span>
      </p>
    </div>
  );
}
