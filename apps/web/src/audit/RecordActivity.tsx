import { t } from "@hum/i18n/web";
import {
  auditActivityName,
  type CommentRecordRef,
  commentActivity,
  type Session,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { writeSignal } from "../api-call.ts";
import type { AuditApi, AuditEntryView, AuditTable } from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import {
  activityAsk,
  activityFilter,
  activityKinds,
  activityTotal,
  EMPTY_TRAIL,
  failureEffect,
  maySeeActivity,
  type RecordRef,
  requestKey,
  shownTime,
  type TrailState,
  trailReducer,
} from "../audit-model.ts";
import {
  CommentComposer,
  CommentRow,
  CommentThreadState,
  useCommentControls,
  useCommentThread,
  type WebThread,
} from "../comments/Thread.tsx";
import { Icon } from "../shell/Icon.tsx";
import { ActivityEntry } from "./AuditEntry.tsx";

/** What a record's Activity needs from the shell; absent, rails keep their own lists. */
export interface AuditContextValue {
  api: AuditApi;
  session: Session;
  /** `<organisation>/<person>/<site>`: answers never cross it. */
  scope: string;
  siteId: string;
  timeZone: string;
  online: boolean;
  onSignedOut: () => void;
  /** Opens `Manage › Audit trail` on this record; only for Manager and Admin. */
  onOpenTrail?: (record: RecordRef) => void;
}

export const AuditContext = createContext<AuditContextValue | null>(null);

export interface RecordActivityState {
  thread: WebThread | null;
  table: AuditTable;
  recordId: string;
  label: string;
  state: TrailState;
  kind: string | null;
  kinds: readonly string[];
  /** For `Activity · N`: every entry on the record, whatever kind is picked. */
  total: number | null;
  timeZone: string;
  online: boolean;
  setKind: (kind: string | null) => void;
  loadMore: () => void;
  retry: () => void;
  onOpenTrail?: () => void;
}

/**
 * One record's Activity from the audit trail, newest first, 50 at a time.
 * Null when the shell gives no audit trail or the role may not see it.
 * Every write Hum answers (`writeSignal`) loads it again, keeping what shows
 * until the new page answers.
 */
export function useRecordActivity(
  table: AuditTable,
  recordId: string,
  label: string,
  enabled = true,
  initialKind: string | null = null,
): RecordActivityState | null {
  const context = useContext(AuditContext);
  const allowed =
    enabled && context !== null && maySeeActivity(context.session);
  const [kind, setKind] = useState<string | null>(initialKind);
  const [state, dispatch] = useReducer(trailReducer, EMPTY_TRAIL);
  const [allCount, setAllCount] = useState<{
    key: string;
    total: number;
  } | null>(null);
  const [reloads, setReloads] = useState(0);
  const writes = useSyncExternalStore(
    writeSignal.subscribe,
    writeSignal.current,
  );

  const commentRef: CommentRecordRef | null =
    allowed &&
    recordId &&
    (table === "work_order" || table === "asset" || table === "request")
      ? { table, id: recordId }
      : null;
  const thread = useCommentThread(
    commentRef,
    {
      id: context?.scope.split("/")[1] ?? "",
      name: context?.session.person.name ?? "",
      roles: context?.session.rolesAt[context.session.currentSiteCode] ?? [],
    },
    context?.scope ?? "",
    context?.online ?? false,
    writes,
  );
  const api = context?.api;
  const scope = context?.scope ?? "";
  const siteId = context?.siteId ?? "";
  const online = context?.online ?? false;
  const onSignedOut = context?.onSignedOut;
  const filter = activityFilter(table, recordId, kind);
  const key = requestKey(scope, filter);
  const ask = activityAsk(key, writes);
  const recordAsk = activityAsk(
    requestKey(scope, activityFilter(table, recordId, null)),
    writes,
  );
  const currentAsk = useRef(ask);
  currentAsk.current = ask;
  const cursor = useRef<string | null>(null);
  cursor.current = state.key === key ? state.nextCursor : null;

  const fetchPage = useCallback(
    (append: boolean) => {
      if (!api || !allowed) return;
      const wanted = activityFilter(table, recordId, kind);
      if (append && cursor.current) wanted.cursor = cursor.current;
      api.page(siteId, wanted).then((result) => {
        if (currentAsk.current !== ask) return;
        if (result.ok) {
          dispatch({ type: "loaded", key, page: result.value, append });
          if (kind === null && !append)
            setAllCount({ key: recordAsk, total: result.value.total });
          return;
        }
        if (failureEffect(result.error) === "signed_out") onSignedOut?.();
        dispatch({ type: "failed", key, append });
      });
    },
    [
      api,
      allowed,
      siteId,
      table,
      recordId,
      kind,
      key,
      ask,
      recordAsk,
      onSignedOut,
    ],
  );

  useEffect(() => {
    void reloads;
    if (!allowed) return;
    dispatch({ type: "open", key });
    fetchPage(false);
  }, [allowed, key, fetchPage, reloads]);

  // Comes back with the link: what loaded stays until the new page answers.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) setReloads((n) => n + 1);
    wasOnline.current = online;
  }, [online]);

  if (!context || !allowed) return null;
  const kinds = activityKinds(table);
  const shownTotal =
    allCount?.key === recordAsk
      ? allCount.total
      : kind === null && state.key === key && state.status === "loaded"
        ? state.total
        : null;
  const { onOpenTrail } = context;
  return {
    thread,
    table,
    recordId,
    label,
    state: state.key === key ? state : { ...EMPTY_TRAIL, key },
    kind,
    kinds,
    total:
      shownTotal === null
        ? null
        : activityTotal(state.activityCounts, kinds, shownTotal) +
          (thread?.comments.length ?? 0),
    timeZone: state.timeZone ?? context.timeZone,
    online,
    setKind,
    loadMore: () => {
      dispatch({ type: "more", key });
      fetchPage(true);
    },
    retry: () => setReloads((n) => n + 1),
    onOpenTrail: onOpenTrail
      ? () => onOpenTrail({ id: recordId, table, label })
      : undefined,
  };
}

