// Adapted from BoardUI agent-chat, agent-composer and agent-chat-message for Hum.
// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web";
import {
  type AskDraft,
  type AskEvidence,
  type AskState,
  type AskTurn,
  type AskView,
  askAnswerText,
  askCopy,
  askRecordText,
  askScopeText,
  type BacklogOrder,
  backlogAssetText,
  creditedWords,
  type FirstWeekQuestion,
  type FirstWeekStep,
  MAX_ASK_QUESTION_LENGTH,
} from "@hum/session";
import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "../shell/Icon.tsx";
import { OfflineNote, SkeletonLines, TryAgain } from "../shell/States.tsx";
import { workOrdersCopy } from "../work-orders-copy.ts";
import { codeOf } from "../work-orders-model.ts";
import { AskWindow } from "./AskWindow.tsx";
import "./ask.css";
import { WordsBy } from "../people/WordsBy.tsx";
import { carryFocus, dockNow, onDock } from "./ask-dock.ts";
import {
  ASK_PANEL_ID,
  type AskStarter,
  askStarters,
  dropSavedDraft,
  openingPlace,
  type PanelPlace,
  sameScope,
  switchScopeText,
} from "./ask-model.ts";
import { askRoom } from "./ask-room.ts";
import type { AskHum } from "./useAskHum.ts";

const FIRST_RECORDS = 4;
const QUESTION_KEYBOARD = { enterKeyHint: "send" } as const;

export interface AskHumPanelProps {
  ask: AskHum;
  siteName: string;
  timeZone: string;
  /** The shell's full-width sheet: below 768px and at 200% text. */
  sheet: boolean;
  /** Whether this person may save a follow-up work order here. */
  mayDraft: boolean;
  nextStep: FirstWeekStep | null;
  onOpenSource: (id: string, kind: FirstWeekQuestion) => void;
  /** Opens a cited job, once it was checked again and the panel minimized. */
  onOpenOrder: (id: string) => void;
  /**
   * Opens the normal create form filled with a checked draft. Call `saved`
   * once the person saves it. Without it a draft can only be rejected.
   */
  onReviewDraft?: (draft: AskDraft, saved: () => void) => void;
}

/** The header's way into Ask Hum: open here, restore, or put away. */
export function AskHumTrigger({
  ask,
  instead = null,
}: {
  ask: AskHum;
  /** A page with an Ask Hum of its own, which the button opens in its place. */
  instead?: { open: boolean; press: () => void } | null;
}) {
  if (!ask.enabled && !instead) return null;
  const { state } = ask;
  const open =
    instead?.open ?? (state.kind !== "closed" && state.view === "open");
  return (
    <button
      ref={ask.triggerRef}
      type="button"
      className="hum-btn ask-trigger"
      title={t("web.ask.title")}
      aria-expanded={open}
      aria-controls={open ? ASK_PANEL_ID : undefined}
      onClick={instead?.press ?? ask.press}
    >
      <Icon id="sparkles" size={18} />
      <span className="ask-trigger-label">{t("web.ask.title")}</span>
    </button>
  );
}

const loseFocusTo = (target: HTMLElement | null | undefined) => {
  const { activeElement, body } = document;
  if (!activeElement || activeElement === body)
    target?.focus({ preventScroll: true });
};

export function AskHumPanel(props: AskHumPanelProps) {
  const { ask } = props;
  const { state, triggerRef } = ask;
  const place = useRef<PanelPlace>(openingPlace);
  const opener = useRef<HTMLElement | null>(null);
  const gone = !ask.enabled || (state.kind === "closed" && !state.ended);
  const wasGone = useRef(true);
  useEffect(() => {
    if (gone && !wasGone.current)
      loseFocusTo(
        opener.current?.isConnected ? opener.current : triggerRef.current,
      );
    wasGone.current = gone;
  }, [gone, triggerRef]);
  if (gone) return null;
  return (
    <Conversation key={ask.thread} {...props} place={place} opener={opener} />
  );
}

/** The page's row for the minimized bar, or null. Focus on the bar moves with it. */
function useAskDock(bar: RefObject<HTMLDivElement | null>) {
  const [focus] = useState(() =>
    carryFocus(() => [...(bar.current?.querySelectorAll("button") ?? [])]),
  );
  const subscribe = useCallback(
    (hear: () => void) =>
      onDock(() => {
        focus.leave();
        hear();
      }),
    [focus],
  );
  const dock = useSyncExternalStore(subscribe, dockNow, dockNow);
  useLayoutEffect(() => {
    void dock;
    focus.arrive();
  }, [dock, focus]);
  return dock;
}

