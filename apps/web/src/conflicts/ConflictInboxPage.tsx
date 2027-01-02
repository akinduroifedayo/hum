import { t } from "@hum/i18n/web";
import {
  type ConflictDetail,
  codeDifference,
  conflictFieldLabel,
  correctedValue,
  correctionFor,
  creditedWords,
  dayWithYear,
  isApprovalHold,
  isDay,
  type Keep,
  type LocationTree,
  type MovementReviewDecision,
  recheckWords,
  siteToday,
  UNDO_HOLD_MS,
} from "@hum/session";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Badge } from "@/badge.tsx";
import { DateField } from "@/date-field.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import type { AgentProposalsApi } from "../agent-proposals-api.ts";
import { proposalsCopy } from "../agent-proposals-copy.ts";
import type { ApprovalsApi } from "../approvals-api.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import type { InboxChange, InboxRefusal } from "../conflicts-api.ts";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import {
  answerSettled,
  conflictTime as clock,
  deviceLabel,
  type Hold,
  holdSettled,
  type InboxItem,
  inboxKey,
  inboxKeyOn,
  inboxScreen,
  madeAt,
  okChange,
  parentChoices,
  parentOf,
  queueOf,
  refusalName,
  refusalReason,
  refusalText,
  refusalWhy,
  type Scope,
  type Settled,
  settleChange,
  settledHeld,
  settledLeft,
  startSettled,
  TOP_LEVEL,
  undoChange,
} from "../conflicts-model.ts";
import type { Notifications } from "../notifications/useNotifications.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import {
  acceptsAsNote,
  decisionChange,
  decisionRefusalText,
  type RecordFilter,
  type ReviewItem,
  reviewQueueOf,
  sentForReview,
  type WhyLateFilter,
} from "../review-model.ts";
import { decidedText, startDecided } from "../review-undo.ts";
import { onChoice } from "../segments.ts";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, QuietLine } from "../shell/States.tsx";
import type { NotifyStaleProposal, ToastAction } from "../shell/Toast.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useInlineForm } from "../shell/useInlineForm.ts";
import { useSender } from "../shell/useSender.ts";
import type { Layout } from "../shell-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { AgentProposalsInbox } from "./AgentProposalsInbox.tsx";
import { ApprovalsInbox } from "./ApprovalsInbox.tsx";
import { RefusalSheet } from "./RefusalSheet.tsx";
import { ReviewRows, ReviewSheet, ReviewTimeline } from "./ReviewQueue.tsx";
import {
  isCode,
  NeedsReviewPill,
  NoCode,
  RowSecond,
  SaveProblem,
  SheetHead,
  SheetTitle,
} from "./SheetParts.tsx";
import { holdHandlers, UndoToast } from "./UndoToast.tsx";
import type { Approvals } from "./useApprovals.ts";
import type { Conflicts, SendAnswer } from "./useConflicts.ts";
import { useDecisionUndo } from "./useDecisionUndo.ts";

type Clash = Extract<InboxItem, { kind: "clash" }>;
type Late = Extract<InboxItem, { kind: "settled_first" }>;

function shown(
  value: unknown,
  nameOf: (id: string) => string | undefined,
): string {
  if (value === null || value === undefined || value === "") return copy.none;
  if (typeof value === "string")
    return nameOf(value) ?? (isDay(value) ? dayWithYear(value) : value);
  // A list of people (#157): their names, in order.
  if (Array.isArray(value))
    return value.length === 0
      ? copy.none
      : value.map((v) => shown(v, nameOf)).join(", ");
  if (typeof value === "object")
    return Object.entries(value)
      .map(([k, v]) => `${nameOf(k) ?? k}: ${shown(v, nameOf)}`)
      .join("\n");
  return String(value);
}

/**
 * The web Conflict Inbox (#76, DESIGN.md "Conflict Inbox (#57)"): queue
 * tray, work sheet and rail. Choices go through sync push, as on phones.
 * Supervisors, Managers and Admins switch to the Review queue (#77).
 *
 * Compact web (below 1280px) shows the list as its own screen and pushes
 * one item's detail over it (`inboxScreen`), like the phone Inbox. The
 * page stays mounted across both, so the segment, chips, filters and
 * selection are the same state the list left; `‹ Inbox` puts back the
 * list's scroll and focuses the row of the item last shown. Leaving
 * compact drops the push, and a detail with nothing left to show falls
 * back to the list.
 */
