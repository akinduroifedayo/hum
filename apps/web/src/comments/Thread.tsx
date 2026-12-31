import { t } from "@hum/i18n/web";
import {
  type CarriedFrom,
  type CommentRecordRef,
  type CommentView,
  type CommentViewer,
  commentPhotoOf,
  commentProblem,
  commentProgramLine,
  commentRowOf,
  commentThread,
  commentVersionRowOf,
  type EmailUpdates,
  type Mentionable,
  mentionSegments,
  partCountOf,
  roleName,
  siteClock,
  trimCommentDraft,
} from "@hum/session";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { createCaller, humFetch, writeSignal } from "../api-call.ts";
import { SourceTile } from "../audit/AuditEntry.tsx";
import { recordGoneText } from "../audit-copy.ts";
import { recordGone } from "../audit-model.ts";
import { type CommentSend, createSends } from "../comment-send.ts";
import {
  type CommentWrite,
  holdsWrite,
  type Row,
  withWrites,
} from "../comment-writes.ts";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { requesterReach } from "../requester-reach.ts";
import { preparePhoto } from "../requests/photo.ts";
import { type DraftPhoto, partOf, sha256Hex } from "../requests-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed, TryAgain } from "../shell/States.tsx";
import { useUnsavedDraft } from "../unsaved-draft.ts";
import {
  type RecordAvailability,
  useAvailability,
} from "../useAvailability.ts";
import { VoiceNote } from "../work-orders/VoiceNote.tsx";
import { MentionField, type MentionFieldActions } from "./MentionField.tsx";
import "./comments.css";

type ThreadRows = {
  comments: Row[];
  versions: Row[];
  media: Row[];
  carried: CarriedFrom[];
  viewer: {
    may_comment: boolean;
    may_message_requester: boolean;
    sees_history: boolean;
  };
  mentionable: Mentionable[];
  requester?: { email_updates?: EmailUpdates };
};

/** What someone has typed in a comment box and not sent. */
interface CommentDraft {
  id: string;
  body: string;
  mentions: CommentView["mentions"];
  toRequester: boolean;
  photos: DraftPhoto[];
  /** The words are in; only photos are left to send. */
  saved: boolean;
  /** The ask that showed they are. */
  savedAt?: number;
  /** Hum took them before a refusal: a read asked for after this one says whether they are in. */
  unproven?: number | null;
  /** The comment these words change; null for a new one. */
  edit: CommentView | null;
}

/** What is typed for one record, and how far each send of it has got. */
const openBoxes = (key: string) => ({
  key,
  drafts: new Map<string, CommentDraft>(),
  sends: createSends(),
});

/** Which box a draft belongs to: the comment being edited, or a new one. */
const draftKey = (edit: { id: string } | null) => edit?.id ?? "new";

const call = createCaller(humFetch, (body) =>
  body &&
  typeof body === "object" &&
  "error" in body &&
  typeof body.error === "string"
    ? { error: body.error }
    : null,
);
function parseThread(value: unknown) {
  const v = value as Partial<ThreadRows> | null;
  if (
    !v ||
    !Array.isArray(v.comments) ||
    !Array.isArray(v.versions) ||
    !Array.isArray(v.media) ||
    !Array.isArray(v.carried) ||
    !Array.isArray(v.mentionable) ||
    typeof v.viewer?.may_comment !== "boolean"
  )
    throw new Error("Invalid comment thread");
  return v as ThreadRows;
}

