import { t } from "@hum/i18n/web";
import {
  auditActivityName,
  auditEntryTitle,
  type CommentActivityItem,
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
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Select } from "@/select.tsx";
import {
  type ActivityPlace,
  type ActivityReturn,
  anchorFor,
  findAnchor,
  hasAnchor,
  linksTo,
  restoreStep,
  returnKind,
} from "../activity-return.ts";
import {
  activityLinks,
  focusedEntry,
  placeHead,
  placeLink,
  placeNearest,
  placeOfLink,
  ruleLink,
  scrollParent,
} from "../activity-return-dom.ts";
import { writeSignal } from "../api-call.ts";
import type { AuditApi, AuditEntryView } from "../audit-api.ts";
import { recordGoneText, auditCopy as words } from "../audit-copy.ts";
import {
  type ActivityTable,
  activityAsk,
  activityFilter,
  activityKinds,
  activityTotal,
  EMPTY_TRAIL,
  failureEffect,
  groupBySiteDay,
  maySeeActivity,
  type RecordRef,
  recordGone,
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
import {
  type RequestWayIn,
  type WayInLink,
  wayInNames,
} from "../request-ways-in-model.ts";
import type { ActivityOrigin } from "../shell/activity-history.ts";
import { Icon } from "../shell/Icon.tsx";
import { useAvailability } from "../useAvailability.ts";
import { ActivityEntry, ChangeEntry } from "./AuditEntry.tsx";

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
  /**
   * Opens a decided request's read-only view from a work order or an asset
   * (#764), with where its link sat for Going back (#768).
   */
  onOpenRequest?: (way: RequestWayIn, place?: ActivityPlace) => void;
  /**
   * Opens an automation rule (#1494), with where its name sat for Going back
   * (#768); only for who may build them.
   */
  onOpenRule?: (ruleId: string, from?: ActivityOrigin) => void;
  /** The Activity a browser Back or the crumb is putting back (#768). */
  returning?: ActivityReturn | null;
  onReturned?: (id: number) => void;
}

export const AuditContext = createContext<AuditContextValue | null>(null);

export interface RecordActivityState {
  thread: WebThread | null;
  table: ActivityTable;
  recordId: string;
  label: string;
  state: TrailState;
  /** Hum said the record isn't available: nothing of it shows. */
  gone: boolean;
  /** Which refusal that was (`pageRead`); null while it is asked again. */
  goneRead: number | null;
  kind: string | null;
  kinds: readonly string[];
  /** For `Activity · N`: every entry on the record, whatever kind is picked. */
  total: number | null;
  timeZone: string;
  online: boolean;
  setKind: (kind: string | null) => void;
  loadMore: () => void;
  retry: () => void;
  /** `retry` when no person asked. */
  readAgain: () => void;
  onOpenTrail?: () => void;
  /** Opens a request from this record's Activity, naming it by `source` (#764). */
  onOpenRequest?: (
    requestId: string,
    source: string,
    place?: ActivityPlace,
  ) => void;
  onOpenRule?: ((ruleId: string, place: ActivityPlace) => void) | undefined;
  /** Where to put this Activity back to, after Back from a request (#768). */
  returning: ActivityReturn | null;
  onReturned: (id: number) => void;
}

/**
 * One record's Activity from the audit trail, newest first, 50 at a time.
 * Null when the shell gives no audit trail or the role may not see it.
 * Every write Hum answers (`writeSignal`) loads it again, keeping what shows
 * until the new page answers. Only a read the person asked for says it's theirs.
 */