function Conversation({
  ask,
  siteName,
  timeZone,
  sheet,
  mayDraft,
  onOpenOrder,
  onOpenSource,
  nextStep,
  onReviewDraft,
  place,
  opener,
}: AskHumPanelProps & {
  place: RefObject<PanelPlace>;
  opener: RefObject<HTMLElement | null>;
}) {
  const { state, talk, online, triggerRef } = ask;
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const restore = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  const bar = useRef<HTMLDivElement>(null);
  const dock = useAskDock(bar);

  // An ended conversation keeps the shape it had: a minimized one stays small.
  const lastView = useRef<AskView>("open");
  if (state.kind !== "closed") lastView.current = state.view;
  const minimized = lastView.current === "minimized";
  const wasMinimized = useRef(minimized);
  useEffect(() => {
    if (minimized && !wasMinimized.current)
      // Docked, the bar can be further down the page than the person is.
      loseFocusTo(dock ? triggerRef.current : restore.current);
    wasMinimized.current = minimized;
  }, [minimized, dock, triggerRef]);

  if (minimized) {
    const small = (
      <div ref={bar} className={dock ? "ask-frame is-docked" : "ask-frame"}>
        <Minimized state={state} ask={ask} restore={restore} />
      </div>
    );
    return dock ? createPortal(small, dock) : small;
  }

  const ready = state.kind === "ready" ? state : null;
  const last = ready?.turns.at(-1);
  const firstWeek = ready?.scope.source === "first_week";
  const answerText = (answer: AskTurn["answer"]) => {
    if (!ready) return "";
    if (firstWeek && answer.kind === "unsupported")
      return t("web.ask.weekUnsupported");
    return askAnswerText(answer, ready.as_of, timeZone);
  };
  const scope = ready ? askScopeText(ready.scope, ready.names) : null;
  const elsewhere =
    ready !== null && (ask.aboutChart || !sameScope(ready.scope, ask.context));
  const sendable = ready !== null && online && draft.trim() !== "";

  const send = (question: string): boolean => {
    if (!online || !talk.ask(question)) return false;
    setNotice(null);
    setFull(true);
    return true;
  };
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (send(draft)) setDraft("");
  };
  const pick = ({ text, fill }: AskStarter) => {
    if (fill !== undefined) {
      setDraft(fill);
      input.current?.focus({ preventScroll: true });
    } else if (send(text))
      (sheet ? body : input).current?.focus({ preventScroll: true });
  };
  const noticeIfOpen = (text: string) => {
    const now = talk.read();
    if (now.kind === "ready" && now.view === "open") setNotice(text);
  };
  const follow = async (id: string, kind?: FirstWeekQuestion) => {
    setNotice(null);
    body.current?.focus({ preventScroll: true });
    if (await talk.followCitation(id, kind)) {
      if (kind) onOpenSource(id, kind);
      else onOpenOrder(id);
    } else
      noticeIfOpen(kind ? t("web.ask.sourceGone") : t("web.ask.citationGone"));
  };
  const review = async (index: number) => {
    setNotice(null);
    body.current?.focus({ preventScroll: true });
    const checked = await talk.reviewDraft(index);
    if (checked) onReviewDraft?.(checked, () => dropSavedDraft(talk, checked));
    else noticeIfOpen(t("web.ask.draftGone"));
  };
  const reject = (index: number) => {
    body.current?.focus({ preventScroll: true });
    talk.removeDraft(index);
  };

  return (
    <AskWindow
      id={ASK_PANEL_ID}
      sheet={sheet}
      full={full}
      onFull={setFull}
      place={place}
      opener={opener}
      input={input}
      onAway={ask.putAway}
      heading={
        <p className="ask-place">
          {scope === null
            ? siteName
            : t("web.ask.place", { site: siteName, scope })}
        </p>
      }
      actions={
        <>
          {last ? (
            <button
              type="button"
              className="ask-icon"
              aria-label={t("web.ask.new")}
              title={t("web.ask.new")}
              onClick={() => ask.start(ask.context)}
            >
              <Icon id="plus" size={18} />
            </button>
          ) : null}
          <button
            type="button"
            className="ask-icon"
            aria-label={t("web.ask.minimize")}
            title={t("web.ask.minimize")}
            onClick={ask.putAway}
          >
            <Icon id="chevron-down" size={18} />
          </button>
        </>
      }
      onEnd={() => talk.end()}
    >
      <div ref={body} className="ask-body" tabIndex={-1}>
        {state.kind === "checking" ? (
          <SkeletonLines rows={3} label={t("web.ask.checking")} />
        ) : null}
        {state.kind === "unverified" ? (
          online ? (
            <div className="ask-stopped" role="alert">
              <p>{askCopy.unverified}</p>
              <TryAgain onClick={() => talk.recheck()} />
            </div>
          ) : (
            <OfflineNote body={t("web.ask.offline")} />
          )
        ) : null}
        {state.kind === "closed" && state.ended ? (
          <div className="ask-stopped" role="alert">
            <p>{askCopy.ended[state.ended]}</p>
            {state.ended === "changed" || state.ended === "no_access" ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => ask.start(ask.context)}
              >
                {t("web.ask.new")}
              </button>
            ) : null}
          </div>
        ) : null}
        {ready ? (
          <>
            {last ? (
              <Turns
                turns={ready.turns}
                answerText={answerText}
                body={body}
                onFollow={follow}
                onReview={onReviewDraft ? review : undefined}
                onReject={reject}
              />
            ) : (
              <h3 className="ask-empty">{t("web.ask.empty")}</h3>
            )}
            {notice ? (
              <p className="ask-notice" role="alert">
                <Icon id="warning" size={16} />
                <span>{notice}</span>
              </p>
            ) : null}
            <Starters
              starters={askStarters(
                ready.scope,
                mayDraft,
                last?.question,
                nextStep,
              )}
              chips={last !== undefined}
              disabled={!online}
              onPick={pick}
            />
          </>
        ) : null}
      </div>
      <p className="sr-only" role="status">
        {ready && last ? answerText(last.answer) : null}
      </p>

      {state.kind === "closed" ? null : (
        <form className="ask-form" onSubmit={submit}>
          {elsewhere && scope !== null ? (
            <div className="ask-scope">
              <span>{t("web.ask.about", { scope })}</span>
              <button type="button" onClick={() => ask.start(ask.context)}>
                {switchScopeText(ask.context)}
              </button>
            </div>
          ) : null}
          <div className="ask-composer">
            <textarea
              ref={input}
              rows={1}
              value={draft}
              maxLength={MAX_ASK_QUESTION_LENGTH}
              aria-label={t("web.ask.question")}
              aria-describedby={noteId}
              placeholder={
                firstWeek
                  ? t("web.ask.weekPlaceholder")
                  : t("web.ask.placeholder")
              }
              {...QUESTION_KEYBOARD}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key !== "Enter" ||
                  event.shiftKey ||
                  event.nativeEvent.isComposing
                )
                  return;
                event.preventDefault();
                submit();
              }}
            />
            <button
              type="submit"
              className="ask-send"
              aria-label={t("web.ask.send")}
              disabled={!sendable}
            >
              <Icon id="arrow-up" size={18} />
            </button>
          </div>
          <p id={noteId} className="ask-note">
            {!online
              ? t("web.ask.offline")
              : firstWeek
                ? t("web.ask.weekNote")
                : t("web.ask.note")}
          </p>
        </form>
      )}
    </AskWindow>
  );
}