export function useCommentThread(
  ref: CommentRecordRef | null,
  viewer: CommentViewer,
  scope: string,
  online: boolean,
  writes: number,
  /** Shared with what else reads this record; left out, the thread keeps its own. */
  shared?: RecordAvailability,
) {
  const id = ref?.id;
  const table = ref?.table;
  const key = `${scope}:${table}:${id}`;
  const [state, setState] = useState<{
    key: string;
    rows: ThreadRows | null;
    /** The ask these rows answer. */
    asked: number;
    failed?: boolean;
  }>();
  const [taken, setTaken] = useState<
    (CommentWrite<ThreadRows> & { key: string; asked: number })[]
  >([]);
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(Date.now);
  /** The caret is in the comment box, so the page mustn't take it away. */
  const [writing, setWriting] = useState(false);
  const own = useAvailability(key, { reads: ["comments"], together: false });
  const available = shared ?? own;
  // A refusal takes the rows with it, whichever read it answered.
  const dropped = available.dropped("comments");
  const [cleared, setCleared] = useState({ key, dropped });
  if (cleared.key !== key || cleared.dropped !== dropped) {
    setCleared({ key, dropped });
    if (cleared.key === key) setState(undefined);
    setTaken([]);
  }
  /** This opening of the record: an answer to another has nowhere to show. */
  const current = useRef({ key, available });
  current.current = { key, available };
  /** The newest ask whose rows this thread took. */
  const newest = useRef(0);
  const gone = available.gone("comments");
  // Another view of the record brought it back: this one has nothing of it yet.
  const wasGone = useRef(gone);
  useEffect(() => {
    if (
      wasGone.current &&
      !gone &&
      available.refusedSince("comments", newest.current)
    )
      setReload((n) => n + 1);
    wasGone.current = gone;
  }, [gone, available]);
  // Kept here, not in the box: the record moves its Activity to another column
  // when the window changes width, and Edit takes the box over.
  const [first] = useState(() => openBoxes(key));
  const typed = useRef(first);
  if (typed.current.key !== key) typed.current = openBoxes(key);
  const { drafts, sends } = typed.current;
  useSyncExternalStore(sends.listen, sends.changes, sends.changes);
  useEffect(() => {
    if (!id || !table || !online) return;
    const controller = new AbortController();
    const asked = available.ask();
    void call(
      `/api/comments?table=${table}&record=${encodeURIComponent(id)}`,
      { method: "GET", signal: controller.signal },
      parseThread,
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        if (available.confirm("comments", asked)) {
          newest.current = asked;
          setState({ key, rows: result.value, asked });
          setTaken((all) => all.filter((w) => w.landed >= asked));
        }
        // Overtaken by an answer this thread never saw: ask again.
        else if (!available.gone("comments") && newest.current < asked)
          setReload((n) => n + 1);
      } else if (recordGone(result.error)) available.refuse("comments", asked);
      else
        setState((previous) => ({
          key,
          rows: previous?.key === key ? previous.rows : null,
          asked: previous?.key === key ? previous.asked : 0,
          failed: true,
        }));
    });
    return () => controller.abort();
  }, [id, table, key, reload, online, writes, available]);
  useEffect(() => {
    if (!id) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [id]);
  if (!ref) return null;
  // Checked as it is drawn too, whatever it was kept through.
  const read =
    state?.key === key &&
    state.rows &&
    !gone &&
    !available.refusedSince("comments", state.asked)
      ? { rows: state.rows, asked: state.asked }
      : null;
  const rows =
    read &&
    withWrites(
      read.rows,
      read.asked,
      taken.filter(
        (w) => w.key === key && !available.refusedSince("comments", w.asked),
      ),
    );
  const comments = rows
    ? commentThread({
        comments: rows.comments.map(commentRowOf).filter((r) => r !== null),
        versions: rows.versions
          .map(commentVersionRowOf)
          .filter((r) => r !== null),
        media: rows.media.map(commentPhotoOf).filter((row) => row !== null),
        carried: rows.carried,
        viewer,
        now,
      })
    : [];
  /** Whether Hum holds this write. Only a read asked for after `ask` can say no. */
  const holds = (id: string, ask: number) =>
    read && holdsWrite(read.rows, id)
      ? true
      : read && read.asked > ask
        ? false
        : null;
  return {
    key,
    ref,
    rows,
    comments,
    drafts,
    sends,
    /** Another write to this comment is still open: nothing more may go to it. */
    waiting: (comment: string, except?: string) =>
      sends.waiting(comment, (id, ask) => holds(id, ask) !== null, except),
    failed: gone || (state?.key === key && state.failed) || !online,
    /** Hum said the record isn't available: its comments went with it. */
    gone,
    /** The same as of now, for a send that began in an earlier render. */
    isGone: () => available.gone("comments"),
    /** Refused since this ask, whether or not the record is back. */
    refusedSince: (ask: number) => available.refusedSince("comments", ask),
    holds,
    readAt: read?.asked ?? 0,
    writing,
    setWriting,
    online,
    reload: () => {
      setState((previous) =>
        previous?.key === key && previous.failed
          ? { key, rows: previous.rows, asked: previous.asked }
          : previous,
      );
      setReload((n) => n + 1);
    },
    async write(
      body: { id: string; [field: string]: unknown },
      parent?: string,
    ) {
      const asked = available.ask();
      const result = await call(
        parent ? `/api/comments/${parent}/versions` : "/api/comments",
        { method: "POST", body },
        parseThread,
      );
      const landed = available.latest();
      const refused = available.refusedSince("comments", asked);
      const here =
        current.current.key === key && current.current.available === available;
      if (result.ok && here && !refused) {
        const rows = result.value;
        setTaken((all) => [...all, { key, id: body.id, rows, asked, landed }]);
        if (available.confirm("comments", asked)) {
          newest.current = asked;
          setState({ key, rows, asked });
        } else setReload((n) => n + 1);
      }
      // Too old to use, or about the comment and not the record: a read says.
      else if (result.ok || recordGone(result.error)) setReload((n) => n + 1);
      return { ...result, asked, landed, refused };
    },
  };
}