export function useRecordActivity(
  table: ActivityTable,
  recordId: string,
  label: string,
  enabled = true,
  initialKind: string | null = null,
): RecordActivityState | null {
  const context = useContext(AuditContext);
  const allowed =
    enabled && context !== null && maySeeActivity(context.session);
  const [kind, setKind] = useState<string | null>(initialKind);
  // Going back (#768): this record's Activity opens on the Kind it was left on.
  const returning =
    context?.returning &&
    recordId !== "" &&
    context.returning.table === table &&
    context.returning.recordId === recordId
      ? context.returning
      : null;
  const [kindFor, setKindFor] = useState<number | null>(null);
  if (returning && kindFor !== returning.id) {
    setKindFor(returning.id);
    setKind(returnKind(returning.kind, activityKinds(table)));
  }
  const [state, dispatch] = useReducer(trailReducer, EMPTY_TRAIL);
  const [allCount, setAllCount] = useState<{
    key: string;
    total: number;
    /** The ask it answers. */
    read: number;
  } | null>(null);
  const [reloads, setReloads] = useState({ asked: 0, again: 0 });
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
  const scope = context?.scope ?? "";
  const recordKey = requestKey(scope, activityFilter(table, recordId, null));
  // Without the role its scope ends in: a new role doesn't undo a refusal.
  const who = scope.split("/").slice(0, 3).join("/");
  const available = useAvailability(`${who} ${table} ${recordId}`, {
    reads: commentRef ? ["history", "comments"] : ["history"],
    together: table === "work_order",
  });
  const thread = useCommentThread(
    commentRef,
    {
      id: context?.scope.split("/")[1] ?? "",
      name: context?.session.person.name ?? "",
      roles: context?.session.rolesAt[context.session.currentSiteCode] ?? [],
    },
    scope,
    context?.online ?? false,
    writes,
    available,
  );
  const api = context?.api;
  const siteId = context?.siteId ?? "";
  const online = context?.online ?? false;
  const onSignedOut = context?.onSignedOut;
  const filter = activityFilter(table, recordId, kind);
  const key = requestKey(scope, filter);
  const ask = activityAsk(key, writes);
  const recordAsk = activityAsk(recordKey, writes);
  const current = useRef({ ask, available });
  current.current = { ask, available };
  /** The newest page this Activity took. */
  const newest = useRef(0);
  /** What the person last asked for, and the last of it Hum answered. */
  const opened = useRef("");
  const answered = useRef("");
  const latestThread = useRef(thread);
  latestThread.current = thread;
  const readAgain = useCallback(() => {
    setReloads((n) => ({ ...n, again: n.again + 1 }));
    if (latestThread.current?.gone) latestThread.current.reload();
  }, []);
  // A refusal takes every Kind, the count and any open entry with it.
  const dropped = available.dropped("history");
  const [cleared, setCleared] = useState({ recordKey, dropped });
  if (cleared.recordKey !== recordKey || cleared.dropped !== dropped) {
    setCleared({ recordKey, dropped });
    setAllCount(null);
    if (cleared.recordKey === recordKey) dispatch({ type: "gone", key });
  }
  const cursor = useRef<string | null>(null);
  cursor.current = state.key === key ? state.nextCursor : null;

  const fetchPage = useCallback(
    (append: boolean, automatic = false) => {
      if (!api || !allowed) return;
      const asking = opened.current;
      const wanted = activityFilter(table, recordId, kind);
      if (append && cursor.current) wanted.cursor = cursor.current;
      const read = available.ask();
      api.page(siteId, wanted, automatic).then((result) => {
        // It is about the record, whatever Kind was asked for.
        if (!result.ok && recordGone(result.error))
          return available.refuse("history", read);
        // A first page counts for the record wherever it lands, so an older
        // refusal can't undo it; only this opening's own page may show.
        const usable = append
          ? !available.refusedSince("history", read)
          : result.ok
            ? available.confirm("history", read)
            : available.usable("history", read);
        const { current: now } = current;
        if (now.ask !== ask || now.available !== available) return;
        if (!usable) {
          // Overtaken by an answer this Activity never saw: ask again.
          if (!append && !available.gone("history") && newest.current < read)
            readAgain();
          return;
        }
        if (result.ok) {
          answered.current = asking;
          if (!append) newest.current = read;
          dispatch({ type: "loaded", key, page: result.value, append });
          if (kind === null && !append)
            setAllCount({
              key: recordAsk,
              total: result.value.total,
              read,
            });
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
      available,
      onSignedOut,
      readAgain,
    ],
  );

  useEffect(() => {
    if (!allowed) return;
    dispatch({ type: "open", key });
    const own = `${key} ${reloads.asked}`;
    opened.current = own;
    fetchPage(false, answered.current === own);
  }, [allowed, key, fetchPage, reloads]);

  // Another view of the record brought it back: this one has nothing of it yet.
  const gone = available.gone("history");
  const wasGone = useRef(gone);
  useEffect(() => {
    if (
      wasGone.current &&
      !gone &&
      available.refusedSince("history", newest.current)
    )
      readAgain();
    wasGone.current = gone;
  }, [gone, available, readAgain]);

  // Comes back with the link: what loaded stays until the new page answers.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) readAgain();
    wasOnline.current = online;
  }, [online, readAgain]);

  if (!context || !allowed) return null;
  const kinds = activityKinds(table);
  const mine = state.key === key ? state : { ...EMPTY_TRAIL, key };
  const shownTotal = gone
    ? null
    : allCount?.key === recordAsk &&
        !available.refusedSince("history", allCount.read)
      ? allCount.total
      : kind === null && state.key === key && state.status === "loaded"
        ? state.total
        : null;
  const { onOpenTrail, onOpenRequest, onOpenRule, onReturned } = context;
  return {
    thread,
    table,
    recordId,
    label,
    state: gone ? { ...EMPTY_TRAIL, key, status: "failed" } : mine,
    gone,
    goneRead: gone && mine.status !== "loading" ? dropped : null,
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
    retry: () => {
      setReloads((n) => ({ ...n, asked: n.asked + 1 }));
      if (thread?.failed) thread.reload();
    },
    readAgain,
    onOpenTrail:
      onOpenTrail && table !== "pm"
        ? () => onOpenTrail({ id: recordId, table, label })
        : undefined,
    onOpenRequest:
      onOpenRequest && (table === "work_order" || table === "asset")
        ? (requestId, source, place) =>
            onOpenRequest(
              {
                requestId,
                source: { table, recordId, label: source },
              },
              place,
            )
        : undefined,
    onOpenRule: onOpenRule
      ? (ruleId, place) =>
          onOpenRule(
            ruleId,
            table === "work_order" || table === "asset" || table === "location"
              ? { source: { table, recordId }, place }
              : undefined,
          )
      : undefined,
    returning,
    onReturned: (id) => onReturned?.(id),
  };
}

type ActivityLine = CommentActivityItem<AuditEntryView>;

/** The links among these lines (#764), keyed by line, with their screen-reader names. */
function wayInLinks(
  lines: readonly ActivityLine[],
  timeZone: string,
): Map<ActivityLine, string> {
  const linked: { line: ActivityLine; link: WayInLink }[] = [];
  for (const line of lines) {
    if (line.kind === "carried")
      linked.push({
        line,
        link: {
          requestId: line.from.request_id,
          sentAt: line.from.sent_at,
          words: line.from.place,
          kind: "carried",
        },
      });
    else if (line.kind === "entry" && line.entry.request)
      linked.push({
        line,
        link: {
          requestId: line.entry.request.id,
          sentAt: line.entry.request.sentAt,
          words: auditEntryTitle(line.entry),
          kind: "decision",
        },
      });
  }
  const names = wayInNames(
    linked.map((l) => l.link),
    timeZone,
  );
  return new Map(linked.map((l, i) => [l.line, names[i] ?? ""]));
}

/** `From request · <place>` over a run of carried comments; a link to that request (#764). */
function CarriedLabel({
  label,
  name,
  onOpen,
}: {
  label: string;
  name: string | undefined;
  onOpen: (() => void) | undefined;
}) {
  return (
    <p className="comment-carried">
      {onOpen && name ? (
        // biome-ignore lint/a11y/useSemanticElements: the request view opens in the app and has no URL; #764 names it a link.
        <button
          type="button"
          role="link"
          className="request-way-in"
          aria-label={name}
          onClick={onOpen}
        >
          {label}
        </button>
      ) : (
        label
      )}
    </p>
  );
}

/** Shared kind selector for record timelines, including the isolated purchase fixture. */
export function ActivityKindSelect({
  kind,
  kinds,
  kindName,
  label,
  onChange,
  shortcuts = false,
}: {
  kind: string | null;
  kinds: readonly string[];
  kindName: (kind: string) => string;
  label: (kind: string | null) => string;
  onChange: (kind: string | null) => void;
  shortcuts?: boolean;
}) {
  return (
    <label
      className="audit-chip audit-kind-chip"
      title={label(kind)}
      data-active={kind !== null && !(shortcuts && kind === "Comments")}
    >
      <Icon id="filter" size={14} />
      <span className="audit-chip-text" aria-hidden="true">
        {shortcuts && (kind === null || kind === "Comments") ? (
          <>
            <span className="activity-filter-label">
              {t("web.activity.filter")}
            </span>
            <span className="activity-filter-value">{label(kind)}</span>
          </>
        ) : kind === null ? (
          label(null)
        ) : shortcuts ? (
          label(kind)
        ) : (
          kindName(kind)
        )}
      </span>
      <Select
        aria-label={words.kind}
        value={kind ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{label(null)}</option>
        {kinds.map((k) => (
          <option key={k} value={k}>
            {label(k)}
          </option>
        ))}
      </Select>
      <Icon id="chevron-down" size={iconSize.compact} />
    </label>
  );
}

function KindMenu({
  activity,
  onChange,
}: {
  activity: RecordActivityState;
  onChange: RecordActivityState["setKind"];
}) {
  const { kinds, kind, state } = activity;
  if (kinds.length === 0) return null;
  const all = activity.total;
  const count = (k: string | null) =>
    k === null
      ? all
      : k === "Comments"
        ? (activity.thread?.comments.length ?? 0)
        : (state.activityCounts[k] ?? 0);
  const label = (k: string | null) => {
    const n = count(k);
    const name = k === null ? words.all : auditActivityName(k);
    return n === null ? name : `${name} ${n.toLocaleString("en-US")}`;
  };
  return (
    <div className="activity-tools">
      {activity.thread ? (
        <fieldset className="comment-kind-chips">
          <legend className="sr-only">{words.kind}</legend>
          {[null, ...kinds.filter((k) => k === "Comments")].map((k) => (
            <button
              type="button"
              key={k ?? ""}
              className="activity-shortcut"
              aria-pressed={kind === k}
              onClick={() => onChange(k)}
            >
              {k === null ? words.all : auditActivityName(k)}{" "}
              <span>{count(k)?.toLocaleString("en-US")}</span>
            </button>
          ))}
        </fieldset>
      ) : null}
      <ActivityKindSelect
        kind={kind}
        kinds={kinds}
        kindName={auditActivityName}
        label={label}
        onChange={onChange}
        shortcuts={!!activity.thread}
      />
    </div>
  );
}

/** `Details | Activity · N`'s Activity panel: the site trail's entry layout. */
export function RecordActivity({
  activity,
  noteOf,
  trailChevron = false,
  helper,
  landing = null,
  onUnfold,
  onDraftChange,
  requestSource,
  limit,
  composing,
  onComposed,
}: {
  activity: RecordActivityState;
  /** Shows only this many of the latest lines, until a Kind is chosen. */
  limit?: number | undefined;
  /** Whether the comment field is open; left out, it always is. */
  composing?: boolean | undefined;
  /** The open field posted, or its edit was given up. */
  onComposed?: (() => void) | undefined;
  /** The request view's crumb word for this record: its code or its name (#764). */
  requestSource?: string;
  /** A muted line the record adds under an entry, such as `Hum gave Priority 2`. */
  noteOf?: (entry: AuditEntryView) => string | null;
  /** `Open in audit trail` ends with a chevron (the Sites rail, B7). */
  trailChevron?: boolean;
  /** A line under the composer, shown only with it: who sees a comment (#706). */
  helper?: string;
  /** The comment a mention opened the record on, and whether it is still tinted (#706). */
  landing?: { id: string; tinted: boolean } | null;
  onDraftChange?: (typed: boolean) => void;
  /** A return (#768) landed on an entry past `limit`: folding it away would lose focus. */
  onUnfold?: () => void;
}) {
  const { state, kind, label } = activity;
  const now = new Date();
  const controls = useCommentControls(activity.thread);
  const [wide, setWide] = useState(false);
  const resizeLabel = t(wide ? "web.activity.narrow" : "web.activity.wide");
  const headRef = useRef<HTMLDivElement>(null);
  const thread = activity.thread;
  // When both reads fail, one failure shows, with one Try again for both.
  // Comments Hum said aren't available say so, whatever failed beside them.
  const bothFailed =
    state.status === "failed" &&
    !!thread?.failed &&
    !thread.rows &&
    !thread.gone;
  const showComments =
    thread && !bothFailed && (kind === null || kind === "Comments");
  const combined = commentActivity(
    kind === "Comments" ? [] : state.entries,
    showComments ? thread.comments : [],
    shownTime,
  );
  const composerOpen = composing !== false || controls.editing !== null;
  const { returning } = activity;
  // The name of the rule that raised the record is above, not in a line here.
  const target =
    returning && returning.anchor.kind !== "raised"
      ? { ...returning, anchor: returning.anchor }
      : null;
  useEffect(() => {
    if (composing !== undefined && composerOpen)
      headRef.current?.parentElement
        ?.querySelector<HTMLElement>(".comment-compose textarea")
        ?.focus();
  }, [composing, composerOpen]);
  const short = limit !== undefined && kind === null && target === null;
  const listed = short ? combined.slice(0, limit) : combined;
  const days = groupBySiteDay(listed, activity.timeZone, now, (line) =>
    line.kind === "entry"
      ? shownTime(line.entry)
      : line.kind === "comment"
        ? line.comment.madeAt
        : (line.comments[0]?.madeAt ?? ""),
  );
  const head = (
    <div
      ref={headRef}
      className="audit-activity-head"
      data-short={short || undefined}
    >
      <KindMenu
        activity={activity}
        onChange={(next) => {
          const head = headRef.current;
          if (head) {
            const area = scrollParent(head);
            if (
              area.classList.contains("rail-body") ||
              area.classList.contains("wo-record-right")
            )
              area.scrollTop = 0;
          }
          activity.setKind(next);
        }}
      />
      {days.length > 0 ? (
        <label className="activity-jump" title={t("web.activity.jump")}>
          <Icon id="calendar" size={16} />
          <Select
            aria-label={t("web.activity.jump")}
            value=""
            onChange={(e) => {
              const target =
                headRef.current?.parentElement?.querySelectorAll<HTMLElement>(
                  ".activity-day",
                )[e.currentTarget.selectedIndex - 1];
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: "start" });
            }}
          >
            <option value="" disabled>
              {t("web.activity.jump")}
            </option>
            {days.map((day) => (
              <option key={day.key} value={day.key}>
                {day.label} · {day.key.slice(0, 4)}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      <button
        type="button"
        className="activity-resize"
        aria-label={resizeLabel}
        title={resizeLabel}
        data-wide={wide}
        onClick={() => setWide(!wide)}
      >
        <Icon id={wide ? "shrink" : "expand"} size={15} />
      </button>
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
  // Each link opens its own line's request and keeps where it sat (#768):
  // the line names the event or carried run, the link's place on screen its height.
  const linked = combined.filter(linksTo);
  const openRequest =
    activity.onOpenRequest && requestSource
      ? (line: ActivityLine) => () => {
          const anchor = anchorFor(line);
          if (!anchor) return;
          const head = headRef.current;
          const link = head
            ? activityLinks(head)[linked.indexOf(line)]
            : undefined;
          activity.onOpenRequest?.(
            anchor.requestId,
            requestSource,
            link ? { kind, anchor, ...placeOfLink(link) } : undefined,
          );
        }
      : null;
  const names = openRequest
    ? wayInLinks(combined, activity.timeZone)
    : new Map<ActivityLine, string>();
  // Going back (#768): once the list is in, the opened link returns to its
  // height with focus on it, older pages loading until its event shows.
  const threadShown = !!thread && (kind === null || kind === "Comments");
  const entriesShown = kind !== "Comments";
  const threadRows = thread?.rows ?? null;
  // A failure the return waits on always shows, with its Try again online
  // and loading again by itself on reconnect.
  const entriesFailed = entriesShown && state.status === "failed";
  const step = target
    ? restoreStep({
        found: hasAnchor(combined, target.anchor),
        loading:
          (threadShown && threadRows === null && !thread?.failed) ||
          (entriesShown && state.status === "loading"),
        failed:
          (threadShown && threadRows === null && !!thread?.failed) ||
          entriesFailed,
        hasMore: entriesShown && state.nextCursor !== null,
        more: state.more,
      })
    : null;
  const failedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const head = headRef.current;
    if (!target || !head || step === null || step === "wait") return;
    if (step === "failed") {
      // Once per return: a Try again that fails again keeps its focus.
      if (failedAt.current !== target.id) placeHead(head);
      failedAt.current = target.id;
      return;
    }
    if (step === "more") return activity.loadMore();
    const link =
      step === "place"
        ? target.anchor.kind === "rule"
          ? ruleLink(head, target.anchor.entryId)
          : activityLinks(head)[findAnchor(combined, target.anchor)]
        : undefined;
    if (link) placeLink(link, target.offset);
    else placeNearest(head, target);
    if (limit !== undefined && focusedEntry(head) >= limit) onUnfold?.();
    activity.onReturned(target.id);
  });
  const carriedLabel = (line: Extract<ActivityLine, { kind: "carried" }>) => (
    <CarriedLabel
      label={line.label}
      name={names.get(line)}
      onOpen={openRequest?.(line)}
    />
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
      brief={short}
    />
  );
  const composerBox =
    thread && composerOpen ? (
      <CommentComposer
        key={`${thread.key}:${controls.editing?.id ?? "new"}:${controls.revision}`}
        thread={thread}
        label={label}
        edit={controls.editing}
        closeEdit={() => {
          controls.clear();
          onComposed?.();
        }}
        onDraftChange={onDraftChange}
      />
    ) : null;
  // The helper sits under the composer, and the two pin together (#706).
  const composer =
    thread && helper && (thread.rows?.viewer.may_comment || thread.gone) ? (
      // Keyed, so the box and its caret stay when what is above it goes.
      <div className="comment-foot" key="foot">
        {composerBox}
        {thread.gone ? null : (
          <p className="comment-meta comment-helper">{helper}</p>
        )}
      </div>
    ) : (
      composerBox
    );
  if (activity.gone)
    return (
      <>
        <div
          className="at-rail-failed"
          role="alert"
          data-record-gone
          tabIndex={-1}
        >
          <p>{recordGoneText(activity.table)}</p>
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
        {composer}
      </>
    );
  if (kind === "Comments" && combined.length === 0)
    return (
      <>
        {head}
        {thread ? <CommentThreadState thread={thread} /> : null}
        {composer}
      </>
    );
  if (state.status === "loading" && !showComments)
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
        {composer}
      </>
    );
  // Hum's answer about the comments stands for what failed beside them.
  if (entriesFailed && showComments && thread.gone)
    return (
      <>
        {head}
        <CommentThreadState thread={{ ...thread, reload: activity.retry }} />
        {composer}
      </>
    );
  const entriesFailure = entriesFailed ? (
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
  ) : null;
  if (entriesFailed && !thread)
    return (
      <>
        {head}
        {entriesFailure}
      </>
    );
  if (state.entries.length === 0 && !showComments && !entriesFailed)
    return (
      <>
        {head}
        {kind ? (
          <div className="audit-empty-kind">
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
        {composer}
      </>
    );
  return (
    <>
      {head}
      {showComments ? <CommentThreadState thread={thread} /> : null}
      {/* Beside a thread too, shown or hidden by the Kind (asset Work). */}
      {entriesFailure}
      {controls.withdrawError ? (
        <p role="status" className="comment-meta">
          {t("web.comments.writeFailed")}
        </p>
      ) : null}
      {days.map((day) => (
        <section className="activity-group" key={day.key}>
          <h3 className="activity-day" tabIndex={-1}>
            {day.label}
          </h3>
          <ol
            className="audit-activity"
            aria-label={words.activityLabel(label)}
          >
            {day.entries.map((line) => {
              if (line.kind === "comment")
                return (
                  <li key={line.comment.id}>{commentRow(line.comment)}</li>
                );
              if (line.kind === "carried")
                return (
                  <li key={line.comments[0]?.id}>
                    {carriedLabel(line)}
                    {line.comments.map(commentRow)}
                  </li>
                );
              const entry = line.entry;
              const name = names.get(line);
              if (activity.table === "request" && entry.request)
                return (
                  <ChangeEntry
                    key={entry.id}
                    entry={entry}
                    state={entry.request.state}
                    timeZone={activity.timeZone}
                  />
                );
              return (
                <ActivityEntry
                  key={entry.id}
                  entry={entry}
                  timeZone={activity.timeZone}
                  now={now}
                  related={
                    short && entry.code === requestSource
                      ? false
                      : entry.table !== activity.table ||
                        entry.recordId !== activity.recordId
                  }
                  note={noteOf?.(entry) ?? null}
                  link={
                    entry.request && openRequest && name
                      ? { name, onOpen: openRequest(line) }
                      : null
                  }
                  onOpenRule={
                    activity.onOpenRule
                      ? (ruleId, link) =>
                          activity.onOpenRule?.(ruleId, {
                            kind,
                            anchor: { kind: "rule", entryId: entry.id },
                            ...placeOfLink(link),
                          })
                      : undefined
                  }
                  brief={short}
                />
              );
            })}
          </ol>
        </section>
      ))}
      {!short && kind !== "Comments" && state.nextCursor !== null ? (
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
  table: ActivityTable;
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