export function ConflictInboxPage({
  conflicts,
  personId,
  deviceId,
  layout,
  timeZone,
  locationTree,
  siteName,
  online,
  opening,
  onOpened,
  nameOf,
  notify,
  onOpenRecord,
  approvals,
  proposals,
}: {
  conflicts: Conflicts;
  personId: string;
  deviceId: string;
  layout: Layout;
  timeZone: string;
  locationTree: LocationTree;
  siteName: string;
  online: boolean;
  /** The item a record's `Settle in Conflict Inbox` asked for. */
  opening: string | null;
  onOpened: () => void;
  nameOf: (id: string) => string | undefined;
  notify: (message: string, done?: boolean, action?: ToastAction) => void;
  onOpenRecord: (table: string, id: string, step?: string) => void;
  /** Work orders waiting for approval (#1488), absent for who can't be asked. */
  approvals?: {
    api: ApprovalsApi;
    queue: Approvals;
    siteId: string;
    /** What opened this queue: one item, or the queue itself (`id` null). */
    opening: { id: string | null } | null;
    onOpenOrder: (orderId: string, approvalId: string) => void;
    counts: Pick<Notifications, "reloadCounts" | "answeringApproval">;
    onOpened: () => void;
    onSignedOut: () => void;
  };
  /** Outside agents' proposals (#572); a null count hides the segment. */
  proposals?: {
    api: AgentProposalsApi;
    count: number | null;
    siteId: string;
    workOrders?: Pick<WorkOrdersApi, "list">;
    notifyStale?: NotifyStaleProposal;
    onCountsChanged: () => void;
  };
}) {
  const { load, view, send, holdUndo } = conflicts;
  const [scope, setScope] = useState<Scope>("everyone");
  const [selected, setSelected] = useState<string | null>(null);
  const [settled, setSettledState] = useState<Settled | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [correcting, setCorrecting] = useState(false);
  const [unsaved, setUnsaved] = useState<{ id: string; text: string } | null>(
    null,
  );
  const show = useCallback((v: unknown) => shown(v, nameOf), [nameOf]);
  const queue = useMemo(
    () => (view ? queueOf(view, personId, scope) : null),
    [view, personId, scope],
  );
  const items = queue?.items ?? [];
  const index = items.findIndex((i) => i.id === selected);
  const item = index >= 0 ? items[index] : items[0];
  const [mode, setMode] = useState<
    "needs_review" | "review_queue" | "approvals" | "agent_proposals"
  >(approvals?.opening ? "approvals" : "needs_review");
  const approving = mode === "approvals" && approvals !== undefined;
  const proposing =
    mode === "agent_proposals" &&
    proposals !== undefined &&
    proposals.count !== null;
  const [why, setWhy] = useState<WhyLateFilter>("any");
  const [recordFilter, setRecordFilter] = useState<RecordFilter>("any");
  const [reviewSelected, setReviewSelected] = useState<string | null>(null);
  const mayReview = view?.sees_all === true;
  const review = useMemo(
    () =>
      mayReview
        ? reviewQueueOf(view, why, recordFilter)
        : sentForReview(view, personId, why, recordFilter),
    [view, personId, mayReview, why, recordFilter],
  );
  const showReview = mayReview || review.total > 0;
  const reviewing = mode === "review_queue" && showReview;
  const reviewIndex = review.items.findIndex(
    (i) => i.entry.id === reviewSelected,
  );
  const reviewItem =
    reviewIndex >= 0 ? review.items[reviewIndex] : review.items[0];
  const shownId = reviewing ? reviewItem?.entry.id : item?.id;

  // Compact web: the list is one screen and an item's detail is pushed.
  const compact = layout === "compact";
  const [pushed, setPushed] = useState(false);
  const hasDetail =
    load.kind === "loaded" && (reviewing ? !!reviewItem : !!item);
  const screen = inboxScreen(layout, pushed, hasDetail);
  const mainRef = useRef<HTMLElement>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const listScroll = useRef(0);
  const push = () => {
    if (!compact) return;
    listScroll.current = mainRef.current?.scrollTop ?? 0;
    setPushed(true);
  };
  /** Focuses a list row by item id, else the list's title; never scrolls the page past it. */
  const focusRow = (id: string | undefined) => {
    const list = trayRef.current;
    const row = id
      ? list?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)
      : null;
    (
      row ??
      list?.querySelector<HTMLElement>(".inbox-title") ??
      backRef.current
    )?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  };
  // Leaving compact, or nothing left to show, drops the push for good, so a
  // later item never opens by itself.
  useEffect(() => {
    if (pushed && (!compact || (load.kind !== "loading" && !hasDetail)))
      setPushed(false);
  }, [pushed, compact, load.kind, hasDetail]);
  // Pushing starts the detail at its top on `‹ Inbox`; going back puts the
  // list's scroll back and focuses the row of the item last shown.
  const screenWas = useRef(screen);
  useLayoutEffect(() => {
    const was = screenWas.current;
    screenWas.current = screen;
    const main = mainRef.current;
    if (!main || was === screen) return;
    if (screen === "detail") {
      main.scrollTop = 0;
      backRef.current?.focus();
    } else if (screen === "list" && was === "detail") {
      main.scrollTop = listScroll.current;
      focusRow(shownId);
    }
  });
  // J and K on the list move the selection; focus follows it to its row.
  const followSelection = useRef(false);
  // An item just answered leaves with the button that had the focus, so focus
  // goes on to the item that takes its place (DESIGN.md › After a choice).
  const answered = useRef<string | null>(null);
  useEffect(() => {
    const goneOn = answered.current !== null && answered.current !== shownId;
    if (!followSelection.current && !goneOn) return;
    followSelection.current = false;
    answered.current = null;
    focusRow(shownId);
  });
  // Undo leaves with its button too, so focus goes to the item it brings back.
  const broughtBack = useRef<string | null>(null);
  useEffect(() => {
    if (broughtBack.current === null || broughtBack.current !== shownId) return;
    broughtBack.current = null;
    if (document.activeElement === document.body) focusRow(shownId);
  });

  const approvalOpening = approvals?.opening ?? null;
  useEffect(() => {
    if (approvalOpening) setMode("approvals");
  }, [approvalOpening]);
  useEffect(() => {
    if (opening === null) return;
    // A record's `Settle in Conflict Inbox` asked for this one: show it.
    if (compact) setPushed(true);
    if (view?.review.some((r) => r.entry.id === opening)) {
      setMode("review_queue");
      setReviewSelected(opening);
      onOpened();
      return;
    }
    setMode("needs_review");
    setScope(
      view?.refused?.some((refusal) => refusal.change_id === opening)
        ? "mine"
        : "everyone",
    );
    setSelected(opening);
    onOpened();
  }, [opening, onOpened, view, compact]);

  // The settled row's Undo runs 10 seconds, paused while hover or focus
  // holds it. Hum keeps the same time on its clock: every hold and release
  // goes to Hum in order, and its answer replaces what this page counted.
  const settledRef = useRef<Settled | null>(null);
  const toHum = useRef(Promise.resolve());
  const tellHum = useCallback(
    (s: Settled, hold: boolean) => {
      toHum.current = toHum.current.then(async () => {
        const answer = await holdUndo(s.conflict.id, s.changeId, hold);
        const current = settledRef.current;
        if (current?.changeId !== s.changeId) return;
        const next = answerSettled(current, answer, Date.now());
        settledRef.current = next;
        setSettledState(next);
      });
    },
    [holdUndo],
  );
  const setSettled = useCallback(
    (next: Settled | null) => {
      const was = settledRef.current;
      settledRef.current = next;
      setSettledState(next);
      if (was && was.changeId !== next?.changeId && settledHeld(was))
        tellHum(was, false);
    },
    [tellHum],
  );
  const holdUndoTime = (hold: Hold, on: boolean) => {
    const was = settledRef.current;
    if (!was) return;
    const next = holdSettled(was, hold, on, Date.now());
    setSettled(next);
    if (settledHeld(next) !== settledHeld(was))
      tellHum(next, settledHeld(next));
  };
  const held = settled !== null && settledHeld(settled);
  useEffect(() => {
    if (!held) return;
    const timer = setInterval(() => {
      const s = settledRef.current;
      if (s && settledHeld(s)) tellHum(s, true);
    }, UNDO_HOLD_MS / 3);
    return () => clearInterval(timer);
  }, [held, tellHum]);
  useEffect(() => {
    if (!settled || settled.startedAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [settled]);
  useEffect(() => {
    if (settled && settledLeft(settled, now) === 0) setSettled(null);
  }, [settled, now, setSettled]);
  // A hidden page can't keep renewing its hold, so it lets go.
  useEffect(() => {
    const onVisibility = () => {
      setNow(Date.now());
      const s = settledRef.current;
      if (document.visibilityState !== "hidden" || !s || !settledHeld(s))
        return;
      const at = Date.now();
      const next = holdSettled(
        holdSettled(s, "hover", false, at),
        "focus",
        false,
        at,
      );
      setSettled(next);
      tellHum(next, false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [setSettled, tellHum]);
  useEffect(
    () => () => {
      const s = settledRef.current;
      if (s && settledHeld(s)) void holdUndo(s.conflict.id, s.changeId, false);
    },
    [holdUndo],
  );
  const undoable =
    online && settled && settledLeft(settled, now) > 0 ? settled : null;
  const decisionUndo = useDecisionUndo({ holdUndo, send, online });
  const decided = undoable ? null : decisionUndo.decided;

  const move = (step: number) => {
    setUnsaved(null);
    if (reviewing) {
      const list = review.items;
      if (list.length === 0) return;
      const at = Math.max(0, reviewIndex);
      const next = list[(at + step + list.length) % list.length];
      if (next) setReviewSelected(next.entry.id);
      return;
    }
    if (items.length === 0) return;
    const at = Math.max(0, index);
    const next = items[(at + step + items.length) % items.length];
    if (next) setSelected(next.id);
    setCorrecting(false);
  };

  const sayUnsaved = (id: string, text: string) => setUnsaved({ id, text });
  const notTaken = (answer: { outcome: "failed" } | null, failed: string) =>
    answer ? failed : copy.offline(clock(new Date().toISOString(), timeZone));

  const choose = async (clash: Clash, keep: Keep, value?: unknown) => {
    if (busy || !online) return;
    setBusy(true);
    setUnsaved(null);
    const receipt = await send(settleChange(clash, keep, value));
    setBusy(false);
    const open =
      !receipt ||
      receipt.outcome === "failed" ||
      (receipt.outcome === "refused" && receipt.reason !== "settled_first");
    if (!open) setCorrecting(false);
    if (!receipt || receipt.outcome === "failed")
      return sayUnsaved(clash.id, notTaken(receipt, copy.failed));
    if (receipt.outcome === "refused") {
      if (receipt.reason === "settled_first") setSelected(receipt.change_id);
      else sayUnsaved(clash.id, refusalText(receipt.reason, receipt.detail));
      return;
    }
    const kept =
      keep === "device"
        ? show(clash.conflict.client_value)
        : keep === "server"
          ? show(clash.record.value)
          : show(value);
    const started = startSettled(
      clash.id,
      receipt.change_id,
      clash.conflict,
      keep === "corrected"
        ? copy.settledCorrected(kept)
        : copy.settled(
            kept,
            keep === "device" ? copy.fromDevice : copy.fromHum,
          ),
      Date.now(),
    );
    setSettled(started);
    tellHum(started, false);
    answered.current = clash.id;
    const next = items[index + 1] ?? items[index - 1];
    setSelected(next && next.id !== clash.id ? next.id : null);
  };

  /**
   * True once Hum took an undo. Otherwise it says why not, and the focus that
   * left with the Undo button goes to the item on screen.
   */
  const undone = (receipt: SendAnswer) => {
    if (
      receipt &&
      receipt.outcome !== "refused" &&
      receipt.outcome !== "failed"
    )
      return true;
    notify(
      !receipt
        ? copy.undoUnknown
        : receipt.outcome === "failed"
          ? copy.undoFailed
          : refusalText(receipt.reason, receipt.detail),
    );
    if (document.activeElement === document.body) focusRow(shownId);
    return false;
  };

  const undo = async () => {
    const s = settledRef.current;
    if (!s || busy) return;
    if (settledLeft(s, Date.now()) === 0) return setSettled(null);
    const { conflict, changeId, itemId } = s;
    setSettled(null);
    setBusy(true);
    const receipt = await send(undoChange(conflict, changeId));
    setBusy(false);
    if (!undone(receipt)) return;
    broughtBack.current = itemId;
    setSelected(itemId);
  };

  const ok = async (late: Late) => {
    setBusy(true);
    const receipt = await send(okChange(late));
    setBusy(false);
    if (
      receipt &&
      receipt.outcome !== "refused" &&
      receipt.outcome !== "failed"
    )
      answered.current = late.id;
  };

  /** Accept or reject a late entry; true once Hum took it. */
  const decide = async (
    late: ReviewItem,
    decision: MovementReviewDecision,
  ): Promise<boolean> => {
    if (busy || !online) return false;
    setBusy(true);
    setUnsaved(null);
    const receipt = await send(decisionChange(late, decision));
    setBusy(false);
    const say = (text: string) => sayUnsaved(late.entry.id, text);
    if (!receipt || receipt.outcome === "failed") {
      say(notTaken(receipt, copy.reviewFailed));
      return false;
    }
    if (receipt.outcome === "refused") {
      const text = decisionRefusalText(late, receipt.reason, receipt.detail);
      // Someone decided first: the entry leaves the queue, so a toast says so.
      if (receipt.reason === "settled_first") notify(text);
      else say(text);
      return receipt.reason === "settled_first";
    }
    answered.current = late.entry.id;
    const author = late.entry.client_name ?? copy.someone;
    setSettled(null);
    decisionUndo.start(
      startDecided(
        late.entry,
        receipt.change_id,
        decidedText(
          decision.kind === "reject"
            ? decision
            : { kind: "accept", asNote: acceptsAsNote(late) },
          author,
        ),
        Date.now(),
      ),
    );
    const list = review.items;
    const next = list[reviewIndex + 1] ?? list[reviewIndex - 1];
    setReviewSelected(
      next && next.entry.id !== late.entry.id ? next.entry.id : null,
    );
    return true;
  };

  /** Takes back the decision whose Undo shows; its entry opens again, unchanged. */
  const undoDecision = async () => {
    const d = decisionUndo.decided;
    if (!d || busy) return;
    setBusy(true);
    const receipt = await decisionUndo.undo();
    setBusy(false);
    if (receipt === undefined || !undone(receipt)) return;
    broughtBack.current = d.entryId;
    setMode("review_queue");
    setReviewSelected(d.entryId);
  };

  const actOnRefusal = async (id: string, change: InboxChange) => {
    if (busy || !online) return;
    // A Viewer's last Discard ends their minimal Inbox (#259, #304): say so.
    const lastForViewer =
      change.op === "discard" &&
      view?.may_settle_own === false &&
      (view?.refused.length ?? 0) <= 1;
    setBusy(true);
    setUnsaved(null);
    const receipt = await send(change);
    setBusy(false);
    if (!receipt || receipt.outcome === "failed")
      sayUnsaved(id, notTaken(receipt, copy.failed));
    else if (receipt.outcome === "refused") sayUnsaved(id, copy.failed);
    else {
      answered.current = id;
      if (lastForViewer) notify(copy.discardedKept);
    }
  };

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (proposing || approving) return;
    const key = inboxKeyOn(
      screen,
      inboxKey({
        key: e.key,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        target: e.target instanceof HTMLElement ? e.target : null,
      }),
    );
    if (!key) return;
    if (key === "undo") {
      if (!undoable && !decided) return;
      e.preventDefault();
      void (undoable ? undo() : undoDecision());
      return;
    }
    e.preventDefault();
    if (key === "next" || key === "previous") {
      // With two or more rows the selection always moves, so the flag is
      // used on the very next render.
      followSelection.current =
        screen === "list" &&
        (reviewing ? review.items.length : items.length) > 1;
      return move(key === "next" ? 1 : -1);
    }
    if (reviewing || item?.kind !== "clash" || !online || busy) return;
    if (key === "keep_device") void choose(item, "device");
    if (key === "keep_server") void choose(item, "server");
    if (key === "enter" && correctable(item)) setCorrecting(true);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Agent proposals end the control; a role that had none gets one (#554).
  const approvalCount = approvals?.queue.queue?.count ?? 0;
  const proposalCount = proposals?.count ?? null;
  const segmentKeys = [
    "needs_review" as const,
    ...(showReview ? (["review_queue"] as const) : []),
    ...(approvals ? (["approvals"] as const) : []),
    ...(proposalCount !== null ? (["agent_proposals"] as const) : []),
  ];
  const segments =
    segmentKeys.length > 1 ? (
      <SegmentedControl
        className="inbox-segments"
        orientation="vertical"
        aria-label={copy.title}
        selectedKeys={[
          proposing || reviewing || approving ? mode : "needs_review",
        ]}
        onSelectionChange={onChoice<typeof mode>(setMode)}
      >
        {segmentKeys.map((m) => {
          const count =
            m === "needs_review"
              ? (queue?.needsReview ?? 0)
              : m === "review_queue"
                ? review.total + (view?.unassigned_rechecks?.length ?? 0)
                : m === "approvals"
                  ? approvalCount
                  : (proposalCount ?? 0);
          return (
            <SegmentedControlItem key={m} id={m} className="inbox-segment">
              <span className="inbox-destination">
                <Icon
                  id={
                    m === "needs_review"
                      ? "inbox"
                      : m === "agent_proposals"
                        ? "source-agent"
                        : m === "approvals" || mayReview
                          ? "approval"
                          : "clock"
                  }
                  size={16}
                />
                <span>
                  {m === "needs_review"
                    ? view?.sees_all
                      ? copy.needsReview
                      : copy.yours
                    : m === "review_queue"
                      ? mayReview
                        ? copy.reviewQueue
                        : copy.sentForReview
                      : m === "approvals"
                        ? t("web.approvals.title")
                        : proposalsCopy.segment}
                </span>{" "}
                {/* With nothing waiting, Approvals stays without a number. */}
                {m === "approvals" && count === 0 ? null : (
                  <span
                    className={`inbox-count${m === "needs_review" && count > 0 ? " is-alert" : ""}`}
                  >
                    {count.toLocaleString("en-GB")}
                  </span>
                )}
              </span>
            </SegmentedControlItem>
          );
        })}
      </SegmentedControl>
    ) : null;

  const tray = (
    <div ref={trayRef} className="inbox-tray">
      <div className="tray-head inbox-tray-head">
        <h1 className="hum-type-title-page inbox-title" tabIndex={-1}>
          {copy.title}
        </h1>
        <p className="inbox-intro">{siteName}</p>
        {segments}
        {reviewing ? null : view?.sees_all ? (
          <fieldset className="inbox-chips">
            <legend className="sr-only">{copy.needsReview}</legend>
            {(["everyone", "mine"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={scope === s}
                className={`inbox-chip${scope === s ? " is-on" : ""}`}
                onClick={() => {
                  setScope(s);
                  setSelected(null);
                }}
              >
                {s === "everyone" ? copy.everyones : copy.mine}
                <span className="inbox-count">
                  {(s === "everyone"
                    ? queue?.everyone
                    : queue?.mine
                  )?.toLocaleString("en-GB")}
                </span>
              </button>
            ))}
          </fieldset>
        ) : view?.may_settle_own === false || proposalCount !== null ? null : (
          <p className="inbox-group">{copy.yours}</p>
        )}
      </div>
      {load.kind === "loading" ? (
        <ul className="inbox-rows" aria-hidden="true">
          {[0, 1, 2].map((n) => (
            <li key={n} className="inbox-row is-skeleton" />
          ))}
        </ul>
      ) : reviewing ? (
        <>
          {decided ? (
            <div className="inbox-settled" {...holdHandlers(decisionUndo.hold)}>
              <span>{decided.text}</span>
              <button
                type="button"
                className="inbox-link"
                onClick={() => void undoDecision()}
              >
                {copy.undo}
              </button>
            </div>
          ) : null}
          {why === "any" &&
          (recordFilter === "any" || recordFilter === "work_order")
            ? view?.unassigned_rechecks?.map((r) => (
                <button
                  type="button"
                  key={r.step}
                  className="inbox-row"
                  onClick={() => onOpenRecord("work_order", r.id, r.step)}
                >
                  <span className="hum-tag-id">{r.code}</span>
                  <span className="inbox-name">{r.title}</span>
                  <span className="inbox-meta">{recheckWords.unassigned}</span>
                </button>
              ))
            : null}
          <ReviewRows
            items={review.items}
            selected={compact ? null : (reviewItem?.entry.id ?? null)}
            why={why}
            record={recordFilter}
            onWhy={(w) => {
              setWhy(w);
              setReviewSelected(null);
            }}
            onRecord={(r) => {
              setRecordFilter(r);
              setReviewSelected(null);
            }}
            onSelect={(id) => {
              setReviewSelected(id);
              setUnsaved(null);
              push();
            }}
          />
        </>
      ) : (
        <InboxRows
          items={items}
          // The fill marks what the sheet shows. Compact shows this list with no sheet.
          selected={compact ? null : (item?.id ?? null)}
          settled={undoable}
          timeZone={timeZone}
          onSelect={(id) => {
            setSelected(id);
            setCorrecting(false);
            setUnsaved(null);
            push();
          }}
          onUndo={undo}
          onHold={holdUndoTime}
        />
      )}
    </div>
  );

  const reviewLocation =
    reviewItem?.record?.location_id ??
    (reviewItem?.entry.table_name === "location"
      ? locationTree.get(reviewItem.entry.record_id)?.parent_id
      : null);
  const place = reviewLocation ? locationTree.get(reviewLocation) : undefined;
  const reviewPath = [
    siteName,
    ...(place
      ? [...locationTree.path(place.id), place].map((item) => item.name)
      : []),
  ].join(" › ");

  const sheet =
    load.kind === "failed" ? (
      <LoadFailed
        title={copy.loadFailedTitle}
        body={online ? copy.loadFailedBody : copy.loadOfflineBody}
        offline={!online}
        onRetry={conflicts.reload}
      />
    ) : reviewing ? (
      reviewItem ? (
        <ReviewSheet
          key={reviewItem.entry.id}
          item={reviewItem}
          position={{
            at: Math.max(0, reviewIndex) + 1,
            total: review.items.length,
          }}
          timeZone={timeZone}
          path={reviewPath}
          online={online}
          busy={busy}
          headless={compact}
          problem={unsaved?.id === reviewItem.entry.id ? unsaved.text : null}
          show={show}
          onMove={move}
          {...(mayReview && {
            onAccept: () => void decide(reviewItem, { kind: "accept" }),
            onReject: (reason, recharge) =>
              decide(reviewItem, {
                kind: "reject",
                reason,
                ...(recharge && { recharge }),
              }),
          })}
          onOpenRecord={onOpenRecord}
        />
      ) : load.kind === "loaded" ? (
        mayReview ? (
          <QuietLine text={copy.reviewEmptyTitle} />
        ) : (
          <QuietLine text={copy.sentEmpty} />
        )
      ) : (
        <SheetSkeleton />
      )
    ) : load.kind === "loaded" && items.length === 0 ? (
      <QuietLine text={copy.emptyTitle} />
    ) : load.kind === "loading" ? (
      <SheetSkeleton />
    ) : item?.kind === "clash" ? (
      <ClashSheet
        key={item.id}
        item={item}
        position={{ at: Math.max(0, index) + 1, total: items.length }}
        deviceId={deviceId}
        timeZone={timeZone}
        locationTree={locationTree}
        siteName={siteName}
        online={online}
        busy={busy}
        headless={compact}
        correcting={correcting}
        setCorrecting={(on) => {
          setCorrecting(on);
          setUnsaved(null);
        }}
        unsaved={unsaved?.id === item.id ? unsaved.text : null}
        show={show}
        onMove={move}
        onChoose={(keep, value) => void choose(item, keep, value)}
        onOpenRecord={onOpenRecord}
      />
    ) : item?.kind === "not_applied" ? (
      <RefusalSheet
        key={item.id}
        refusal={item.refusal}
        discardOnly={view?.may_settle_own === false}
        locationTree={locationTree}
        siteName={siteName}
        today={siteToday(new Date(), timeZone)}
        online={online}
        busy={busy}
        headless={compact}
        show={show}
        problem={unsaved?.id === item.id ? unsaved.text : null}
        onAction={(change) => void actOnRefusal(item.id, change)}
        onOpenRecord={onOpenRecord}
      />
    ) : item?.kind === "settled_first" ? (
      <LateSheet
        key={item.id}
        item={item}
        timeZone={timeZone}
        pushed={compact}
        show={show}
        onOk={() => void ok(item)}
        onOpenRecord={onOpenRecord}
      />
    ) : null;

  const rail =
    reviewing && reviewItem ? (
      <aside
        className="shell-rail inbox-rail"
        aria-label={
          isApprovalHold(reviewItem.entry)
            ? copy.whyApprovalIsNeeded
            : copy.whyItsLate
        }
      >
        <ReviewTimeline
          item={reviewItem}
          timeZone={timeZone}
          path={reviewPath}
        />
      </aside>
    ) : !reviewing && item && item.kind === "clash" ? (
      <aside
        className="shell-rail inbox-rail"
        aria-label={copy.history(
          conflictFieldLabel(item.conflict.table_name, item.conflict.field),
        )}
      >
        <History conflict={item.conflict} timeZone={timeZone} show={show} />
      </aside>
    ) : !reviewing && item && item.kind === "not_applied" ? (
      <aside className="shell-rail inbox-rail" aria-label={copy.details}>
        <RefusalDetails refusal={item.refusal} timeZone={timeZone} />
      </aside>
    ) : null;

  // Compact detail: `‹ Inbox` and the pager stand where the breadcrumb was.
  const position = reviewing
    ? { at: Math.max(0, reviewIndex) + 1, total: review.items.length }
    : { at: Math.max(0, index) + 1, total: items.length };
  const pushedHead = (
    <div className="inbox-pushed-head">
      <SheetHead
        back={{ onBack: () => setPushed(false), ref: backRef }}
        position={position}
        onMove={move}
      />
    </div>
  );

  if (approving)
    return (
      <ApprovalsInbox
        api={approvals.api}
        approvals={approvals.queue}
        personId={personId}
        siteId={approvals.siteId}
        siteName={siteName}
        timeZone={timeZone}
        layout={layout}
        online={online}
        segments={segments}
        opening={approvals.opening}
        onOpened={approvals.onOpened}
        notify={notify}
        onOpenOrder={approvals.onOpenOrder}
        counts={approvals.counts}
        onSignedOut={approvals.onSignedOut}
      />
    );
  if (proposing)
    return (
      <AgentProposalsInbox
        api={proposals.api}
        {...(proposals.workOrders ? { workOrders: proposals.workOrders } : {})}
        siteId={proposals.siteId}
        siteName={siteName}
        timeZone={timeZone}
        layout={layout}
        online={online}
        segments={segments}
        notify={notify}
        onOpenRecord={onOpenRecord}
        notifyStale={proposals.notifyStale}
        waiting={proposals.count}
        onCountsChanged={proposals.onCountsChanged}
      />
    );

  return (
    <>
      {layout === "wide" ? (
        <aside className="shell-tray inbox-tray-plane" aria-label={copy.title}>
          {tray}
        </aside>
      ) : null}
      <main
        ref={mainRef}
        className={`shell-sheet inbox-sheet${screen === "split" ? "" : ` is-${screen}`}`}
      >
        {!online && load.kind === "loaded" ? (
          <p className="inbox-offline" role="status">
            <Icon id="wifi-off" size={16} />
            <span>
              {copy.offline(clock(new Date(load.at).toISOString(), timeZone))}
            </span>
          </p>
        ) : null}
        {screen === "list" ? (
          <>
            {tray}
            {/* Empty or failed: the list says so under its title. */}
            {load.kind === "loading" || hasDetail ? null : (
              <div className="inbox-work">{sheet}</div>
            )}
          </>
        ) : screen === "detail" ? (
          <>
            {pushedHead}
            <div className="inbox-work">{sheet}</div>
            {rail}
          </>
        ) : (
          <div className="inbox-work">{sheet}</div>
        )}
      </main>
      {layout === "wide"
        ? (rail ?? <aside className="shell-rail inbox-rail" />)
        : null}
      {undoable ? (
        <UndoToast
          key="settled"
          text={undoable.text}
          onUndo={() => void undo()}
          onHold={holdUndoTime}
        />
      ) : decided ? (
        <UndoToast
          key="decided"
          text={decided.text}
          onUndo={() => void undoDecision()}
          onHold={decisionUndo.hold}
        />
      ) : null}
    </>
  );
}

function isBlank(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

function correctable(item: Clash): boolean {
  return correctionFor(item.conflict.table_name, item.conflict.field) !== null;
}

function InboxRows({
  items,
  selected,
  settled,
  timeZone,
  onSelect,
  onUndo,
  onHold,
}: {
  items: InboxItem[];
  selected: string | null;
  settled: Settled | null;
  timeZone: string;
  onSelect: (id: string) => void;
  onUndo: () => void;
  onHold: (hold: Hold, on: boolean) => void;
}) {
  const clashes = items.filter((i) => i.kind === "clash");
  const late = items.filter((i) => i.kind === "settled_first");
  const refusals = items.filter((i) => i.kind === "not_applied");
  const row = (i: InboxItem) => {
    const open = i.kind !== "settled_first";
    const table =
      i.kind === "not_applied" ? i.refusal.table_name : i.conflict.table_name;
    const name =
      i.kind === "not_applied"
        ? refusalName(i.refusal)
        : (i.record?.name ?? "");
    const code =
      i.kind === "not_applied" ? i.refusal.record?.code : i.record?.code;
    const description =
      i.kind === "clash"
        ? copy.changedInTwo(conflictFieldLabel(table, i.conflict.field))
        : i.kind === "settled_first"
          ? copy.settledFirstPill
          : refusalReason(i.refusal);
    const who =
      i.kind === "clash"
        ? t("web.conflicts.ConflictInboxPage.InboxRows.row", {
            value: i.conflict.client_name ?? copy.someone,
            value2: i.conflict.server_steps.at(-1)?.name ?? copy.alreadyInHum,
            clock: clock(i.conflict.created_at, timeZone),
          })
        : i.kind === "not_applied"
          ? copy.reachedHum(clock(i.refusal.received_at, timeZone))
          : null;
    return (
      <li key={i.id}>
        <button
          type="button"
          className={`inbox-row${i.id === selected ? " is-selected" : ""}`}
          aria-current={i.id === selected ? "true" : undefined}
          data-row-id={i.id}
          onClick={() => onSelect(i.id)}
        >
          <span className="inbox-row-line">
            <Icon id={table === "location" ? "pin" : "cube"} size={16} />
            {code ? (
              <span className="hum-tag-id is-tray">{code}</span>
            ) : (
              <NoCode table={table} />
            )}
          </span>
          <span className="inbox-row-text">
            <span className="inbox-name">{name}</span>
            <WordsBy
              by={i.kind === "not_applied" ? undefined : i.record?.name_by}
            />
            <RowSecond
              title={[open ? copy.needsReview : null, description, who]
                .filter(Boolean)
                .join(" · ")}
            >
              {open ? <NeedsReviewPill /> : null}
              <span className="inbox-what">{description}</span>
              {who ? <span className="inbox-who">{who}</span> : null}
            </RowSecond>
          </span>
        </button>
      </li>
    );
  };
  return (
    <div className="inbox-rows-wrap">
      {settled ? (
        <div className="inbox-settled" {...holdHandlers(onHold)}>
          <span>{settled.text}</span>
          <button type="button" className="inbox-link" onClick={onUndo}>
            {copy.undo}
          </button>
        </div>
      ) : null}
      {clashes.length > 0 ? (
        <>
          <p className="inbox-group">
            {copy.clashed}{" "}
            <span className="inbox-count">
              {clashes.length.toLocaleString("en-GB")}
            </span>
          </p>
          <ul className="inbox-rows">{clashes.map(row)}</ul>
        </>
      ) : null}
      {late.length > 0 ? (
        <>
          <p className="inbox-group">
            {copy.settledFirstGroup}{" "}
            <span className="inbox-count">
              {late.length.toLocaleString("en-GB")}
            </span>
          </p>
          <ul className="inbox-rows">{late.map(row)}</ul>
        </>
      ) : null}
      {refusals.length > 0 ? (
        <>
          <p className="inbox-group">
            {copy.notAppliedYours}{" "}
            <span className="inbox-count">
              {refusals.length.toLocaleString("en-GB")}
            </span>
          </p>
          <ul className="inbox-rows">{refusals.map(row)}</ul>
        </>
      ) : null}
    </div>
  );
}

function ClashSheet({
  item,
  position,
  deviceId,
  timeZone,
  locationTree,
  siteName,
  online,
  busy,
  headless,
  correcting,
  setCorrecting,
  unsaved,
  show,
  onMove,
  onChoose,
  onOpenRecord,
}: {
  item: Clash;
  position: { at: number; total: number };
  deviceId: string;
  timeZone: string;
  locationTree: LocationTree;
  siteName: string;
  online: boolean;
  /** A choice is on its way: nothing here can change until its answer. */
  busy: boolean;
  /** A compact pushed detail: the page draws the `‹ Inbox` header instead. */
  headless: boolean;
  correcting: boolean;
  setCorrecting: (on: boolean) => void;
  /** Why the last choice here wasn't saved. */
  unsaved: string | null;
  show: (v: unknown) => string;
  onMove: (step: number) => void;
  onChoose: (keep: Keep, value?: unknown) => void;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const c = item.conflict;
  const field = conflictFieldLabel(c.table_name, c.field);
  const made = madeAt(c.client_made_at, c.client_received_at);
  const last = c.server_steps.at(-1);
  const at = (iso: string) => clock(iso, timeZone);
  const kind = correctionFor(c.table_name, c.field);
  const codes = [c.client_value, item.record.value].every(
    (v) => isBlank(v) || isCode(c.field, show(v)),
  );
  const [text, setText] = useState(
    typeof item.record.value === "string"
      ? item.record.value
      : kind === "location"
        ? TOP_LEVEL
        : "",
  );
  const { form, opener } = useInlineForm(correcting);
  const { sending, sends } = useSender(busy);
  const corrected = correctedValue(
    c.table_name,
    c.field,
    kind === "location" ? parentOf(text) : text,
  );
  const { problems, askAll } = useFieldCheck({
    value: corrected ? undefined : copy.correctedProblem,
  });
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!corrected) {
      flushSync(askAll);
      focusFirstWrong(event.currentTarget);
      return;
    }
    sends(event.currentTarget);
    onChoose("corrected", corrected.value);
  };
  const serverWas =
    c.server_steps.length > 1
      ? copy.wasThen(
          show(c.base_value),
          c.server_steps
            .slice(0, -1)
            .map((s) => copy.stepAt(show(s.value), at(s.at)))
            .join(t("web.conflicts.ConflictInboxPage.ClashSheet.serverWas")),
        )
      : copy.was(show(c.base_value));
  const deviceName = deviceLabel(c, deviceId);
  return (
    <article className="inbox-sheet-body" aria-labelledby={`clash-${c.id}`}>
      {headless ? null : (
        <SheetHead
          crumbs={[
            copy.title,
            copy.clashed,
            item.record.code ??
              creditedWords(item.record.name ?? "", item.record.name_by),
          ]}
          position={position}
          onMove={onMove}
        />
      )}
      <div className="inbox-record">
        <span className="inbox-record-tile" aria-hidden="true">
          <Icon id={c.table_name === "location" ? "pin" : "cube"} size={22} />
        </span>
        <span className="inbox-record-text">
          <span className="inbox-record-name">
            {item.record.code ? (
              <span className="hum-tag-id">{item.record.code}</span>
            ) : null}
            <span className="inbox-name">{item.record.name}</span>
            <WordsBy by={item.record.name_by} />
          </span>
          <button
            type="button"
            className="inbox-link"
            onClick={() => onOpenRecord(c.table_name, c.record_id)}
          >
            {copy.openRecord(copy.noun(c.table_name))}
          </button>
        </span>
      </div>
      <NeedsReviewPill />
      <SheetTitle id={`clash-${c.id}`} pushed={headless}>
        {copy.changedInTwo(field)}
      </SheetTitle>
      <p className="inbox-who-line">{copy.nothingChanges}</p>
      {online && correcting ? null : <SaveProblem text={unsaved} />}
      <div className="inbox-cards inbox-comparison">
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{deviceName}</span>
            <span className="inbox-tag">{copy.device}</span>
          </p>
          <ShownValue
            text={show(c.client_value)}
            comparedWith={show(item.record.value)}
            code={codes && !isBlank(c.client_value)}
          />
          <div className="inbox-source">
            <p className="inbox-meta">
              {c.client_device_id === deviceId
                ? (c.client_name ?? copy.someone) + " · "
                : null}
              {copy.madeOnDevice(at(made.at))}
              {c.client_made_offline ? ` · ${copy.noSignal}` : ""}
              {made.clockAhead ? ` · ${copy.clockAhead}` : ""}
            </p>
            <p className="inbox-meta">
              {copy.reachedHum(at(c.client_received_at))}
            </p>
          </div>
          <p className="inbox-was">{copy.was(show(c.base_value))}</p>
          {online ? (
            <KeepButton
              card={deviceName}
              hint="1"
              busy={busy}
              onKeep={() => onChoose("device")}
            />
          ) : null}
        </section>
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{copy.alreadyInHum}</span>
            <span className="inbox-tag">{copy.server}</span>
          </p>
          <ShownValue
            text={show(item.record.value)}
            comparedWith={show(c.client_value)}
            code={codes && !isBlank(item.record.value)}
          />
          <div className="inbox-source">
            {last ? (
              <p className="inbox-meta">{`${last.name ?? copy.someone} · ${at(last.at)}`}</p>
            ) : null}
          </div>
          <p className="inbox-was">{serverWas}</p>
          {online ? (
            <KeepButton
              card={copy.alreadyInHum}
              hint="2"
              busy={busy}
              onKeep={() => onChoose("server")}
            />
          ) : null}
        </section>
      </div>
      {online && kind !== null ? (
        correcting ? (
          <form
            ref={form}
            className="inbox-correct"
            onSubmit={save}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !busy) setCorrecting(false);
            }}
          >
            <Row label={field} help={copy.correctedHelp} error={problems.value}>
              {(control) =>
                kind === "location" ? (
                  <Select
                    {...control}
                    className="hum-input"
                    value={text}
                    disabled={busy}
                    onChange={(e) => setText(e.target.value)}
                  >
                    {parentChoices(locationTree, c.record_id, siteName).map(
                      ({ value, label }) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ),
                    )}
                  </Select>
                ) : kind === "date" ? (
                  <DateField
                    {...control}
                    value={text}
                    today={siteToday(new Date(), timeZone)}
                    disabled={busy}
                    onChange={(e) => setText(e.target.value)}
                  />
                ) : (
                  <input
                    {...control}
                    className="hum-input"
                    value={text}
                    disabled={busy}
                    onChange={(e) => setText(e.target.value)}
                  />
                )
              }
            </Row>
            <SaveProblem text={unsaved} />
            <div className="inbox-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={() => setCorrecting(false)}
              >
                {copy.cancel}
              </button>
              <button
                type="submit"
                className="hum-btn"
                disabled={busy}
                aria-busy={sending || undefined}
              >
                {copy.saveCorrected}
              </button>
            </div>
          </form>
        ) : (
          <div className="inbox-neither">
            <span>
              <strong>{copy.neither}</strong> {copy.neitherHelp(field)}
            </span>
            <button
              ref={opener}
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => setCorrecting(true)}
            >
              {copy.enterCorrected} <kbd>3</kbd>
            </button>
          </div>
        )
      ) : null}
      <p className="inbox-footer">
        <Icon id="lock" size={14} />
        {copy.footer(c.client_name ?? copy.someone, last?.name ?? copy.someone)}
      </p>
    </article>
  );
}