export type WebThread = NonNullable<ReturnType<typeof useCommentThread>>;

/** Who a comment on a work order may mention; none while Hum can't be reached. */
export async function readMentionable(order: string): Promise<Mentionable[]> {
  const result = await call(
    `/api/comments?table=work_order&record=${encodeURIComponent(order)}`,
    { method: "GET" },
    parseThread,
  );
  return result.ok ? result.value.mentionable : [];
}

/** A comment's words, its mentions bold. */
export function CommentText({
  body,
  mentions,
}: {
  body: string;
  mentions: readonly CommentView["mentions"][number][];
}) {
  return mentionSegments(body, mentions).map((segment) =>
    segment.mention ? (
      <strong key={segment.mention.at}>{segment.text}</strong>
    ) : (
      segment.text
    ),
  );
}

function BrowserCommentPhoto({
  photo,
}: {
  photo: CommentView["photos"][number];
}) {
  const url = `/api/media/${photo.id}/content`;
  return photo.verified ? (
    <a href={url} target="_blank" rel="noreferrer">
      <img src={url} alt={t("web.comments.photo")} loading="lazy" />
    </a>
  ) : (
    <span className="comment-photo-placeholder" aria-hidden="true" />
  );
}

function CommentActions({
  edit,
  withdraw,
}: {
  edit?: () => void;
  withdraw?: () => void;
}) {
  // The menu part places, keys and dismisses it, and hands focus back to
  // the `⋯` before a row runs.
  return (
    <MenuTrigger>
      <button
        type="button"
        className="hum-btn hum-btn--secondary comment-actions-trigger"
        aria-label={t("web.comments.actions")}
      >
        <Icon id="more" size={16} />
      </button>
      <Menu placement="bottom end" aria-label={t("web.comments.actions")}>
        {edit ? (
          <MenuItem id="edit" onAction={edit}>
            {t("web.comments.edit")}
          </MenuItem>
        ) : null}
        {withdraw ? (
          <MenuItem id="withdraw" onAction={withdraw}>
            {t("web.comments.withdraw")}
          </MenuItem>
        ) : null}
      </Menu>
    </MenuTrigger>
  );
}

