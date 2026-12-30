import { t } from "@hum/i18n/web";
import {
  type ApprovalDecision,
  type ApprovalDecisionInput,
  type ApprovalFactChange,
  type ApprovalItem,
  creditedWords,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import {
  type ApprovalFailure,
  type ApprovalsApi,
  accessGone,
  mayBeRecorded,
} from "../approvals-api.ts";
import {
  type AnsweredRow,
  answeredRow,
  askedByText,
  changeLine,
  costText,
  decidersText,
  footOf,
  footSays,
  movedTo,
  nextWaiting,
  type QueueRow,
  queueRows,
  type SeenChange,
  sameApprover,
  seenChanges,
  startedText,
} from "../approvals-model.ts";
import { askDock } from "../ask/ask-dock.ts";
import { conflictsCopy } from "../conflicts-copy.ts";
import { inboxScreen } from "../conflicts-model.ts";
import type { Notifications } from "../notifications/useNotifications.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote, QuietLine } from "../shell/States.tsx";
import { toastRoom } from "../shell/toast-room.ts";
import type { Layout } from "../shell-model.ts";
import { age } from "../triage-model.ts";
import { codeOf } from "../work-orders-model.ts";
import { ReassignApproval, RejectApproval } from "./ApprovalDialogs.tsx";
import {
  ApprovalAside,
  ApprovalFoot,
  ApprovalItemView,
  UnsentReason,
} from "./ApprovalItemView.tsx";
import {
  ApprovalBriefPanel,
  ApprovalSimilar,
  useApprovalPast,
} from "./ApprovalPastWork.tsx";
import { SheetHead } from "./SheetParts.tsx";
import type { Approvals } from "./useApprovals.ts";
import { useClearFocus } from "./useClearFocus.ts";

const POLL_MS = 15_000;
/** How long the item before stays while the next one loads. */
const KEEP_MS = 150;
/** After the facts move, a press meant for the ones before does nothing. */
const SETTLE_MS = 1_000;

type Shown = { item: ApprovalItem; changes: SeenChange[] };
/**
 * Why there is no item: it couldn't be read, or it isn't theirs to read any
 * more. `after` is what they had just sent when Hum said so.
 */
type Trouble = {
  id: string;
  kind: "failed" | "lost";
  after?: "answer" | "reassign";
};

const isLost = (trouble: Trouble | null, id: string) =>
  trouble?.id === id && trouble.kind === "lost";

/**
 * Conflict Inbox › `Approvals` (#1488, DESIGN.md "Where a person decides"):
 * the queue in the tray, one work order in the sheet with the foot that
 * answers it, and why this person is asked in the rail.
 *
 * An answer is always for the item that was on screen when it was pressed: it
 * carries that item's facts, and a late reply only ever changes that item.
 */
export function ApprovalsInbox({
  api,
  approvals,
  personId,
  siteId,
  siteName,
  timeZone,
  layout,
  online,
  segments,
  opening,
  onOpened,
  notify,
  onOpenOrder,
  counts,
  onSignedOut,
}: {
  api: ApprovalsApi;
  approvals: Approvals;
  personId: string;
  siteId: string;
  siteName: string;
  timeZone: string;
  layout: Layout;
  online: boolean;
  /** The tray's queue switch, shared with the other queues. */
  segments: ReactNode;
  /** The item a work order's `Review` asked for, or the queue alone. */
  opening: { id: string | null } | null;
  onOpened: () => void;
  notify: (text: string, done?: boolean) => void;
  onOpenOrder: (orderId: string, approvalId: string) => void;
  /** The badge's own count, which an answer here changes. */
  counts: Pick<Notifications, "reloadCounts" | "answeringApproval">;
  onSignedOut: () => void;
}) {
  const { queue, scope, answered, hold, reasons, setReason } = approvals;
  const reload = () => {
    approvals.reload();
    counts.reloadCounts();
  };
  const compact = layout === "compact";
  const [selected, setSelected] = useState<string | null>(null);
  const [pushed, setPushed] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [done, setDone] = useState<readonly AnsweredRow[]>([]);
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const [unknown, setUnknown] = useState<ReadonlySet<string>>(new Set());
  // Refused answers whose items weren't read again since, and what Hum said changed.
  const [refusals, setRefusals] = useState<
    Readonly<Record<string, readonly ApprovalFactChange[]>>
  >({});
  const [checking, setChecking] = useState(false);
  const [settling, setSettling] = useState(false);
  // Each dialog keeps the item it was opened on, facts and all.
  const [rejecting, setRejecting] = useState<ApprovalItem | null>(null);
  const [reassigning, setReassigning] = useState<ApprovalItem | null>(null);
  const [reassignProblem, setReassignProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  // Rows only ever show under the words of the scope they were read for.
  const listed = queue?.scope === scope ? queue : null;
  const rows = queueRows(listed?.items ?? [], done).filter(
    ({ row }) => !(trouble?.kind === "lost" && trouble.id === row.approval_id),
  );
  const waiting = rows.filter(({ decision }) => decision === null);
  const openId = compact && !pushed ? null : selected;
  const screen = inboxScreen(layout, pushed, selected !== null);
  const item = shown?.item ?? null;
  const itemId = item?.approval_id ?? null;
  // Back leaves the item here with nothing open, which ends what came with it.
  const past = useApprovalPast(api, openId ? item : null);
  const refusePast = past.refuse;
  const pastProps = {
    siteId,
    timeZone,
    pushed: compact,
    onOpen: (orderId: string) => {
      if (itemId) onOpenOrder(orderId, itemId);
    },
  };
  const current = item !== null && itemId === openId ? item : null;
  const now = new Date();
  const foot = current && footOf(current, personId, timeZone, now);
  const typed = (openId && reasons[openId]?.trim()) || "";
  const canAnswer = foot?.kind === "decide";

  const mainRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const listScroll = useRef(0);
  const openNow = useRef(openId);
  openNow.current = openId;
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const refusalsNow = useRef(refusals);
  refusalsNow.current = refusals;
  const rowsNow = useRef(rows);
  rowsNow.current = rows;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      hold(false);
    };
  }, [hold]);

  const forget = (id: string) => setReason(id, null);
  const without = (id: string) => (was: ReadonlySet<string>) =>
    new Set([...was].filter((other) => other !== id));

  /** Takes in what Hum says of an item once nobody is asked about it. */
  const learn = (next: ApprovalItem) => {
    if (next.state === "waiting") return;
    const id = next.approval_id;
    answered(id);
    setUnknown(without(id));
    const { decided } = next;
    if (!decided) return;
    // They may have answered in another tab: only a reason that was recorded goes.
    if (
      decided.by.id === personId &&
      decided.reason?.trim() === reasons[id]?.trim()
    )
      forget(id);
    setDone((was) => [
      ...was.filter(({ row }) => row.approval_id !== id),
      answeredRow(next, decided),
    ]);
  };
  const learnNow = useRef(learn);
  learnNow.current = learn;
  /** Someone answered one that this queue still counts. */
  const recount = (next: ApprovalItem, automatic: boolean) => {
    const { approval_id: id, state } = next;
    if (state !== "waiting" && queue?.items.some((i) => i.approval_id === id))
      counts.reloadCounts(automatic);
  };
  const recountNow = useRef(recount);
  recountNow.current = recount;

  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const itemAsked = useRef(0);
  const afterRefusal = useRef(false);
  const read = useCallback(
    async (
      id: string,
      {
        automatic = false,
        after,
      }: Pick<Trouble, "after"> & {
        automatic?: boolean;
      } = {},
    ): Promise<ApprovalItem | null> => {
      // Its answer says what came of theirs, so no timer's read replaces it.
      if (automatic && afterRefusal.current) return null;
      const mine = ++itemAsked.current;
      if (after) afterRefusal.current = true;
      const result = await api.item(id, automatic);
      if (after) afterRefusal.current = false;
      // Also when a newer read is out: that one may never be answered.
      if (!result.ok && accessGone(result.error)) refusePast(id);
      if (mine !== itemAsked.current || openNow.current !== id) return null;
      if (result.ok) {
        const next = result.value;
        recountNow.current(next, automatic);
        learnNow.current(next);
        const told = refusalsNow.current[id] ?? [];
        setRefusals(({ [id]: _, ...rest }) => rest);
        setTrouble(null);
        setShown((was) => {
          const before = was?.item.approval_id === id ? was : null;
          return {
            item: next,
            changes:
              next.state === "waiting"
                ? seenChanges(before?.item ?? null, next, told, before?.changes)
                : [],
          };
        });
        return next;
      }
      const { error } = result.error;
      if (error === "signed_out" || error === "session_ended")
        signedOut.current();
      else if (after || accessGone(result.error)) {
        // It isn't theirs to read any more, so its facts go at once.
        setShown(null);
        // A later read says no more than the one that came of their answer.
        setTrouble((was) =>
          !after && isLost(was, id)
            ? was
            : { id, kind: "lost", ...(after && { after }) },
        );
      } else if (shownNow.current?.item.approval_id !== id) {
        setShown(null);
        setTrouble((was) => (isLost(was, id) ? was : { id, kind: "failed" }));
      }
      return null;
    },
    [api, refusePast],
  );

  useEffect(() => {
    if (!openId) return;
    setSettling(false);
    void read(openId);
    const late = setTimeout(
      () => setShown((was) => (was?.item.approval_id === openId ? was : null)),
      KEEP_MS,
    );
    return () => clearTimeout(late);
  }, [openId, read]);

  // Wide web always has one open. It stays open when the list moves under it.
  const first = nextWaiting(rows, null);
  useEffect(() => {
    if (!compact && selected === null && first) setSelected(first);
  }, [compact, selected, first]);
  useEffect(() => {
    if (!compact) setPushed(false);
  }, [compact]);
  useEffect(() => {
    if (!opening) return;
    if (opening.id !== null) {
      setSelected(opening.id);
      if (compact) setPushed(true);
    }
    onOpened();
  }, [opening, onOpened, compact]);

  useEffect(() => {
    if (!online || !openId) return;
    void openId;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && openNow.current)
        void read(openNow.current, { automatic: true });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [online, openId, read]);
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && openNow.current)
      void read(openNow.current, {
        automatic: shownNow.current?.item.approval_id === openNow.current,
      });
    wasOnline.current = online;
  }, [online, read]);

  // The rows and the item of one scope may not be theirs to read in the other.
  const scopeWas = useRef(scope);
  useEffect(() => {
    if (scopeWas.current === scope) return;
    scopeWas.current = scope;
    setDone([]);
    if (openNow.current) void read(openNow.current);
  }, [scope, read]);

  const facts = current?.facts_version ?? null;
  const factsWere = useRef<{ id: string | null; facts: string | null }>({
    id: null,
    facts: null,
  });
  useLayoutEffect(() => {
    const was = factsWere.current;
    factsWere.current = { id: itemId, facts };
    if (!facts || !was.facts || was.id !== itemId || was.facts === facts)
      return;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [facts, itemId]);

  /** Where focus goes next: an item's title once it shows, or the queue's. */
  const focusNext = useRef<{ id: string | null } | null>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  // A dialog can't outlast the chance to answer, nor the facts it was opened
  // on. What was typed stays, below the item or for the next time it opens.
  const answering = openId !== null && sending.has(openId);
  const rejectOver =
    rejecting !== null &&
    openId !== null &&
    (trouble?.id === openId ||
      (current !== null &&
        (!canAnswer ||
          (!answering && current.facts_version !== rejecting.facts_version))));
  useEffect(() => {
    if (!rejectOver) return;
    setRejecting(null);
    focusNext.current = { id: openId };
  }, [rejectOver, openId]);
  const reassignOver =
    reassigning !== null &&
    (trouble?.id === openId || (current !== null && !current.reassign));
  const reassignedFirst =
    reassigning !== null &&
    !answering &&
    !!current?.reassign &&
    !sameApprover(reassigning, current);
  const tell = useRef(notify);
  tell.current = notify;
  useEffect(() => {
    if (!reassignOver && !reassignedFirst) return;
    setReassigning(null);
    focusNext.current = { id: openId };
    if (reassignedFirst) tell.current(t("web.approvals.reassignedFirst"));
  }, [reassignOver, reassignedFirst, openId]);

  const lost = trouble?.id === openId && trouble?.kind === "lost";
  const unsure = openId !== null && unknown.has(openId);
  // What came of an answer stays to be read, also once the queue isn't theirs.
  const holding =
    rejecting !== null ||
    typed !== "" ||
    (lost && (unsure || trouble?.after !== undefined));
  useEffect(() => hold(holding), [hold, holding]);

  useEffect(() => {
    const { activeElement, body } = document;
    // The button they were on went with what it was for.
    if (
      lastFocus.current?.isConnected === false &&
      (!activeElement || activeElement === body)
    ) {
      lastFocus.current = null;
      focusNext.current ??= { id: openId };
    }
    const next = focusNext.current;
    if (!next || document.querySelector("dialog[open]")) return;
    if (next.id === null) headingRef.current?.focus();
    else if (next.id === itemId || (lost && next.id === openId))
      titleRef.current?.focus();
    else if (next.id === trouble?.id)
      mainRef.current
        ?.querySelector<HTMLElement>(".state-failed button")
        ?.focus();
    else return;
    focusNext.current = null;
  });

  const lostText = unsure
    ? t("web.approvals.lostUnknown")
    : trouble?.after === "answer"
      ? t("web.approvals.lostRefused")
      : trouble?.after === "reassign"
        ? t("web.approvals.reassignNotAllowed")
        : t("web.approvals.lostBody");
  const unsent = canAnswer ? "" : typed;
  const says = lost
    ? [
        `${t("web.approvals.lost")}.`,
        lostText,
        ...(typed ? [t("web.approvals.unsent")] : []),
      ].join(" ")
    : !current || !foot
      ? null
      : foot.kind !== "over" && unsure
        ? t("web.approvals.unknown")
        : foot.kind !== "over" && refusals[current.approval_id]
          ? t("web.approvals.notRecorded")
          : footSays(
              foot,
              (shown?.changes ?? []).map((change) =>
                changeLine(change, current, timeZone, now),
              ),
              unsent !== "",
            );
  /** The words already heard, or on screen when the item opened. */
  const heard = useRef<{ id: string | null; text: string | null }>({
    id: null,
    text: null,
  });
  /** The next change was said another way. */
  const quiet = useRef(false);
  useEffect(() => {
    // Nobody hears what changes behind an open dialog.
    if (checking || answering || document.querySelector("dialog[open]")) return;
    const was = heard.current;
    const same = was.id === openId;
    if (same && says === null) return;
    heard.current = { id: openId, text: says };
    if (!same || says === was.text) return;
    if (says && !quiet.current && (was.text !== null || lost)) setSaid(says);
    quiet.current = false;
  }, [checking, answering, openId, says, lost, rejecting, reassigning]);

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
      const row = [...(listRef.current?.querySelectorAll("button") ?? [])].find(
        (button) => button.dataset.rowId === selected,
      );
      (row ?? headingRef.current)?.focus({ preventScroll: true });
    }
  });

  useClearFocus(mainRef, current !== null, screen);
  const answers = current !== null && foot !== null;
  useLayoutEffect(
    () => (answers ? toastRoom(mainRef.current) : undefined),
    [answers],
  );

  const open = (id: string, focusTitle = false) => {
    if (focusTitle) focusNext.current = { id };
    setSelected(id);
    if (!compact || pushed) return;
    listScroll.current = mainRef.current?.scrollTop ?? 0;
    setPushed(true);
  };
  /** On to the next one that waits, or back to the calm line when none does. */
  const goOn = (from: string) => {
    const next = nextWaiting(rowsNow.current, from);
    focusNext.current = { id: next };
    setSelected(next);
    if (!next) {
      setPushed(false);
      setShown(null);
    }
  };
  const move = (step: number) => {
    const at = waiting.findIndex(({ row }) => row.approval_id === selected);
    const from = at < 0 && step > 0 ? -1 : Math.max(at, 0);
    const next =
      waiting[(from + step + waiting.length) % Math.max(waiting.length, 1)];
    if (next) open(next.row.approval_id);
  };

  /** Says how an answer went once its item is no longer the one on screen. */
  const away = (id: string) => !here.current || openNow.current !== id;

  const refused = async (asked: ApprovalItem, failure: ApprovalFailure) => {
    const id = asked.approval_id;
    const { title } = asked.work_order;
    if (accessGone(failure)) refusePast(id);
    if (mayBeRecorded(failure)) {
      setUnknown((was) => new Set([...was, id]));
      if (away(id)) notify(t("web.approvals.lateUnknown", { title }));
      else focusNext.current = { id };
      return;
    }
    switch (failure.error) {
      case "signed_out":
      case "session_ended":
        return onSignedOut();
      case "approval_decided": {
        const { decided } = failure;
        const over = { ...asked, state: decided.decision, decided };
        learn(over);
        if (!away(id)) setShown({ item: over, changes: [] });
        break;
      }
      case "approval_ended":
        answered(id);
        break;
      default:
        break;
    }
    if (away(id)) {
      notify(t("web.approvals.lateRefused", { title }));
      return reload();
    }
    // The pressed button goes with the facts it was for.
    focusNext.current = { id };
    if (failure.error === "approval_decided") {
      void read(id);
      return reload();
    }
    const gone = accessGone(failure);
    const told =
      failure.error === "approval_work_changed" ? failure.changes : [];
    if (gone) setShown(null);
    else lockUntilRead(id, told);
    setChecking(true);
    const next = await read(id, gone ? { after: "answer" } : {});
    setChecking(false);
    if (away(id)) notify(t("web.approvals.lateRefused", { title }));
    else if (
      next?.state === "waiting" &&
      (gone || (!told.length && next.facts_version === asked.facts_version))
    )
      // Nothing else on the page says so.
      notify(t("web.approvals.notRecorded"));
    reload();
  };
  /** No answer on these facts until they are read again. */
  const lockUntilRead = (id: string, told: readonly ApprovalFactChange[]) => {
    refusalsNow.current = { ...refusalsNow.current, [id]: told };
    setRefusals(refusalsNow.current);
  };

  const decide = async (asked: ApprovalItem, input: ApprovalDecisionInput) => {
    const id = asked.approval_id;
    if (!online || sending.has(id) || refusals[id]) return;
    setSaid("");
    setSending((was) => new Set([...was, id]));
    const taken = counts.answeringApproval();
    const result = await api.decide(id, input);
    // A read asked before this answer would show the item as it was.
    if (openNow.current === id) itemAsked.current += 1;
    setSending(without(id));
    setRejecting((was) => (was?.approval_id === id ? null : was));
    if (!result.ok) return refused(asked, result.error);
    taken();
    finish(asked, result.value);
  };
  const finish = (asked: ApprovalItem, decision: ApprovalDecision) => {
    learn({ ...asked, state: decision.decision, decided: decision });
    forget(asked.approval_id);
    setSaid(
      `${creditedWords(asked.work_order.title, asked.work_order.title_by)}. ${
        decision.decision === "approved"
          ? t("web.approvals.approved")
          : t("web.approvals.rejected")
      }`,
    );
    reload();
    if (openNow.current === asked.approval_id) goOn(asked.approval_id);
  };

  const checkAgain = async () => {
    if (!openId || checking) return;
    setChecking(true);
    const next = await read(openId);
    setChecking(false);
    if (!next) return;
    setUnknown(without(openId));
    focusNext.current = { id: openId };
    // Its buttons are back, which alone doesn't say what came of the answer.
    if (next.you.may_decide) notify(t("web.approvals.notRecorded"));
    reload();
  };

  const reassign = async (asked: ApprovalItem, person: string) => {
    const id = asked.approval_id;
    if (!online || sending.has(id)) return;
    setSaid("");
    setSending((was) => new Set([...was, id]));
    setReassignProblem(null);
    const result = await api.reassign(id, {
      version: asked.version,
      approver_person_id: person,
    });
    // A read asked before this answer would show the item as it was.
    if (openNow.current === id) itemAsked.current += 1;
    const failure = result.ok ? null : result.error;
    if (failure?.error === "signed_out" || failure?.error === "session_ended")
      return onSignedOut();
    if (failure?.error === "invalid" && failure.field === "approver") {
      setSending(without(id));
      setReassignProblem(
        failure.problem === "cannot_decide"
          ? t("web.approvals.cannotDecide")
          : failure.problem === "already_decides"
            ? t("web.approvals.personDecides")
            : t("web.approvals.personAsked"),
      );
      if (openNow.current === id) await read(id);
      return;
    }
    const gone = failure !== null && accessGone(failure);
    if (gone) {
      refusePast(id);
      setShown(null);
      setReassigning(null);
    } else if (failure?.error === "approval_decided") {
      const { decided } = failure;
      const over = { ...asked, state: decided.decision, decided };
      learn(over);
      if (!away(id)) setShown({ item: over, changes: [] });
    } else if (failure?.error === "approval_ended") answered(id);
    else if (result.ok && !away(id))
      setShown({ item: movedTo(asked, result.value), changes: [] });
    const next = away(id)
      ? null
      : await read(id, gone ? { after: "reassign" } : {});
    setSending(without(id));
    setReassigning(null);
    if (!away(id)) focusNext.current = { id };
    if (result.ok) {
      quiet.current = true;
      notify(
        t("web.approvals.reassigned", { who: result.value.approver.name }),
        true,
      );
    } else if (gone) {
      if (next) notify(t("web.approvals.reassignNotAllowed"));
    } else if (failure && mayBeRecorded(failure)) {
      if (next || away(id)) notify(t("web.approvals.reassignFailed"));
      else setUnknown((was) => new Set([...was, id]));
    } else {
      if (failure?.error === "approval_reassigned")
        notify(t("web.approvals.reassignedFirst"));
      else if (
        failure?.error !== "approval_decided" &&
        failure?.error !== "approval_ended"
      )
        notify(t("web.approvals.reassignRefused"));
      if (!next && failure?.error !== "approval_decided") lockUntilRead(id, []);
    }
    reload();
  };

  const at = waiting.findIndex(({ row }) => row.approval_id === openId);
  const position = at < 0 ? undefined : { at: at + 1, total: waiting.length };
  const mover = waiting.some(({ row }) => row.approval_id !== openId)
    ? { onMove: move }
    : {};
  const next = nextWaiting(rows, openId);

  const onArrow = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const buttons = [...e.currentTarget.querySelectorAll("button")];
    const from = buttons.indexOf(e.target as HTMLButtonElement);
    const to = buttons[from + (e.key === "ArrowDown" ? 1 : -1)];
    e.preventDefault();
    if (!to) return;
    to.focus();
    if (!compact && to.dataset.rowId) setSelected(to.dataset.rowId);
  };

  const tray = (
    <div className="inbox-tray">
      <div className="tray-head inbox-tray-head">
        <h1
          ref={headingRef}
          className="hum-type-title-page inbox-title"
          tabIndex={-1}
        >
          {t("web.approvals.title")}
        </h1>
        <p className="inbox-intro">
          {scope === "everyone"
            ? t("web.approvals.introEveryone", { site: siteName })
            : t("web.approvals.intro", { site: siteName })}
        </p>
        {segments}
        {queue?.may_see_everyone ? (
          <div className="apv-scope">
            <span id="apv-scope">{t("web.approvals.waitingFor")}</span>
            <SegmentedControl
              aria-labelledby="apv-scope"
              selectedKeys={[scope]}
              onSelectionChange={onChoice<typeof scope>(approvals.setScope)}
            >
              <SegmentedControlItem id="me">
                {t("web.approvals.me")}
              </SegmentedControlItem>
              <SegmentedControlItem id="everyone">
                {t("web.approvals.everyone")}
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
        ) : null}
      </div>
      {!listed && (approvals.failed || !online) ? (
        <LoadFailed
          className="apv-queue-failed"
          title={t("web.approvals.queueFailed")}
          body={
            online
              ? conflictsCopy.loadFailedBody
              : conflictsCopy.loadOfflineBody
          }
          offline={!online}
          onRetry={reload}
        />
      ) : null}
      <ul className="inbox-rows" ref={listRef} onKeyDown={onArrow}>
        {rows.map((row) => (
          <li key={row.row.approval_id}>
            <Row
              row={row}
              everyone={scope === "everyone"}
              on={!compact && row.row.approval_id === openId}
              onOpen={open}
            />
          </li>
        ))}
      </ul>
    </div>
  );

  const back = compact
    ? { back: { onBack: () => setPushed(false), ref: backRef } }
    : {
        crumbs: [
          conflictsCopy.title,
          t("web.approvals.title"),
          item ? codeOf(item.work_order) : null,
        ],
      };
  const head = (
    <SheetHead {...back} {...(position && { position })} {...mover} />
  );
  const aside = item ? (
    <ApprovalAside item={item} timeZone={timeZone} pushed={compact} />
  ) : null;
  const Title = compact ? "h1" : "h2";

  const sheet = lost ? (
    <div className="inbox-sheet-body">
      {compact ? null : head}
      <div className="apv-lost">
        <Title ref={titleRef} tabIndex={-1} className="hum-type-title-section">
          {t("web.approvals.lost")}
        </Title>
        <p>{lostText}</p>
        {typed ? <UnsentReason reason={typed} /> : null}
      </div>
      {next && openId ? (
        <div>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => {
              forget(openId);
              goOn(openId);
            }}
          >
            {t("web.approvals.next")}
          </button>
        </div>
      ) : null}
    </div>
  ) : trouble?.id === openId && openId ? (
    <div className="inbox-sheet-body">
      {compact ? null : head}
      <LoadFailed
        title={t("web.approvals.itemFailed")}
        level={compact ? 1 : 2}
        body={
          unsure
            ? t("web.approvals.unknown")
            : t("web.approvals.itemFailedBody")
        }
        detail={typed ? <UnsentReason reason={typed} /> : undefined}
        offline={!online}
        onRetry={() => {
          setTrouble(null);
          void read(openId);
        }}
      />
    </div>
  ) : item && openId ? (
    <ApprovalItemView
      key={item.approval_id}
      item={item}
      timeZone={timeZone}
      pushed={compact}
      titleRef={titleRef}
      head={compact ? null : head}
      aside={compact ? aside : null}
      brief={
        <ApprovalBriefPanel {...pastProps} item={item} brief={past.brief} />
      }
      similar={
        <ApprovalSimilar
          {...pastProps}
          item={item}
          past={past}
          online={online}
        />
      }
      onOpenOrder={() => onOpenOrder(item.work_order.id, item.approval_id)}
    />
  ) : openId ? (
    <div className="inbox-sheet-body inbox-skeleton" aria-hidden="true">
      <span className="inbox-skel is-title" />
      <span className="inbox-skel" />
      <span className="inbox-skel" />
    </div>
  ) : listed && waiting.length === 0 ? (
    <QuietLine
      text={
        scope === "everyone"
          ? t("web.approvals.noneAnyone")
          : t("web.approvals.none")
      }
    />
  ) : null;

  const nothing = sheet === null || (screen === "list" && openId !== null);
  return (
    <>
      {layout === "wide" ? (
        <aside
          className="shell-tray inbox-tray-plane"
          aria-label={t("web.approvals.title")}
        >
          {tray}
        </aside>
      ) : null}
      <main
        ref={mainRef}
        className={`shell-sheet inbox-sheet apv-sheet${screen === "split" ? "" : ` is-${screen}`}`}
        onFocus={(e) => {
          lastFocus.current = e.target;
        }}
      >
        {online ? null : <OfflineNote body={t("web.approvals.offline")} />}
        {screen === "list" ? tray : null}
        {screen === "detail" ? (
          <div className="inbox-pushed-head">{head}</div>
        ) : null}
        {nothing ? null : <div className="inbox-work">{sheet}</div>}
        {/* The answer comes with the facts it is about, never before them. */}
        {current && foot ? (
          <ApprovalFoot
            item={current}
            foot={foot}
            changes={shown?.changes ?? []}
            unsent={unsent}
            timeZone={timeZone}
            online={online}
            sending={sending.has(current.approval_id)}
            unknown={unsure}
            notRecorded={refusals[current.approval_id] !== undefined}
            checking={checking}
            settling={settling}
            mayReassign={current.reassign !== null}
            onApprove={() =>
              void decide(current, {
                facts_version: current.facts_version,
                decision: "approved",
              })
            }
            onReject={() => setRejecting(current)}
            onReassign={() => {
              setReassignProblem(null);
              setReassigning(current);
            }}
            onCheck={() => void checkAgain()}
            onNext={
              next
                ? () => {
                    forget(current.approval_id);
                    goOn(current.approval_id);
                  }
                : null
            }
          />
        ) : null}
        {answers ? <div ref={askDock} className="apv-ask-dock" /> : null}
        <p className="sr-only" role="status">
          {said}
        </p>
      </main>
      {layout === "wide" ? (
        <aside className="shell-rail inbox-rail">
          {aside && !lost ? (
            <div className="inbox-rail-body">{aside}</div>
          ) : null}
        </aside>
      ) : null}
      {rejecting ? (
        <RejectApproval
          // Work can start while they type, and then a rejection stops nothing.
          item={
            current?.facts_version === rejecting.facts_version
              ? current
              : rejecting
          }
          personId={personId}
          reason={reasons[rejecting.approval_id] ?? ""}
          busy={sending.has(rejecting.approval_id)}
          online={online}
          onReason={(reason) => setReason(rejecting.approval_id, reason)}
          onClose={() => setRejecting(null)}
          onReject={() =>
            void decide(rejecting, {
              facts_version: rejecting.facts_version,
              decision: "rejected",
              reason: (reasons[rejecting.approval_id] ?? "").trim(),
            })
          }
        />
      ) : null}
      {reassigning ? (
        <ReassignApproval
          item={current?.reassign ? current : reassigning}
          siteName={siteName}
          problem={reassignProblem}
          busy={sending.has(reassigning.approval_id)}
          online={online}
          onPicked={() => setReassignProblem(null)}
          onClose={() => setReassigning(null)}
          onReassign={(person) => void reassign(reassigning, person)}
        />
      ) : null}
    </>
  );
}