/**
 * A value card's full-width `Keep this value`, its key beside the label.
 * The card's own label finishes the button's name, so the two read apart.
 */
function KeepButton({
  card,
  hint,
  busy,
  onKeep,
}: {
  card: string;
  hint: string;
  busy: boolean;
  onKeep: () => void;
}) {
  const { sending, sends } = useSender(busy);
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary inbox-keep"
      disabled={busy}
      aria-busy={sending || undefined}
      onClick={(event) => {
        sends(event.currentTarget);
        onKeep();
      }}
    >
      <Icon id="check" size={16} />
      {copy.keepThisValue}
      <span className="sr-only">, {card}</span>
      <kbd>{hint}</kbd>
    </button>
  );
}

/**
 * A value card's value: Geist, or mono when both cards hold a code. Two codes
 * have their differing parts underlined, in both cards or in neither.
 */
function ShownValue({
  text,
  code,
  comparedWith,
  struck = false,
}: {
  text: string;
  code: boolean;
  struck?: boolean;
  comparedWith?: string;
}) {
  const difference =
    code && comparedWith && codeDifference(comparedWith, text)
      ? codeDifference(text, comparedWith)
      : null;
  return (
    <p
      className={`inbox-value${code ? " is-mono" : ""}${struck ? " is-struck" : ""}`}
    >
      {difference ? (
        <>
          {difference.before}
          <mark>{difference.changed}</mark>
          {difference.after}
        </>
      ) : (
        text
      )}
    </p>
  );
}

