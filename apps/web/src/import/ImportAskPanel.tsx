import { t } from "@hum/i18n/web";
import { type ImportAskRead, MAX_ASK_QUESTION_LENGTH } from "@hum/session";
import {
  type FormEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AskWindow } from "../ask/AskWindow.tsx";
import {
  ASK_PANEL_ID,
  openingPlace,
  type PanelPlace,
} from "../ask/ask-model.ts";
import { askRoom } from "../ask/ask-room.ts";
import "../ask/ask.css";
import {
  type AnswerLine,
  type AnswerTarget,
  type AnswerWords,
  type AskedReview,
  answerWords,
  importStarters,
  noAnswer,
} from "../import-ask-model.ts";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import type { ImportAsk, ImportAskTurn } from "./useImportAsk.ts";

const FIRST_LINES = 4;
const QUESTION_KEYBOARD = { enterKeyHint: "send" } as const;

/** The lines of an answer, each a way to what it names on the page. */
export function AnswerLines({
  lines,
  onFollow,
}: {
  lines: readonly AnswerLine[];
  onFollow: (target: AnswerTarget) => void;
}) {
  const [all, setAll] = useState(false);
  if (!lines.length) return null;
  return (
    <>
      <ul className="ask-records" aria-label={t("web.import.ask.results")}>
        {(all ? lines : lines.slice(0, FIRST_LINES)).map((line) => (
          <li key={line.key}>
            <button type="button" onClick={() => onFollow(line.target)}>
              <span className="ask-record">
                <span className="ask-record-title">
                  <bdi>{line.title}</bdi>
                </span>
                {line.meta.length ? (
                  <span className="ask-record-meta">
                    {line.meta.map((meta) => (
                      <span key={meta}>{meta}</span>
                    ))}
                  </span>
                ) : null}
              </span>
              <Icon id="chevron-right" size={16} />
            </button>
          </li>
        ))}
      </ul>
      {lines.length > FIRST_LINES ? (
        <button
          type="button"
          className="ask-text ask-more"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? t("web.ask.showFewer")
            : t("web.ask.showAll", { total: lines.length })}
        </button>
      ) : null}
    </>
  );
}

type Said = AnswerWords & { ai: boolean; again: boolean };

/** What the page says for one answer. An answer about an older review says only that. */
export function saidFor(
  { about, read }: Pick<ImportAskTurn, "about"> & { read: ImportAskRead },
  review: AskedReview,
): Said {
  const now = about === review.key ? read : { outcome: "changed" as const };
  if (now.outcome === "answered")
    return {
      ...answerWords(now.facts, now.not_chosen, review),
      ai: true,
      again: false,
    };
  if (now.outcome === "unsupported")
    return {
      text: t("web.import.ask.unsupported"),
      lines: answerWords(now.show, [], review).lines,
      ai: false,
      again: false,
    };
  return { ...noAnswer(now), lines: [], ai: false };
}