function KindMenu({ activity }: { activity: RecordActivityState }) {
  const { kinds, kind, state } = activity;
  if (kinds.length === 0) return null;
  const all = activity.total;
  const label = (k: string | null) => {
    const n =
      k === null
        ? all
        : k === "Comments"
          ? (activity.thread?.comments.length ?? 0)
          : (state.activityCounts[k] ?? 0);
    const name = k === null ? words.all : auditActivityName(k);
    return n === null ? name : `${name} ${n.toLocaleString("en-US")}`;
  };
  return (
    <>
      {activity.thread ? (
        <fieldset className="comment-kind-chips">
          <legend className="sr-only">{words.kind}</legend>
          {[null, ...kinds].map((k) => (
            <button
              type="button"
              key={k ?? ""}
              className="audit-chip"
              aria-pressed={kind === k}
              onClick={() => activity.setKind(k)}
            >
              {label(k)}
            </button>
          ))}
        </fieldset>
      ) : null}
      <label
        className={`audit-chip audit-kind-chip${activity.thread ? " comment-kind-menu" : ""}`}
      >
        <span className="audit-chip-text" aria-hidden="true">
          {words.kindChip(kind === null ? null : auditActivityName(kind))}
        </span>
        <select
          aria-label={words.kind}
          value={kind ?? ""}
          onChange={(e) => activity.setKind(e.target.value || null)}
        >
          <option value="">{label(null)}</option>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {label(k)}
            </option>
          ))}
        </select>
        <Icon id="chevron-down" size={iconSize.compact} />
      </label>
    </>
  );
}