export function CommentRow({
  comment,
  zone,
  edit,
  withdraw,
  landed = false,
  tinted = false,
  brief = false,
}: {
  comment: CommentView;
  zone: string;
  edit?: () => void;
  withdraw?: () => void;
  /** The comment a mention opened the record on (#706): focus lands on it. */
  landed?: boolean;
  /** Its tint, until the person scrolls or 10 s pass. */
  tinted?: boolean;
  /** Leaves out a program's tile, and how long the comment can still be edited. */
  brief?: boolean;
}) {
  const when = (at: string) => siteClock(at, zone);
  const { program } = comment;
  return (
    <article
      className={`comment-row${tinted ? " is-landed" : ""}`}
      id={`comment-${comment.id}`}
      tabIndex={landed ? -1 : undefined}
    >
      {program ? (
        brief ? null : (
          <SourceTile
            // i18n-ignore: the audit source its tile is drawn for
            source={program.kind === "integration" ? "Integration" : "Agent"}
          />
        )
      ) : (
        <div className="comment-avatar" aria-hidden="true">
          {comment.author.name
            .split(/\s+/)
            .slice(0, 2)
            .map((s) => s[0])
            .join("")}
        </div>
      )}
      <div className="comment-content">
        <div className="comment-title">
          <span>
            {program ? (
              <ProgramName kind={program.kind} name={comment.author.name} />
            ) : (
              [
                comment.author.name,
                comment.author.role
                  ? roleName(comment.author.role)
                  : t("web.comments.guest"),
              ].join(" · ")
            )}
          </span>
          <time dateTime={comment.madeAt}>{when(comment.madeAt)}</time>
          {edit || withdraw ? (
            <CommentActions edit={edit} withdraw={withdraw} />
          ) : null}
        </div>
        {comment.toRequester ? (
          <div className="comment-meta">{t("web.comments.toRequester")}</div>
        ) : null}
        {comment.withdrawn ? (
          <p className="comment-meta">
            {t("web.comments.withdrawn", {
              name: comment.withdrawn.name,
              time: when(comment.withdrawn.at),
            })}
          </p>
        ) : (
          <>
            <p className="comment-text">
              <CommentText
                body={comment.body ?? ""}
                mentions={comment.mentions}
              />
            </p>
            {comment.photos.length ? (
              <div className="comment-photos">
                {comment.photos.map((photo) => {
                  if (photo.durationMs === undefined)
                    return <BrowserCommentPhoto photo={photo} key={photo.id} />;
                  return photo.verified ? (
                    <VoiceNote
                      mediaId={photo.id}
                      durationMs={photo.durationMs}
                      key={photo.id}
                    />
                  ) : null;
                })}
              </div>
            ) : null}
          </>
        )}
        <div className="comment-meta">
          {[
            comment.uploading && !comment.withdrawn
              ? t("web.comments.uploading")
              : null,
            comment.edited ? t("web.comments.edited") : null,
            commentProgramLine(comment),
            edit && !brief && comment.editLeftMs
              ? t("web.comments.editLeft", {
                  count: Math.ceil(comment.editLeftMs / 60_000),
                })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          {comment.history ? (
            <details>
              <summary>{t("web.comments.history")}</summary>
              <h4>{t("web.comments.historyTitle")}</h4>
              {comment.history.map((version, i) => (
                <div key={version.number ?? `${version.kind}:${version.at}`}>
                  {i === 0
                    ? t("web.comments.current")
                    : t("web.comments.version", {
                        number: version.number ?? 0,
                      })}{" "}
                  · {when(version.at)}
                  <p className="comment-text">
                    {version.body ?? t("web.comments.withdraw")}
                  </p>
                </div>
              ))}
            </details>
          ) : null}
        </div>
      </div>
    </article>
  );
}

async function uploadPhotos(
  photos: readonly DraftPhoto[],
  stopped: () => boolean,
) {
  for (const photo of photos) {
    const bytes = new Uint8Array(await photo.file.arrayBuffer());
    const path = `/api/media/${photo.id}/parts`;
    for (
      let index = 0;
      index < partCountOf(photo.byte_size, photo.part_size);
      index++
    ) {
      if (stopped()) throw new Error("Record not available");
      const part = partOf(bytes, index, photo.part_size);
      const response = await humFetch(`${path}/${index}`, {
        method: "PUT",
        headers: {
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": await sha256Hex(part),
        },
        body: part as Uint8Array<ArrayBuffer>,
      });
      if (!response.ok) throw new Error("Comment photo upload refused");
    }
  }
}

/** What a box still says once the record is back: both are about its own words. */
const KEPT_FAILURES = ["comment_edit_window", "upload"];

/** Puts focus lost with a comment box on the line that says why it went. */
function focusGone(from: HTMLElement | null) {
  for (let at = from; at; at = at.parentElement) {
    const line = at.querySelector<HTMLElement>("[data-record-gone]");
    if (line) return (line.querySelector("button") ?? line).focus();
  }
}

export function CommentComposer({
  thread,
  label,
  edit,
  closeEdit: close,
  onDraftChange,
}: {
  thread: WebThread;
  label: string;
  edit: CommentView | null;
  closeEdit: () => void;
  /** Whether words or photos would be lost, for a page that keeps or asks about them. */
  onDraftChange?: (typed: boolean) => void;
}) {
  const { drafts, sends } = thread;
  const box = draftKey(edit);
  const [kept] = useState(() => drafts.get(box));
  const [body, setBody] = useState(kept?.body ?? edit?.body ?? "");
  const [mentions, setMentions] = useState(
    kept?.mentions ?? edit?.mentions ?? [],
  );
  const [toRequester, setToRequester] = useState(kept?.toRequester ?? false);
  const [photos, setPhotos] = useState<DraftPhoto[]>(kept?.photos ?? []);
  const [id] = useState(() => {
    const id = kept?.id ?? crypto.randomUUID();
    sends.begin(id, {
      of: edit?.id ?? null,
      saved: kept?.saved ?? false,
      savedAt: kept?.savedAt,
      unproven: kept?.unproven ?? null,
    });
    return id;
  });
  /** As of now, not as this was drawn. */
  const sending = () => sends.of(id);
  const setSend = (change: Partial<CommentSend>) => sends.set(id, change);
  const setBusy = (busy: boolean) => setSend({ busy });
  const setFailure = (failure: string | null) => setSend({ failure });
  const { saved, savedAt, unproven } = sending();
  /** Photos just picked are being made ready to send. */
  const [preparing, setPreparing] = useState(false);
  const busy = sending().busy || preparing;
  const { gone, setWriting } = thread;
  // Hum's answer about the record replaces a failure to reach it, for good.
  const answered = (failure: string | null) =>
    failure !== null && gone && !KEPT_FAILURES.includes(failure);
  const failure = answered(sending().failure) ? null : sending().failure;
  /** Someone changed what the box holds, so none of it is only Hum's. */
  const [touched, setTouched] = useState(kept !== undefined || !edit);
  const locked = busy || saved || unproven !== null;
  const typed =
    busy ||
    photos.length > 0 ||
    (edit ? body !== edit.body : body.trim() !== "");
  useEffect(() => {
    if (typed)
      drafts.set(box, {
        id,
        body,
        mentions,
        toRequester,
        photos,
        saved,
        savedAt,
        unproven,
        edit,
      });
    else drafts.delete(box);
    onDraftChange?.(drafts.size > 0);
  }, [
    typed,
    drafts,
    box,
    id,
    body,
    mentions,
    toRequester,
    photos,
    saved,
    savedAt,
    unproven,
    edit,
    onDraftChange,
  ]);
  const form = useRef<HTMLFormElement>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const closeEdit = () => {
    drafts.delete(box);
    if (thread.isGone()) focusGone(form.current);
    close();
  };
  const fieldId = useId();
  const words = useRef<MentionFieldActions>(null);
  const file = useRef<HTMLInputElement>(null);
  const ref = thread.ref;
  const draft = trimCommentDraft(body, mentions);
  const postFields = {
    [`${ref.table}_id`]: ref.id,
    ...draft,
    to_requester: edit?.toRequester ?? toRequester,
  };
  const valid = !commentProblem("comment", postFields);
  const mayPost = thread.rows?.viewer.may_comment;
  // Words typed before the record went stay where their writer can take them,
  // and an emptied box stays until the caret leaves it.
  const shown = mayPost || (gone && (typed || (thread.writing && touched)));
  const place = useRef<HTMLElement | null>(null);
  const inBox = useRef(false);
  const caret = (here: boolean) => {
    inBox.current = here;
    setWriting(here);
  };
  useLayoutEffect(() => {
    if (!shown) return;
    const around = form.current?.parentElement ?? null;
    // It may be drawn anew around a caret whose focus event has passed.
    if (form.current?.contains?.(document.activeElement)) {
      inBox.current = true;
      setWriting(true);
    }
    return () => {
      setWriting(false);
      place.current = around;
    };
  }, [shown, setWriting]);
  useLayoutEffect(() => {
    // It went with the caret in it, not because the caret left.
    if (!shown && gone && inBox.current) focusGone(place.current);
    if (!shown) inBox.current = false;
  }, [shown, gone]);
  /** The words are in, as this ask showed: what is left is the photos. */
  const finish = async (at: number) => {
    setBusy(true);
    try {
      await uploadPhotos(photos, () => thread.refusedSince(at));
      // Refused meanwhile: a fresh read says whether they are still in.
      if (thread.refusedSince(at)) return;
      thread.reload();
      // Drawn anew elsewhere since, it closes there.
      if (here.current) closeEdit();
      else {
        if (drafts.get(box)?.id === id) drafts.delete(box);
        setSend({ done: true });
      }
    } catch {
      setFailure("upload");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const now = sending();
    if (now.done) return closeEdit();
    if (answered(now.failure)) setFailure(null);
    if (now.busy) return;
    if (
      now.saved &&
      now.savedAt !== undefined &&
      thread.refusedSince(now.savedAt)
    )
      return setSend({ saved: false, unproven: now.savedAt });
    const held = now.unproven === null ? null : thread.holds(id, now.unproven);
    if (held === null) return;
    if (!held)
      return setSend({
        unproven: null,
        // Back to the choice it was sent from.
        failure: now.asNew ? "comment_edit_window" : "not_found",
      });
    setSend({ unproven: null, saved: true, savedAt: thread.readAt });
    // Photos a refusal stopped wait for Try again, as before.
    if (now.failure === "upload") return;
    void finish(thread.readAt);
  });
  if (!shown) return null;
  const send = async (asNew = false) => {
    const now = sending();
    if ((!valid && !now.saved) || !thread.online || thread.isGone()) return;
    // On its way, or waiting for a read to say whether it is in.
    if (preparing || now.busy || now.unproven !== null || now.done) return;
    if (edit && thread.waiting(edit.id, id)) return;
    if (
      now.saved &&
      now.savedAt !== undefined &&
      thread.refusedSince(now.savedAt)
    )
      return setSend({ saved: false, unproven: now.savedAt });
    setSend({ busy: true, failure: null, asNew });
    try {
      let at = now.savedAt ?? 0;
      if (!now.saved) {
        const result =
          edit && !asNew
            ? await thread.write({ ...draft, id, kind: "edit" }, edit.id)
            : await thread.write({
                ...draft,
                id,
                table: ref.table,
                record: ref.id,
                to_requester: postFields.to_requester,
                photos: photos.map(({ id, byte_size, part_size, digest }) => ({
                  id,
                  byte_size,
                  part_size,
                  digest,
                  mime_type: "image/jpeg",
                  part_count: partCountOf(byte_size, part_size),
                })),
              });
        if (!result.ok) {
          setFailure(result.error.error);
          return;
        }
        if (result.refused) {
          setSend({ unproven: result.landed });
          return;
        }
        at = result.asked;
        setSend({ saved: true, savedAt: at });
      }
      await finish(at);
    } catch {
      setFailure("upload");
    } finally {
      setBusy(false);
    }
  };
  /** Nothing more goes until the last write is settled. */
  const held =
    busy || unproven !== null || (edit !== null && thread.waiting(edit.id, id));
  return (
    <form
      ref={form}
      onFocus={() => caret(true)}
      onBlur={(event) => {
        // Another window took over: the caret is still here on the way back.
        if (
          document.hasFocus?.() !== false &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          caret(false);
      }}
      className={`comment-compose${postFields.to_requester ? " comment-compose-message" : ""}${busy ? " is-busy" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {edit ? <p>{t("web.comments.edit")}</p> : null}
      {thread.rows?.viewer.may_message_requester && !edit ? (
        <div className="comment-mode">
          <button
            type="button"
            aria-pressed={!toRequester}
            onClick={() => setToRequester(false)}
            disabled={locked}
          >
            {t("web.comments.internal")}
          </button>
          <button
            type="button"
            aria-pressed={toRequester}
            onClick={() => setToRequester(true)}
            disabled={locked}
          >
            {t("web.comments.toRequester")}
          </button>
        </div>
      ) : null}
      {postFields.to_requester && !gone ? (
        <p className="comment-meta">
          {requesterReach(thread.rows?.requester?.email_updates)}
        </p>
      ) : null}
      <label htmlFor={fieldId} className="hum-label">
        {t("web.comments.label")}
      </label>
      <MentionField
        id={fieldId}
        className="hum-input"
        body={body}
        mentions={mentions}
        mentionable={thread.rows?.mentionable ?? []}
        canRead={
          ref.table === "request"
            ? t("web.comments.canReadRequest")
            : t("web.comments.canRead", { record: label })
        }
        actions={words}
        onChange={(next, named) => {
          setTouched(true);
          setBody(next);
          setMentions(named);
        }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void send();
          }
        }}
        readOnly={locked}
      />
      {photos.map((photo) => (
        <div key={photo.id} className="comment-meta">
          {photo.name}{" "}
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              if (gone) form.current?.querySelector("textarea")?.focus();
              setPhotos((previous) =>
                previous.filter((p) => p.id !== photo.id),
              );
            }}
          >
            {t("web.comments.removePhoto")}
          </button>
        </div>
      ))}
      {failure && !(failure === "upload" && (gone || unproven !== null)) ? (
        <div role="status" className="comment-meta">
          {failure === "comment_edit_window"
            ? t("web.comments.lateEdit")
            : failure === "upload"
              ? t("web.comments.uploadFailed")
              : failure === "not_found"
                ? `${t("web.requests-copy.requestsCopy.refusedOther")} ${t("web.comments.draftKept")}`
                : t("web.comments.writeFailed")}
        </div>
      ) : null}
      {!thread.online && !gone ? (
        <p className="comment-meta">{t("web.comments.offline")}</p>
      ) : null}
      <div className="comment-tools">
        {(ref.table === "work_order" || ref.table === "purchase_order") &&
        !edit ? (
          <>
            <input
              ref={file}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={async (event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                setPreparing(true);
                try {
                  const result = await Promise.all(
                    files.map((photo) =>
                      preparePhoto(photo, crypto.randomUUID()),
                    ),
                  );
                  setPhotos((previous) => [
                    ...previous,
                    ...result.filter((p) => p !== null),
                  ]);
                  if (result.some((p) => p === null)) setFailure("photo");
                } finally {
                  setPreparing(false);
                }
              }}
            />
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={locked || gone}
              aria-label={t("web.comments.attachPhoto")}
              onClick={() => file.current?.click()}
            >
              <Icon id="paperclip" size={16} />
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={locked || gone}
          aria-label={t("web.comments.mention")}
          onClick={() => words.current?.mention()}
        >
          <span aria-hidden="true">@</span>
        </button>
        {edit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={closeEdit}
            disabled={busy}
          >
            {failure === "comment_edit_window"
              ? t("web.comments.discard")
              : t("web.comments.cancel")}
          </button>
        ) : null}
        {failure === "comment_edit_window" ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => void send(true)}
            disabled={held || !thread.online || gone}
          >
            {t("web.comments.postNew")}
          </button>
        ) : (
          <button
            type="submit"
            className="hum-btn hum-btn--secondary"
            disabled={held || !thread.online || gone || (!valid && !saved)}
          >
            {!saved && !edit ? (
              <svg
                className="shell-icon"
                width={16}
                height={16}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M22 2 15 22l-4-9-9-4L22 2ZM22 2 11 13" />
              </svg>
            ) : null}
            {saved
              ? t("web.comments.retry")
              : edit
                ? t("web.comments.save")
                : toRequester
                  ? t("web.comments.send")
                  : t("web.comments.comment")}
          </button>
        )}
      </div>
    </form>
  );
}

export function CommentThreadState({ thread }: { thread: WebThread }) {
  if (thread.gone)
    return (
      <div className="comment-state" data-record-gone tabIndex={-1}>
        <p role="alert">{recordGoneText(thread.ref.table)}</p>
        {thread.online ? <TryAgain onClick={thread.reload} /> : null}
      </div>
    );
  if (thread.failed && !thread.rows)
    return (
      <SectionLoadFailed
        title={t("web.comments.loadFailedTitle")}
        body={t("web.comments.draftKept")}
        offlineBody={t("web.comments.loadOfflineBody")}
        offline={!thread.online}
        onRetry={thread.reload}
      />
    );
  if (thread.failed && thread.online)
    return (
      <div className="comment-state">
        <div role="alert">
          <p>{t("web.comments.loadFailedTitle")}</p>
          <p className="comment-meta">{t("web.comments.draftKept")}</p>
        </div>
        {thread.online ? <TryAgain onClick={thread.reload} /> : null}
      </div>
    );
  if (!thread.rows) return <CommentSkeleton key={thread.key} />;
  if (!thread.comments.length)
    return (
      <div className="comment-state comment-empty">
        <p>{t("web.comments.empty")}</p>
        {thread.rows.viewer.may_comment ? (
          <p className="comment-meta">{t("web.comments.emptyPrompt")}</p>
        ) : null}
        <p className="comment-meta">
          {t(
            thread.ref.table === "request"
              ? "web.comments.emptyRequest"
              : thread.ref.table === "asset"
                ? "web.comments.emptyAsset"
                : thread.ref.table === "purchase_order"
                  ? "web.comments.emptyPurchaseOrder"
                  : "web.comments.emptyWorkOrder",
          )}
        </p>
      </div>
    );
  return null;
}

function CommentSkeleton() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 300);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <div role="status" aria-label={t("web.comments.loading")}>
      {[1, 2].map((row) => (
        <div
          className="comment-row comment-skeleton"
          aria-hidden="true"
          key={row}
        >
          <span className="hum-skeleton comment-avatar" />
          <div className="comment-skeleton-lines">
            <span className="hum-skeleton" />
            <span className="hum-skeleton" />
            <span className="hum-skeleton" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function useCommentControls(thread: WebThread | null) {
  /** An edit someone started and has not sent. */
  const unsent = () => {
    const comment =
      thread?.comments.find(({ id }) => thread.drafts.has(id)) ??
      (thread?.gone
        ? [...thread.drafts.values()].find(({ edit }) => edit)?.edit
        : null);
    return thread && comment ? { key: thread.key, comment } : null;
  };
  const [selection, setEditing] = useState(unsent);
  const editing =
    selection?.key === thread?.key ? (selection?.comment ?? null) : null;
  const [revision, setRevision] = useState(0);
  const [withdrawError, setWithdrawError] = useState(false);
  if (thread?.gone && withdrawError) setWithdrawError(false);
  const mayWrite = Boolean(thread?.rows?.viewer.may_comment && thread.online);
  return {
    editing,
    revision,
    withdrawError,
    clear: () => {
      setEditing(unsent());
      setRevision((n) => n + 1);
    },
    edit: (comment: CommentView) =>
      thread &&
      mayWrite &&
      comment.mayEdit &&
      !thread.waiting(comment.id) &&
      (!comment.toRequester || thread.rows?.viewer.may_message_requester)
        ? () => setEditing({ key: thread.key, comment })
        : undefined,
    withdraw: (comment: CommentView) =>
      thread && mayWrite && comment.mayWithdraw && !thread.waiting(comment.id)
        ? async () => {
            const open = () => !thread.isGone() && !thread.waiting(comment.id);
            if (!open()) return;
            if (!window.confirm(t("web.comments.confirmWithdraw"))) return;
            if (!open()) return;
            const id = crypto.randomUUID();
            thread.sends.set(id, { of: comment.id, busy: true });
            const result = await thread.write(
              { id, kind: "withdraw" },
              comment.id,
            );
            thread.sends.set(id, {
              busy: false,
              unproven: result.ok && result.refused ? result.landed : null,
            });
            // Not found isn't a lost change: the list, read again, says it.
            setWithdrawError(!result.ok && !recordGone(result.error));
            if (!result.ok || result.refused) return;
            thread.drafts.delete(comment.id);
            if (editing?.id === comment.id) setEditing(unsent());
          }
        : undefined,
  };
}

export function GuestCommentActivity({
  record,
  personId,
  name,
  label,
  zone,
  online,
}: {
  record: string;
  personId: string;
  name: string;
  label: string;
  zone: string;
  online: boolean;
}) {
  const writes = useSyncExternalStore(
    writeSignal.subscribe,
    writeSignal.current,
  );
  const thread = useCommentThread(
    { table: "work_order", id: record },
    { id: personId, name, roles: [], guest: true },
    personId,
    online,
    writes,
  );
  const controls = useCommentControls(thread);
  const [typed, setTyped] = useState(false);
  useUnsavedDraft("record", typed);
  if (!thread) return null;
  return (
    <section className="guest-panel">
      <h2 className="guest-group-title">{t("web.comments.activity")}</h2>
      <CommentThreadState thread={thread} />
      {thread.comments.map((comment) => (
        <CommentRow
          key={comment.id}
          comment={comment}
          zone={zone}
          edit={controls.edit(comment)}
          withdraw={controls.withdraw(comment)}
        />
      ))}
      {controls.withdrawError ? (
        <p className="comment-meta" role="status">
          {t("web.comments.writeFailed")}
        </p>
      ) : null}
      <CommentComposer
        key={`${thread.key}:${controls.editing?.id ?? "new"}:${controls.revision}`}
        thread={thread}
        label={label}
        edit={controls.editing}
        closeEdit={controls.clear}
        onDraftChange={setTyped}
      />
    </section>
  );
}