/** Ask Hum beside an import that hasn't run. It answers, and its links only move the page. */
export function ImportAskPanel({
  ask,
  review,
  disclosure,
  provider,
  siteName,
  online,
  sheet,
  pillHost,
  onFollow,
}: {
  ask: ImportAsk;
  review: AskedReview;
  disclosure: string;
  provider: string;
  siteName: string;
  online: boolean;
  /** The shell's full-width sheet: below 768px and at 200% text. */
  sheet: boolean;
  pillHost: HTMLDivElement | null;
  onFollow: (target: AnswerTarget) => void;
}) {
  const place = useRef<PanelPlace>(openingPlace);
  const opener = useRef<HTMLElement | null>(null);
  const restore = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLLIElement>(null);
  const [draft, setDraft] = useState("");
  const [full, setFull] = useState(false);
  const noteId = useId();
  const { view, turns, waiting } = ask;
  const last = turns.at(-1);

  // A wrapped label or an Undo line can make the sticky footer taller
  // than the space the review normally leaves for keyboard focus.
  useLayoutEffect(() => {
    const foot = pillHost?.closest<HTMLElement>(".import-narrow-foot");
    const list = foot?.closest<HTMLElement>(".import-narrow");
    if (view !== "minimized" || !foot || !list) return;
    const measure = () =>
      list.style.setProperty("--import-foot-height", `${foot.offsetHeight}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(foot);
    return () => {
      watch.disconnect();
      list.style.removeProperty("--import-foot-height");
    };
  }, [view, pillHost]);

  const was = useRef(view);
  useEffect(() => {
    if (was.current === "open" && view !== "open") {
      const { activeElement, body } = document;
      const back = view === "minimized" ? restore.current : opener.current;
      if ((!activeElement || activeElement === body) && back?.isConnected) {
        // Only a short window needs to scroll the footer into view.
        const foot = view === "minimized" && pillHost?.parentElement;
        back.focus({
          preventScroll: !foot || getComputedStyle(foot).position === "sticky",
        });
      }
    }
    was.current = view;
  }, [view, pillHost]);
  const shown = `${last?.id} ${last?.read === null}`;
  // The newest question comes to the top once it is asked, and once it is answered.
  useLayoutEffect(() => {
    if (body.current && latest.current)
      body.current.scrollTop = latest.current.offsetTop - 16;
  }, [shown]);

  if (view === "closed") return null;
  const close = (
    <button
      type="button"
      className="ask-icon"
      aria-label={t("web.ask.close")}
      title={t("web.ask.close")}
      onClick={ask.end}
    >
      <Icon id="close" size={18} />
    </button>
  );
  if (view === "minimized") {
    const pill = (
      <div className={sheet ? "ask-frame is-docked" : "ask-frame"}>
        <div ref={sheet ? null : askRoom} className="ask-pill">
          <button
            ref={restore}
            type="button"
            className="ask-restore"
            onClick={() => ask.setView("open")}
          >
            <Icon id="sparkles" size={16} />
            <span>
              {t("web.ask.restoreScope", { scope: t("web.import.ask.scope") })}
            </span>
          </button>
          {close}
        </div>
      </div>
    );

    // The footer sizes itself around the pill. During a question the
    // footer is absent, so the pill takes its own row below the scroll area.
    return pillHost ? createPortal(pill, pillHost) : pill;
  }

  const can = online && !waiting;
  const send = (question: string, instead?: number): boolean => {
    if (!can || !ask.ask(question, review, disclosure, instead)) return false;
    setFull(true);
    return true;
  };
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (send(draft)) setDraft("");
  };
  const toWork = () =>
    (sheet ? body : input).current?.focus({ preventScroll: true });
  const starters = importStarters(review, last?.question);
  const newest = last?.read
    ? saidFor({ ...last, read: last.read }, review)
    : null;

  return (
    <AskWindow
      id={ASK_PANEL_ID}
      sheet={sheet}
      full={full}
      onFull={setFull}
      place={place}
      opener={opener}
      input={input}
      onAway={() => ask.setView("minimized")}
      onEnd={ask.end}
      heading={
        <p className="ask-place">
          {t("web.ask.place", {
            site: siteName,
            scope: t("web.import.ask.scope"),
          })}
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
              onClick={() => {
                ask.clear();
                toWork();
              }}
            >
              <Icon id="plus" size={18} />
            </button>
          ) : null}
          <button
            type="button"
            className="ask-icon"
            aria-label={t("web.ask.minimize")}
            title={t("web.ask.minimize")}
            onClick={() => ask.setView("minimized")}
          >
            <Icon id="chevron-down" size={18} />
          </button>
        </>
      }
    >
      <div ref={body} className="ask-body" tabIndex={-1}>
        {last ? (
          <ol className="ask-turns" aria-label={t("web.ask.conversation")}>
            {turns.map((turn) => (
              <li key={turn.id} ref={turn === last ? latest : undefined}>
                <p className="ask-question">{turn.question}</p>
                <div className="ask-answer">
                  {turn.read ? (
                    <Answer
                      said={saidFor({ ...turn, read: turn.read }, review)}
                      disabled={!can}
                      onAgain={() => {
                        if (send(turn.question, turn.id)) toWork();
                      }}
                      onFollow={onFollow}
                    />
                  ) : (
                    <SkeletonLines
                      rows={3}
                      label={t("web.import.ask.waiting", { provider })}
                    />
                  )}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <h3 className="ask-empty">{t("web.ask.empty")}</h3>
        )}
        {waiting ? null : (
          <ul
            className={last ? "ask-chips" : "ask-starters"}
            aria-label={t("web.ask.suggested")}
          >
            {starters.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  className={last ? "hum-btn hum-btn--secondary" : undefined}
                  disabled={!can}
                  onClick={() => {
                    if (send(question)) toWork();
                  }}
                >
                  {question}
                  {last ? null : <Icon id="chevron-right" size={16} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="sr-only" role="status">
        {newest?.text}
      </p>
      <form className="ask-form" onSubmit={submit}>
        <div className="ask-composer">
          <textarea
            ref={input}
            rows={1}
            value={draft}
            maxLength={MAX_ASK_QUESTION_LENGTH}
            aria-label={t("web.ask.question")}
            aria-describedby={noteId}
            placeholder={t("web.import.ask.placeholder")}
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
            disabled={!can || draft.trim() === ""}
          >
            <Icon id="arrow-up" size={18} />
          </button>
        </div>
        <p id={noteId} className="ask-note">
          {online
            ? t("web.import.ask.note", { provider })
            : t("web.ask.offline")}
        </p>
      </form>
    </AskWindow>
  );
}

function Answer({
  said: { text, lines, ai, again },
  disabled,
  onAgain,
  onFollow,
}: {
  said: Said;
  disabled: boolean;
  onAgain: () => void;
  onFollow: (target: AnswerTarget) => void;
}) {
  if (again)
    return (
      <div className="ask-stopped">
        <p>{text}</p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={disabled}
          onClick={onAgain}
        >
          {t("web.import.ai.again")}
        </button>
      </div>
    );
  return (
    <>
      <p>
        {ai ? (
          <>
            <AiMark>{t("web.import.ai.mark")}</AiMark>{" "}
          </>
        ) : null}
        {text}
      </p>
      <AnswerLines lines={lines} onFollow={onFollow} />
    </>
  );
}
