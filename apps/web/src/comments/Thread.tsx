import { t } from "@hum/i18n/web";
import {
  type CarriedFrom,
  type CommentRecordRef,
  type CommentView,
  type CommentViewer,
  commentMentionQuery,
  commentPhotoOf,
  commentProblem,
  commentRowOf,
  commentThread,
  commentVersionRowOf,
  type EmailUpdates,
  type Mentionable,
  mentionSegments,
  moveCommentMentions,
  partCountOf,
  roleName,
  siteClock,
  trimCommentDraft,
} from "@hum/session";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { createCaller, humFetch, writeSignal } from "../api-call.ts";
import { requesterReach } from "../requester-reach.ts";
import { preparePhoto } from "../requests/photo.ts";
import { type DraftPhoto, partOf, sha256Hex } from "../requests-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed, TryAgain } from "../shell/States.tsx";
import { useUnsavedDraft } from "../unsaved-draft.ts";
import { VoiceNote } from "../work-orders/VoiceNote.tsx";
import "./comments.css";

type ThreadRows = {
  comments: unknown[];
  versions: unknown[];
  media: unknown[];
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
}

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
) {
  const id = ref?.id;
  const table = ref?.table;
  const key = `${scope}:${table}:${id}`;
  const [state, setState] = useState<{
    key: string;
    rows: ThreadRows | null;
    failed?: boolean;
  }>();
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(Date.now);
  const current = useRef(key);
  current.current = key;
  // Kept here, not in the box: the record moves its Activity to another column
  // when the window changes width, and Edit takes the box over.
  const typed = useRef({ key, drafts: new Map<string, CommentDraft>() });
  if (typed.current.key !== key)
    typed.current = { key, drafts: new Map<string, CommentDraft>() };
  useEffect(() => {
    if (!id || !table || !online) return;
    const controller = new AbortController();
    void call(
      `/api/comments?table=${table}&record=${encodeURIComponent(id)}`,
      { method: "GET", signal: controller.signal },
      parseThread,
    ).then((result) => {
      if (controller.signal.aborted || current.current !== key) return;
      if (result.ok) setState({ key, rows: result.value });
      else
        setState((previous) => ({
          key,
          rows: previous?.key === key ? previous.rows : null,
          failed: true,
        }));
    });
    return () => controller.abort();
  }, [id, table, key, reload, online, writes]);
  useEffect(() => {
    if (!id) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [id]);
  if (!ref) return null;
  const rows = state?.key === key ? state.rows : null;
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
  return {
    key,
    ref,
    rows,
    comments,
    drafts: typed.current.drafts,
    failed: (state?.key === key && state.failed) || !online,
    online,
    reload: () => {
      setState((previous) =>
        previous?.key === key && previous.failed
          ? { key, rows: previous.rows }
          : previous,
      );
      setReload((n) => n + 1);
    },
    async write(body: object, parent?: string) {
      const result = await call(
        parent ? `/api/comments/${parent}/versions` : "/api/comments",
        { method: "POST", body },
        parseThread,
      );
      if (result.ok && current.current === key)
        setState({ key, rows: result.value });
      return result;
    },
  };
}

export type WebThread = NonNullable<ReturnType<typeof useCommentThread>>;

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
  /** Leaves out how long it can still be edited. */
  brief?: boolean;
}) {
  const when = (at: string) => siteClock(at, zone);
  return (
    <article
      className={`comment-row${tinted ? " is-landed" : ""}`}
      id={`comment-${comment.id}`}
      tabIndex={landed ? -1 : undefined}
    >
      <div className="comment-avatar" aria-hidden="true">
        {comment.author.name
          .split(/\s+/)
          .slice(0, 2)
          .map((s) => s[0])
          .join("")}
      </div>
      <div className="comment-content">
        <div className="comment-title">
          <span>
            {[
              comment.author.name,
              comment.author.role
                ? roleName(comment.author.role)
                : t("web.comments.guest"),
            ].join(" · ")}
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
              {mentionSegments(comment.body ?? "", comment.mentions).map(
                (segment) =>
                  segment.mention ? (
                    <strong key={segment.mention.at}>{segment.text}</strong>
                  ) : (
                    segment.text
                  ),
              )}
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

async function uploadPhotos(photos: readonly DraftPhoto[]) {
  for (const photo of photos) {
    const bytes = new Uint8Array(await photo.file.arrayBuffer());
    const path = `/api/media/${photo.id}/parts`;
    for (
      let index = 0;
      index < partCountOf(photo.byte_size, photo.part_size);
      index++
    ) {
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
  const { drafts } = thread;
  const box = draftKey(edit);
  const [kept] = useState(() => drafts.get(box));
  const [body, setBody] = useState(kept?.body ?? edit?.body ?? "");
  const [mentions, setMentions] = useState(
    kept?.mentions ?? edit?.mentions ?? [],
  );
  const [toRequester, setToRequester] = useState(kept?.toRequester ?? false);
  const [caret, setCaret] = useState(body.length);
  const [photos, setPhotos] = useState<DraftPhoto[]>(kept?.photos ?? []);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(kept?.saved ?? false);
  const typed =
    busy ||
    photos.length > 0 ||
    (edit ? body !== edit.body : body.trim() !== "");
  const [id] = useState(() => kept?.id ?? crypto.randomUUID());
  useEffect(() => {
    if (typed)
      drafts.set(box, { id, body, mentions, toRequester, photos, saved });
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
    onDraftChange,
  ]);
  const closeEdit = () => {
    drafts.delete(box);
    close();
  };
  const fieldId = useId();
  const text = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const ref = thread.ref;
  const candidate = commentMentionQuery(body, caret);
  const picks =
    candidate && !mentions.some((m) => m.at === candidate.start)
      ? (thread.rows?.mentionable
          .filter((m) =>
            m.name
              .toLocaleLowerCase()
              .includes(candidate.query.toLocaleLowerCase()),
          )
          .slice(0, 8) ?? [])
      : [];
  const change = (next: string, at: number) => {
    setMentions(moveCommentMentions(body, next, mentions));
    setBody(next);
    setCaret(at);
  };
  const draft = trimCommentDraft(body, mentions);
  const postFields = {
    [`${ref.table}_id`]: ref.id,
    ...draft,
    to_requester: edit?.toRequester ?? toRequester,
  };
  const valid = !commentProblem("comment", postFields);
  const mayPost = thread.rows?.viewer.may_comment;
  if (!mayPost) return null;
  const send = async (asNew = false) => {
    if ((!valid && !saved) || !thread.online || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      if (!saved) {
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
        setSaved(true);
      }
      await uploadPhotos(photos);
      thread.reload();
      closeEdit();
    } catch {
      setFailure("upload");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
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
            disabled={busy || saved}
          >
            {t("web.comments.internal")}
          </button>
          <button
            type="button"
            aria-pressed={toRequester}
            onClick={() => setToRequester(true)}
            disabled={busy || saved}
          >
            {t("web.comments.toRequester")}
          </button>
        </div>
      ) : null}
      {postFields.to_requester ? (
        <p className="comment-meta">
          {requesterReach(thread.rows?.requester?.email_updates)}
        </p>
      ) : null}
      <label htmlFor={fieldId} className="hum-label">
        {t("web.comments.label")}
      </label>
      <textarea
        ref={text}
        id={fieldId}
        className="hum-input"
        value={body}
        onChange={(event) =>
          change(event.target.value, event.target.selectionStart)
        }
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void send();
          }
        }}
        readOnly={busy || saved}
        placeholder={t("web.comments.write")}
      />
      {candidate && picks.length ? (
        <div className="comment-picks">
          <p>
            {ref.table === "request"
              ? t("web.comments.canReadRequest")
              : t("web.comments.canRead", { record: label })}
          </p>
          {picks.map((pick) => (
            <button
              type="button"
              key={pick.id}
              onClick={() => {
                const token = `@${pick.name} `;
                const next =
                  body.slice(0, candidate.start) + token + body.slice(caret);
                const at = candidate.start + token.length;
                setMentions([
                  ...moveCommentMentions(body, next, mentions),
                  {
                    kind: pick.kind,
                    id: pick.id,
                    label: pick.name,
                    at: candidate.start,
                  },
                ]);
                setBody(next);
                setCaret(at);
                requestAnimationFrame(() => {
                  text.current?.focus();
                  text.current?.setSelectionRange(at, at);
                });
              }}
            >
              {pick.name}
              <small>{pick.detail}</small>
            </button>
          ))}
        </div>
      ) : null}
      {photos.map((photo) => (
        <div key={photo.id} className="comment-meta">
          {photo.name}{" "}
          <button
            type="button"
            disabled={busy || saved}
            onClick={() =>
              setPhotos((previous) => previous.filter((p) => p.id !== photo.id))
            }
          >
            {t("web.comments.removePhoto")}
          </button>
        </div>
      ))}
      {failure ? (
        <div role="status" className="comment-meta">
          {failure === "comment_edit_window"
            ? t("web.comments.lateEdit")
            : failure === "upload"
              ? t("web.comments.uploadFailed")
              : t("web.comments.writeFailed")}
        </div>
      ) : null}
      {!thread.online ? (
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
                setBusy(true);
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
                  setBusy(false);
                }
              }}
            />
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy || saved}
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
          disabled={busy || saved}
          aria-label={t("web.comments.mention")}
          onClick={() => {
            change(
              `${body}${body && !/\s$/.test(body) ? " " : ""}@`,
              body.length + (body && !/\s$/.test(body) ? 2 : 1),
            );
            text.current?.focus();
          }}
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
            disabled={busy || !thread.online}
          >
            {t("web.comments.postNew")}
          </button>
        ) : (
          <button
            type="submit"
            className="hum-btn hum-btn--secondary"
            disabled={busy || !thread.online || (!valid && !saved)}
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
    const comment = thread?.comments.find(({ id }) => thread.drafts.has(id));
    return thread && comment ? { key: thread.key, comment } : null;
  };
  const [selection, setEditing] = useState(unsent);
  const editing =
    selection?.key === thread?.key ? (selection?.comment ?? null) : null;
  const [revision, setRevision] = useState(0);
  const [withdrawError, setWithdrawError] = useState(false);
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
      (!comment.toRequester || thread.rows?.viewer.may_message_requester)
        ? () => setEditing({ key: thread.key, comment })
        : undefined,
    withdraw: (comment: CommentView) =>
      thread && mayWrite && comment.mayWithdraw
        ? async () => {
            if (!window.confirm(t("web.comments.confirmWithdraw"))) return;
            const result = await thread.write(
              { id: crypto.randomUUID(), kind: "withdraw" },
              comment.id,
            );
            setWithdrawError(!result.ok);
            if (!result.ok) return;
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