function Minimized({
  state,
  ask,
  restore,
}: {
  state: AskState;
  ask: AskHum;
  restore: RefObject<HTMLButtonElement | null>;
}) {
  const close = (
    <button
      type="button"
      className="ask-icon"
      aria-label={t("web.ask.close")}
      title={t("web.ask.close")}
      onClick={() => ask.talk.end()}
    >
      <Icon id="close" size={18} />
    </button>
  );
  if (state.kind === "closed")
    return (
      <div ref={askRoom} className="ask-pill">
        <p role="status">{state.ended ? askCopy.ended[state.ended] : null}</p>
        {close}
      </div>
    );
  return (
    <div ref={askRoom} className="ask-pill">
      <button
        ref={restore}
        type="button"
        className="ask-restore"
        onClick={() => ask.talk.restore()}
      >
        <Icon id="sparkles" size={16} />
        <span>
          {state.kind === "ready"
            ? t("web.ask.restoreScope", {
                scope: askScopeText(state.scope, state.names),
              })
            : t("web.ask.restore")}
        </span>
      </button>
      {close}
    </div>
  );
}

function Starters({
  starters,
  chips,
  disabled,
  onPick,
}: {
  starters: AskStarter[];
  chips: boolean;
  disabled: boolean;
  onPick: (starter: AskStarter) => void;
}) {
  return (
    <ul
      className={chips ? "ask-chips" : "ask-starters"}
      aria-label={t("web.ask.suggested")}
    >
      {starters.map((starter) => (
        <li key={starter.text}>
          <button
            type="button"
            className={chips ? "hum-btn hum-btn--secondary" : undefined}
            disabled={disabled}
            onClick={() => onPick(starter)}
          >
            {starter.text}
            {chips ? null : <Icon id="chevron-right" size={16} />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Turns({
  turns,
  answerText,
  body,
  onFollow,
  onReview,
  onReject,
}: {
  turns: AskTurn[];
  answerText: (answer: AskTurn["answer"]) => string;
  body: RefObject<HTMLDivElement | null>;
  onFollow: (id: string, kind?: FirstWeekQuestion) => void;
  onReview: ((index: number) => void) | undefined;
  onReject: (index: number) => void;
}) {
  const latest = useRef<HTMLLIElement>(null);
  // The thread is drawn afresh after each check, so this runs per answer.
  useLayoutEffect(() => {
    if (body.current && latest.current)
      body.current.scrollTop = latest.current.offsetTop - 16;
  }, [body]);
  const numbered = turns.map((turn, at) => ({ ...turn, at }));
  return (
    <ol className="ask-turns" aria-label={t("web.ask.conversation")}>
      {numbered.map(({ question, answer, at }) => (
        <li key={at} ref={at === turns.length - 1 ? latest : undefined}>
          <p className="ask-question">{question}</p>
          <div className="ask-answer">
            <p>{answerText(answer)}</p>
            {answer.kind === "jobs" && answer.orders.length > 0 ? (
              <Records orders={answer.orders} onFollow={onFollow} />
            ) : null}
            {(answer.kind === "pms_off" || answer.kind === "no_pm") &&
            answer.records.length > 0 ? (
              <Records
                orders={answer.records}
                kind={answer.kind}
                onFollow={onFollow}
              />
            ) : null}
            {answer.kind === "draft" ? (
              <div className="ask-draft">
                <p className="ask-draft-title">{answer.draft.title}</p>
                <p className="ask-draft-source">
                  {askRecordText({
                    code: answer.draft.source.code,
                    name: creditedWords(
                      answer.draft.source.title,
                      answer.draft.source.title_by,
                    ),
                  })}
                </p>
                <div className="ask-draft-actions">
                  {onReview ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => onReview(at)}
                    >
                      {t("web.ask.reviewDraft")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ask-text"
                    onClick={() => onReject(at)}
                  >
                    {t("web.ask.rejectDraft")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Records({
  orders,
  kind,
  onFollow,
}: {
  orders: BacklogOrder[] | AskEvidence[];
  kind?: FirstWeekQuestion;
  onFollow: (id: string, kind?: FirstWeekQuestion) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul
        className="ask-records"
        aria-label={kind ? t("web.ask.sources") : t("web.ask.records")}
      >
        {(all ? orders : orders.slice(0, FIRST_RECORDS)).map((order) => (
          <li key={order.id}>
            <button type="button" onClick={() => onFollow(order.id, kind)}>
              <span className="ask-record">
                <span className="ask-record-title">
                  {"title" in order ? order.title : order.name}
                </span>
                <span className="ask-record-meta">
                  <span className="ask-code">{codeOf(order)}</span>
                  {"title" in order ? (
                    <>
                      <WordsBy by={order.title_by} />
                      <span>{workOrdersCopy.priority(order.priority)}</span>
                      {order.asset ? (
                        <span>{backlogAssetText(order.asset)}</span>
                      ) : null}
                    </>
                  ) : kind === "pms_off" && order.critical ? (
                    <span>{t("web.ask.critical")}</span>
                  ) : null}
                </span>
              </span>
              <Icon id="chevron-right" size={16} />
            </button>
          </li>
        ))}
      </ul>
      {orders.length > FIRST_RECORDS ? (
        <button
          type="button"
          className="ask-text ask-more"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? t("web.ask.showFewer")
            : t("web.ask.showAll", { total: orders.length })}
        </button>
      ) : null}
    </>
  );
}