/** `Details | Activity · N`'s Activity panel: the site trail's entry layout. */
export function RecordActivity({
  activity,
  noteOf,
  trailChevron = false,
  helper,
  landing = null,
  onDraftChange,
}: {
  activity: RecordActivityState;
  /** A muted line the record adds under an entry, such as `Hum gave Priority 2`. */
  noteOf?: (entry: AuditEntryView) => string | null;
  /** `Open in audit trail` ends with a chevron (the Sites rail, B7). */
  trailChevron?: boolean;
  /** A line under the composer, shown only with it: who sees a comment (#706). */
  helper?: string;
  /** The comment a mention opened the record on, and whether it is still tinted (#706). */
  landing?: { id: string; tinted: boolean } | null;
  onDraftChange?: (typed: boolean) => void;
}) {
  const { state, kind, label } = activity;
  const now = new Date();
  const controls = useCommentControls(activity.thread);
  const head = (
    <div className="audit-activity-head">
      <KindMenu activity={activity} />
      {activity.onOpenTrail ? (
        <button
          type="button"
          className={`audit-link${trailChevron ? " has-chevron" : ""}`}
          onClick={activity.onOpenTrail}
        >
          {words.openInTrail}
          {trailChevron ? <Icon id="chevron-right" size={14} /> : null}
        </button>
      ) : null}
    </div>
  );
  const thread = activity.thread;
  const showComments = thread && (kind === null || kind === "Comments");
  const combined = commentActivity(
    kind === "Comments" ? [] : state.entries,
    showComments ? thread.comments : [],
    shownTime,
  );
  const commentRow = (comment: WebThread["comments"][number]) => (
    <CommentRow
      comment={comment}
      zone={activity.timeZone}
      key={comment.id}
      edit={controls.edit(comment)}
      withdraw={controls.withdraw(comment)}
      landed={comment.id === landing?.id}
      tinted={comment.id === landing?.id && landing.tinted}
    />
  );
  const composerBox = thread ? (
    <CommentComposer
      key={`${thread.key}:${controls.editing?.id ?? "new"}:${controls.revision}`}
      thread={thread}
      label={label}
      edit={controls.editing}
      closeEdit={controls.clear}
      onDraftChange={onDraftChange}
    />
  ) : null;
  // The helper sits under the composer, and the two pin together (#706).
  const composer =
    thread && helper && thread.rows?.viewer.may_comment ? (
      <div className="comment-foot">
        {composerBox}
        <p className="comment-meta comment-helper">{helper}</p>
      </div>
    ) : (
      composerBox
    );
  if (kind === "Comments")
    return (
      <>
        {head}
        {thread ? <CommentThreadState thread={thread} /> : null}
        {combined.map((line) =>
          line.kind === "comment" ? (
            commentRow(line.comment)
          ) : line.kind === "carried" ? (
            <div key={line.comments[0]?.id}>
              <p className="comment-carried">{line.label}</p>
              {line.comments.map(commentRow)}
            </div>
          ) : null,
        )}
        {composer}
      </>
    );
  if (state.status === "loading" && !thread)
    return (
      <>
        {head}
        <div
          className="audit-activity-skeleton"
          role="status"
          aria-busy="true"
          aria-label={words.activityLoading}
        >
          {[180, 140, 200].map((w) => (
            <span key={w} className="hum-skeleton" style={{ width: w }} />
          ))}
        </div>
      </>
    );
  if (state.status === "failed" && !thread)
    return (
      <>
        {head}
        <div className="at-rail-failed" role="alert">
          <p>{words.activityFailed}</p>
          {activity.online ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={activity.retry}
            >
              {words.tryAgain}
            </button>
          ) : null}
        </div>
      </>
    );
  if (state.entries.length === 0 && !thread)
    return (
      <>
        {head}
        {kind ? (
          <div className="audit-empty-kind">
            <span className="audit-empty-icon" aria-hidden="true">
              <Icon id="filter" size={16} />
            </span>
            <p className="audit-empty-title">{words.emptyKindTitle}</p>
            <p className="audit-empty-body">{words.emptyKind(kind, label)}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => activity.setKind(null)}
            >
              {words.showAll}
            </button>
          </div>
        ) : (
          <p className="at-rail-sub">{words.noActivity}</p>
        )}
      </>
    );
  return (
    <>
      {head}
      {showComments ? <CommentThreadState thread={thread} /> : null}
      {controls.withdrawError ? (
        <p role="status" className="comment-meta">
          {t("web.comments.writeFailed")}
        </p>
      ) : null}
      <ol className="audit-activity" aria-label={words.activityLabel(label)}>
        {combined.map((line) => {
          if (line.kind === "comment")
            return <li key={line.comment.id}>{commentRow(line.comment)}</li>;
          if (line.kind === "carried")
            return (
              <li key={line.comments[0]?.id}>
                <p className="comment-carried">{line.label}</p>
                {line.comments.map(commentRow)}
              </li>
            );
          const entry = line.entry;
          return (
            <ActivityEntry
              key={entry.id}
              entry={entry}
              timeZone={activity.timeZone}
              now={now}
              note={noteOf?.(entry) ?? null}
            />
          );
        })}
      </ol>
      {state.nextCursor !== null ? (
        state.more === "failed" ? (
          <div className="audit-activity-more" role="alert">
            <p>{words.olderFailed}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={activity.loadMore}
            >
              {words.tryAgain}
            </button>
          </div>
        ) : activity.online ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary audit-activity-more"
            aria-busy={state.more === "loading" ? true : undefined}
            disabled={state.more === "loading"}
            onClick={activity.loadMore}
          >
            {state.more === "loading" ? words.loading : words.loadOlder}
          </button>
        ) : (
          <p className="at-rail-sub">{words.olderOffline}</p>
        )
      ) : null}
      {composer}
    </>
  );
}

/**
 * `Activity · N` for a record page with no Details rail of its own (person,
 * site): a 260px rail on wide screens, a section under the page otherwise.
 */
export function ActivityPanel({
  table,
  recordId,
  label,
  rail,
  trailChevron,
}: {
  table: AuditTable;
  recordId: string;
  label: string;
  rail: boolean;
  trailChevron?: boolean;
}) {
  const activity = useRecordActivity(table, recordId, label);
  if (!activity) return null;
  const title =
    activity.total === null
      ? words.activity
      : words.activityCount(activity.total);
  return rail ? (
    <aside
      className="shell-rail audit-record-rail"
      aria-label={words.activityLabel(label)}
    >
      <div className="rail-head">
        <h2 className="audit-rail-heading">{title}</h2>
      </div>
      <div className="rail-body">
        <RecordActivity activity={activity} trailChevron={trailChevron} />
      </div>
    </aside>
  ) : (
    <section
      className="audit-record-section"
      aria-label={words.activityLabel(label)}
    >
      <h2 className="audit-rail-heading">{title}</h2>
      <RecordActivity activity={activity} trailChevron={trailChevron} />
    </section>
  );
}