function Row({
  row: { row, decision },
  everyone,
  on,
  onOpen,
}: {
  row: QueueRow;
  everyone: boolean;
  on: boolean;
  onOpen: (id: string, focusTitle: boolean) => void;
}) {
  const who = everyone ? decidersText(row) : null;
  const second = [
    startedText(row.started),
    everyone
      ? who
        ? t("web.approvals.waitsFor", { who })
        : t("web.approvals.waitsForNobody")
      : askedByText(row),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      className={`inbox-row apv-row${on ? " is-selected" : ""}`}
      aria-current={on ? "true" : undefined}
      data-row-id={row.approval_id}
      // Enter goes into the item; a press only shows it.
      onClick={(e) => onOpen(row.approval_id, e.detail === 0)}
    >
      <span className="apv-tile" aria-hidden="true">
        <Icon id="asset" size={16} />
      </span>
      <span
        className="apv-row-title"
        title={creditedWords(row.work_order.title, row.work_order.title_by)}
      >
        <span className="inbox-name">{row.work_order.title}</span>
        <WordsBy by={row.work_order.title_by} />
      </span>
      <span className="apv-row-end">
        {decision ? (
          <span className="wo-approval">
            <Icon id={`status-${decision}`} size={14} />
            {decision === "approved"
              ? t("web.approvals.approved")
              : t("web.approvals.rejected")}
          </span>
        ) : (
          <span className="ap-age">{age(row.asked_at, new Date())}</span>
        )}
      </span>
      <span className="apv-row-second" title={second}>
        {second}
      </span>
      <span className="apv-row-end">
        {row.estimated_cost === null
          ? t("web.approvals.noEstimate")
          : costText(row)}
      </span>
    </button>
  );
}