function SheetSkeleton() {
  return (
    <div className="inbox-sheet-body inbox-skeleton" aria-hidden="true">
      <span className="inbox-skel is-pill" />
      <span className="inbox-skel is-title" />
      <span className="inbox-skel" />
      <div className="inbox-cards">
        <span className="inbox-card is-skeleton" />
        <span className="inbox-card is-skeleton" />
      </div>
    </div>
  );
}

function LateSheet({
  item,
  timeZone,
  pushed,
  show,
  onOk,
  onOpenRecord,
}: {
  item: Late;
  timeZone: string;
  pushed: boolean;
  show: (v: unknown) => string;
  onOk: () => void;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const c = item.conflict;
  const field = conflictFieldLabel(c.table_name, c.field);
  const name = c.resolved_name ?? copy.someone;
  const choice =
    item.keep === "device"
      ? copy.keepDevice
      : item.keep === "server"
        ? copy.keepServer
        : copy.enterCorrected;
  const value =
    item.keep === "device"
      ? show(c.client_value)
      : item.keep === "corrected"
        ? show(item.value)
        : show(c.server_value);
  const codes = [show(c.resolved_value), value].every(
    (v) => v === show(null) || isCode(c.field, v),
  );
  return (
    <article className="inbox-sheet-body">
      <Badge icon="info" className="pill-start">
        {copy.settledFirstPill}
      </Badge>
      <SheetTitle pushed={pushed}>{copy.settledFirstTitle(name)}</SheetTitle>
      <p className="inbox-who-line">
        {copy.settledFirstBody(choice, name, value)}
      </p>
      <div className="inbox-cards">
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{copy.kept}</span>
          </p>
          <ShownValue text={show(c.resolved_value)} code={codes} />
          <p className="inbox-meta">
            {[
              name,
              c.resolved_device,
              c.resolved_at ? clock(c.resolved_at, timeZone) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </section>
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{copy.notApplied}</span>
            <span className="inbox-tag">{choice}</span>
          </p>
          <ShownValue
            text={value}
            code={codes && value !== show(null)}
            struck={value !== show(null)}
          />
          <p className="inbox-meta">{clock(item.made_at, timeZone)}</p>
        </section>
      </div>
      <div className="inbox-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onOpenRecord(c.table_name, c.record_id)}
        >
          {copy.edit(field)}
        </button>
        <button type="button" className="hum-btn" onClick={onOk}>
          {copy.ok}
        </button>
      </div>
      <p className="inbox-footer">{copy.bothInTrail}</p>
    </article>
  );
}

/**
 * A refused change's Details rail: only what Hum keeps for it. Only its
 * author sees the item, so `Made` is them; Hum refuses a change as it
 * arrives, so `Refused` is when it reached Hum.
 */
function RefusalDetails({
  refusal,
  timeZone,
}: {
  refusal: InboxRefusal;
  timeZone: string;
}) {
  return (
    <div className="inbox-rail-body">
      <h3 className="inbox-rail-title">{copy.details}</h3>
      <dl className="inbox-kv is-rail">
        <div>
          <dt>{copy.made}</dt>
          <dd>{copy.byYou}</dd>
        </div>
        <div>
          <dt>{copy.refused}</dt>
          <dd>{copy.refusedBy(clock(refusal.received_at, timeZone))}</dd>
        </div>
        <div>
          <dt>{copy.why}</dt>
          <dd>{refusalWhy(refusal)}</dd>
        </div>
      </dl>
    </div>
  );
}

function History({
  conflict: c,
  timeZone,
  show,
}: {
  conflict: ConflictDetail;
  timeZone: string;
  show: (v: unknown) => string;
}) {
  const field = conflictFieldLabel(c.table_name, c.field);
  const made = madeAt(c.client_made_at, c.client_received_at);
  const steps = [
    ...c.server_steps.map((s, at) => ({
      key: `server-${s.at}`,
      who: s.name ?? copy.someone,
      at: s.at,
      was: at === 0 ? c.base_value : c.server_steps[at - 1]?.value,
      now: s.value,
      offline: false,
    })),
    {
      key: "device",
      who: c.client_name ?? copy.someone,
      at: made.at,
      was: c.base_value,
      now: c.client_value,
      offline: c.client_made_offline,
    },
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const valueClass = (value: unknown) =>
    `inbox-history-value${!isBlank(value) && isCode(c.field, show(value)) ? " is-mono" : ""}`;
  return (
    <div className="inbox-rail-body">
      <h3 className="inbox-rail-title">{copy.history(field)}</h3>
      <ol className="inbox-history">
        {steps.map((s) => (
          <li key={s.key}>
            <span className="inbox-history-body">
              <strong>{copy.edited(field)}</strong>
              <span className="inbox-meta">
                {s.who}
                {s.offline ? (
                  <span className="audit-mark">
                    <Icon id="phone" size={10} />
                    {copy.madeOffline}
                  </span>
                ) : null}
              </span>
              <span className="inbox-history-values">
                {isBlank(s.was) ? null : (
                  <span>
                    <span>{copy.wasLabel}</span>
                    <span className={valueClass(s.was)}>{show(s.was)}</span>
                  </span>
                )}
                <span>
                  <span>{copy.nowLabel}</span>
                  <strong className={valueClass(s.now)}>{show(s.now)}</strong>
                </span>
              </span>
            </span>
            <time className="inbox-history-time" dateTime={s.at}>
              {clock(s.at, timeZone)}
            </time>
          </li>
        ))}
      </ol>
      <p className="inbox-meta">{copy.whoCanSettle}</p>
      <h3 className="inbox-rail-title">{copy.keys}</h3>
      <p className="inbox-meta">{copy.keyChoices}</p>
      <p className="inbox-meta">{copy.keyMove}</p>
      <p className="inbox-meta">{copy.keyUndo}</p>
    </div>
  );
}
