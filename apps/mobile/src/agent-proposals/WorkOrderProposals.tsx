import { t } from "@hum/i18n/mobile";
import {
  type AgentProposalDecision,
  type AgentProposalView,
  laterWrites,
  type Priority,
  type ProposalTarget,
  rejectNeedsNewLook,
  UNDO_MS,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import { Note, TextButton } from "../auth/ui";
import { correctsWork } from "../work-orders/approval.ts";
import { PhoneHoldUndoBar } from "../work-orders/HoldSection";
import type { RevealUndo } from "../work-orders/undo-visibility.ts";
import type { ProposalsAnswer } from "./api.ts";
import { blockCopy, decisionCopy } from "./copy.ts";
import {
  approvedToast,
  blockFooter,
  type CreatedRecord,
  confirmBody,
  confirmedToast,
  type DecisionOutcome,
  decisionOutcome,
  type EditLists,
  finishing,
  lateLine,
  mergeNote,
  type ProposalPick,
  refreshAfterUndo,
  returnedLine,
  undoLine,
  withDecision,
  withKept,
  writtenFields,
} from "./model.ts";
import { ProposalBlock } from "./ProposalBlock";
import type { PhoneProposals, PreviewToast } from "./phone.ts";

export interface RecordProposalsState {
  views: AgentProposalView[];
  fields: WorkOrderAgentField[];
  /** Fields an agent wrote under a grant (#573). */
  grantFields: WorkOrderGrantField[];
  failed: boolean;
  reload: () => void;
}

/** How often a decision is asked after while Hum is still finishing it, as on the web. */
const OUTCOME_TRIES = 4;
const OUTCOME_WAIT_MS = 1_500;

interface Stay {
  api: PhoneProposals["api"];
  record: string;
}
interface Kept {
  view: AgentProposalView;
  stay: Stay;
}

/**
 * A decision that got no answer. Hum saying the proposal still waits doesn't
 * settle it: the request may reach Hum after that read. So it is kept,
 * without a word, while the proposal shows as waiting.
 * - `unsure`: nothing heard since; each sync asks Hum.
 * - `waiting`: Hum said it still waits, or another decision is on its way.
 * - `gone`: a list then left it out, so Hum is asked what became of it.
 */
interface Lost extends Kept {
  now: "unsure" | "waiting" | "gone";
}

/** The lost decisions on a record once Hum lists what still waits on it. */
function afterList(lost: Lost[], on: Stay, listed: AgentProposalView[]) {
  const next = lost.flatMap((l): Lost[] => {
    if (
      l.now === "unsure" ||
      l.stay.api !== on.api ||
      l.stay.record !== on.record
    )
      return [l];
    const view = listed.find((v) => v.id === l.view.id);
    // Hum lists one that ended when a person's decision on its request closed it.
    if (view && view.state !== "waiting") return [];
    const now = view ? "waiting" : "gone";
    return [now === l.now ? l : { ...l, now }];
  });
  return next.length === lost.length && next.every((l, k) => l === lost[k])
    ? lost
    : next;
}

type WithSetViews = RecordProposalsState & {
  /** Which record these are for: a code or a place's name can repeat. */
  record: string;
  /** Hum last said this person can't read this record's proposals. */
  refused: boolean;
  /**
   * Decisions that got no answer, each on its record's page: Hum may have
   * saved them. Kept until Hum says how the proposal ended, whether or not it
   * still lists it or another tab covers its block.
   */
  lost: Lost[];
  setLost: (update: (lost: Lost[]) => Lost[]) => void;
  /** `relist` reads the list again if this cut short a read of it. */
  setViews: (
    update: (views: AgentProposalView[]) => AgentProposalView[],
    relist?: boolean,
  ) => void;
};

/** The open work order's waiting proposals and its agent-set fields (#572, #573). */
export function useWorkOrderProposals(
  proposals: PhoneProposals | undefined,
  workOrderId: string,
  version: number,
): WithSetViews {
  return useRecordProposals(proposals, "work_order", workOrderId, version);
}

/**
 * A record's waiting proposals and its agent-set fields (#575): a work
 * order's, an asset's, a location's or a request's. No id reads nothing.
 * Read online only, again after each sync; the phone keeps no copy.
 */
export function useRecordProposals(
  proposals: PhoneProposals | undefined,
  target: ProposalTarget,
  id: string | null,
  version: number,
  siteId = "",
): WithSetViews {
  const [views, show] = useState<AgentProposalView[]>([]);
  const [fields, setFields] = useState<WorkOrderAgentField[]>([]);
  const [grantFields, setGrantFields] = useState<WorkOrderGrantField[]>([]);
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState(false);
  const [lost, setLost] = useState<Lost[]>([]);
  const api = proposals?.api;
  const online = proposals?.online ?? false;
  const syncedAt = proposals?.offlineSince ?? null;
  const asked = useRef(0);
  /** The ask whose answer is still to come, if it is the newest. */
  const listing = useRef(0);
  const record = `${target}:${id}`;
  const page = useRef({ api, record });
  page.current = { api, record };
  // An answer that comes late still holds the calls of the page it was sent from.
  const here = useCallback(
    () => page.current.api === api && page.current.record === record,
    [api, record],
  );
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const reload = useCallback(() => {
    if (!api || !online || !id || !here()) return;
    const ask = ++asked.current;
    listing.current = ask;
    void Promise.all([
      api.onRecord(target, id),
      target === "work_order"
        ? api.agentFields(id)
        : target === "request"
          ? null
          : api.recordMarks(target, id, siteId),
    ]).then(([waiting, agent]) => {
      if (!live.current || ask !== asked.current) return;
      listing.current = 0;
      setRefused(waiting.kind === "refused");
      if (waiting.kind === "ok") {
        const { proposals: listed } = waiting.value;
        show(listed);
        setLost((was) => afterList(was, { api, record }, listed));
      } else if (waiting.kind === "refused") show([]);
      setFailed(waiting.kind === "unreachable");
      if (agent?.kind === "ok") {
        setFields(agent.value.confirmed);
        setGrantFields(agent.value.granted);
      }
    });
  }, [api, online, target, id, siteId, here, record]);
  useEffect(() => {
    asked.current += 1;
    setRefused(false);
    show([]);
    setFields([]);
    setGrantFields([]);
    setFailed(false);
  }, [api, target, id]);
  // A decision here outranks a read that left before it.
  const setViews = useCallback(
    (
      update: (views: AgentProposalView[]) => AgentProposalView[],
      relist = false,
    ) => {
      if (!here()) return;
      const cut = listing.current === asked.current;
      asked.current += 1;
      // Hum just answered, so an earlier load that failed says nothing now.
      setFailed(false);
      show(update);
      if (relist && cut) reload();
    },
    [here, reload],
  );
  // A proposal made or decided elsewhere leaves the record's version alone, so each sync reads again.
  useEffect(reload, [reload, version, syncedAt]);
  return {
    views,
    fields,
    grantFields,
    failed,
    reload,
    record,
    refused,
    lost,
    setLost,
    setViews,
  };
}

/**
 * The proposal blocks under a record's header and status, oldest first. A
 * work order's page is a full-screen sheet, above the shell's toasts, so its
 * Undo shows in the page; an asset, location or request uses the shell's.
 */
export function RecordProposals({
  proposals,
  state,
  code,
  timeZone,
  lists,
  prepareUndo,
  revealProposalId,
  onReveal,
  onOpenWorkOrder,
  toast,
  onMessage,
  priorityOf,
  onOpenMade,
  correctedOnWeb,
}: {
  proposals: PhoneProposals;
  state: WithSetViews;
  code: string;
  timeZone: string;
  lists: EditLists;
  prepareUndo?: (() => RevealUndo) | undefined;
  revealProposalId?: string;
  onReveal?: (y: number) => void;
  onOpenWorkOrder?: (id: string) => void;
  /** The shell's toast, for a page under no sheet. */
  toast?: (toast: PreviewToast | null) => void;
  /** Without a toast: says a late answer once this page is closed. */
  onMessage?: (text: string) => void;
  /** A merge target's priority, for the note under a merge proposal. */
  priorityOf?: (workOrderId: string) => Priority | null;
  /** The work order a triage approve made, from its toast. */
  onOpenMade?: (made: CreatedRecord) => void;
  /** Rejected work that never started: only the web changes it (#1523). */
  correctedOnWeb?: () => boolean;
}) {
  const { views, failed, reload, lost, setLost, setViews } = state;
  const [busy, setBusy] = useState<string | null>(null);
  /** Decisions on their way: a second press, before `busy` shows, sends nothing. */
  const deciding = useRef(new Set<string>());
  /** One stay on one record, in one session, while this person may read it. */
  const { api } = proposals;
  const { record } = state;
  const stay = useMemo(() => ({ api, record }), [api, record, state.refused]);
  const lostHere = lost.filter(
    (l) => l.stay.api === api && l.stay.record === record,
  );
  const unsure = lostHere.filter((l) => l.now !== "waiting").map((l) => l.view);
  const gone = lostHere.filter((l) => l.now === "gone").map((l) => l.view);
  const mark = (id: string, now: Lost["now"]) =>
    setLost((was) => was.map((l) => (l.view.id === id ? { ...l, now } : l)));
  const sure = (id: string) =>
    setLost((was) => was.filter((l) => l.view.id !== id));
  /** How Hum said a proposal ended. Its lists leave these out, so they show from here for the rest of this stay. */
  const [ended, setEnded] = useState<Kept[]>([]);
  const kept = state.refused
    ? []
    : ended.filter((e) => e.stay === stay).map((e) => e.view);
  const reopen = (id: string) =>
    setEnded((was) => was.filter((e) => e.view.id !== id));
  const keep = (view: AgentProposalView, on: Stay) =>
    setEnded((was) => [
      ...was.filter((e) => e.view.id !== view.id),
      { view, stay: on },
    ]);
  const cards = withKept(views, kept);
  const [refused, setRefused] = useState<{ id: string; line: string } | null>(
    null,
  );
  const bar = useRef<HostInstance>(null);
  const grant = useRef(0);
  const [pendingUndo, setUndo] = useState<{
    stay: Stay;
    key: number;
    expires: number;
    reveal: RevealUndo | undefined;
    view: AgentProposalView;
    text: string;
  } | null>(null);
  const matches = (v: AgentProposalView, decision: AgentProposalView) =>
    v.id === decision.id &&
    v.kind === decision.kind &&
    v.record?.id === decision.record?.id &&
    v.comment?.decision_version === decision.comment?.decision_version &&
    v.undo_remaining_ms !== 0 &&
    !v.final &&
    v.state === decision.state &&
    v.decided?.at === decision.decided?.at &&
    v.undo_until === decision.undo_until;
  // A sync can close or reopen this choice before its local timer fires.
  const undo =
    pendingUndo?.stay === stay &&
    pendingUndo.expires > performance.now() &&
    cards.some(
      (v) => v.id === pendingUndo.view.id && matches(v, pendingUndo.view),
    )
      ? pendingUndo
      : null;
  useEffect(() => {
    if (pendingUndo && !undo) setUndo(null);
  }, [pendingUndo, undo]);
  const revealedUndo = useRef<RevealUndo | undefined>(undefined);
  const activeUndo = useRef(undo);
  activeUndo.current = undo;
  /** A choice or Undo that didn't go through, for a page with no toast. */
  const [missed, setMissed] = useState<string | null>(null);
  const here = useRef(true);
  const shown = useRef(views);
  shown.current = views;
  const { online, offlineSince: syncedAt } = proposals;
  /** One connection: a read from before it dropped may never answer. */
  const line = useMemo(() => ({}), [stay, online]);
  const page = useRef({ stay, line, syncedAt, kept });
  page.current = { stay, line, syncedAt, kept };
  const stackY = useRef<number | null>(null);
  const targetY = useRef<{ id: string; y: number } | null>(null);
  const revealed = useRef<string | null>(null);
  const reveal = () => {
    const target = targetY.current;
    if (
      !target ||
      target.id !== revealProposalId ||
      target.id === revealed.current ||
      stackY.current === null
    )
      return;
    revealed.current = target.id;
    onReveal?.(stackY.current + target.y);
  };
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      for (const timer of timers.current) clearTimeout(timer);
    };
  }, []);
  const later = (ms: number, run: () => void) => {
    timers.current.push(setTimeout(run, ms));
  };
  const replace = (view: AgentProposalView) =>
    setViews((was) => was.map((v) => (v.id === view.id ? view : v)));

  /** The newest decision or read of each proposal: an answer to an older one says nothing now. */
  const newest = useRef(new Map<string, symbol>());
  const start = (id: string) => {
    const turn = Symbol();
    newest.current.set(id, turn);
    return () => newest.current.get(id) === turn;
  };
  /** The read of each proposal still to answer. */
  const reading = useRef(
    new Map<string, { line: object; newest(): boolean }>(),
  );
  /** Asks Hum how a proposal stands, once however many want to know. Only its answer closes one here. */
  const readAgain = async (view: AgentProposalView) => {
    const { id } = view;
    // Its own answer is on the way.
    if (deciding.current.has(id)) return;
    const from = page.current;
    const going = reading.current.get(id);
    if (going?.line === from.line && going.newest()) return;
    const read = { line: from.line, newest: start(id) };
    reading.current.set(id, read);
    const answer = await from.stay.api.detail(id);
    if (reading.current.get(id) === read) reading.current.delete(id);
    if (!here.current || !read.newest() || page.current.stay !== from.stay)
      return;
    if (answer.kind === "unreachable") {
      // A sync since then found no reason to ask twice, so ask for it now.
      if (
        page.current.line === from.line &&
        page.current.syncedAt !== from.syncedAt
      )
        void readAgain(view);
      return;
    }
    if (answer.kind === "refused") {
      reopen(id);
      return;
    }
    const { proposal } = answer.value;
    const had = page.current.kept.find((v) => v.id === id);
    // Still waiting: its block and buttons stay as they are.
    if (proposal.state === "waiting") {
      mark(id, "waiting");
      reopen(id);
      const back = had && returnedLine(proposal);
      if (back) say(back);
      if (!shown.current.some((v) => v.id === id && v.state === "waiting"))
        reload();
      return;
    }
    sure(id);
    keep(proposal, from.stay);
    if (
      had?.state === proposal.state &&
      had.closed_as === proposal.closed_as &&
      had.decided?.at === proposal.decided?.at
    )
      return;
    setViews(
      (was) =>
        was.some((v) => v.id === id)
          ? was.map((v) => (v.id === id ? proposal : v))
          : [...was, proposal],
      true,
    );
    proposals.decided(
      id,
      proposal.undo_until ? Date.parse(proposal.undo_until) : Date.now(),
    );
    // Hum saves it only once its Undo closes, and may not: the sync asks then.
    const after = refreshAfterUndo(proposal, Date.now());
    if (after !== null && !had) later(after, proposals.sync);
    // Its buttons went with no press, so a screen reader hears why.
    const footer = blockFooter(proposal, {
      online: proposals.online,
      offlineSince: proposals.offlineSince,
      timeZone,
      now: Date.now(),
    });
    if (footer.kind !== "buttons")
      AccessibilityInfo.announceForAccessibility(footer.line);
  };
  // Back online, or after a sync, Hum can say what became of a lost decision, and of one it was still finishing.
  useEffect(() => {
    if (!online || state.refused) return;
    for (const view of [...unsure, ...kept.filter((v) => !v.final)])
      void readAgain(view);
  }, [online, syncedAt, stay]);
  /** The sync each was last asked after for, once a list left it out: Hum's list and its answer can disagree, and asking on would never end. */
  const askedGone = useRef(new Map<string, number | null>());
  useEffect(() => {
    if (!online || state.refused) return;
    for (const view of gone) {
      if (askedGone.current.get(view.id) === syncedAt) continue;
      askedGone.current.set(view.id, syncedAt);
      void readAgain(view);
    }
  }, [online, stay, gone.map((v) => v.id).join()]);

  const say = (text: string) => {
    if (toast) toast({ text });
    else if (here.current) setMissed(text);
    else onMessage?.(text);
  };
  /**
   * An answer its page can't show: the person has left it, or its block has
   * gone. `unsettled`: an earlier decision on it got no answer.
   */
  const cameLate = (
    view: AgentProposalView,
    answer: ProposalsAnswer<AgentProposalDecision>,
    from: Stay,
    unsettled: boolean,
  ) => {
    const now = page.current.stay;
    // Someone else's session now: nothing here is about their choice.
    if (now.api !== from.api) return true;
    if (answer.kind === "ok") {
      sure(view.id);
      return false;
    }
    const lostIt = answer.kind === "unreachable";
    if (lostIt)
      setLost((was) => [
        ...was.filter((l) => l.view.id !== view.id),
        { view, stay: from, now: "unsure" },
      ]);
    const onPage = here.current && now.record === from.record;
    if (onPage && (lostIt || shown.current.some((v) => v.id === view.id)))
      return false;
    // How it ended shows here though Hum's list has left it out.
    const { kind } = decisionOutcome(answer, timeZone);
    if (onPage && now === from && (kind === "decided" || kind === "closed"))
      return false;
    if (unsettled) mark(view.id, "unsure");
    // On its own page, the line about the earlier decision says it.
    if (!unsettled || !onPage) say(lateLine(view, answer, unsettled));
    reload();
    proposals.sync();
    if (unsettled && onPage) void readAgain(view);
    return true;
  };

  const settle = (
    view: AgentProposalView,
    outcome: DecisionOutcome,
    text: string,
    from: Stay,
    sent: number,
    reveal?: RevealUndo,
  ) => {
    const line =
      outcome.kind === "refused" || outcome.kind === "changed"
        ? outcome.line
        : undefined;
    setRefused((was) =>
      line ? { id: view.id, line } : was?.id === view.id ? null : was,
    );
    switch (outcome.kind) {
      case "done": {
        replace(outcome.view);
        const until = outcome.view.undo_until;
        // Charge transit against the sample that supplied the remaining time.
        // Older servers provide only the original pair of timestamps.
        const now = performance.now();
        const decidedAt =
          !toast && outcome.view.decided
            ? Date.parse(outcome.view.decided.at)
            : Date.now();
        if (outcome.created) {
          proposals.decided(view.id, Date.now());
          showMade(text, outcome.created);
        } else if (until) {
          const duration =
            outcome.view.undo_remaining_ms ?? Date.parse(until) - decidedAt;
          const remaining = outcome.view.decided
            ? duration - (now - sent)
            : duration;
          proposals.decided(
            view.id,
            toast ? Date.parse(until) : Date.now() + remaining,
          );
          if (toast)
            toast({
              text,
              ms: UNDO_MS,
              action: {
                label: decisionCopy.undo,
                onPress: () => {
                  toast(null);
                  void undoNow(view);
                },
              },
            });
          else if (!here.current) onMessage?.(text);
          else if (
            !outcome.view.final &&
            page.current.stay === from &&
            shown.current.some(
              (v) =>
                v.id === view.id &&
                (v.state === "waiting" || matches(v, outcome.view)),
            )
          ) {
            const expires = now + Math.min(UNDO_MS, remaining);
            if (expires > now) {
              const next = {
                key: ++grant.current,
                view: outcome.view,
                text,
                stay: from,
                expires,
                reveal,
              };
              setUndo(next);
              later(expires - now, () =>
                setUndo((was) => (was === next ? null : was)),
              );
            }
          }
        }
        const after = refreshAfterUndo(outcome.view, decidedAt);
        later(after ?? 0, () => {
          reload();
          proposals.sync();
        });
        if (after !== null && view.kind in laterWrites)
          sayIfReturned(view.id, after);
        return;
      }
      case "decided": {
        const ending = withDecision(
          view,
          outcome.state,
          outcome.decided,
          outcome.closed_as,
        );
        replace(ending);
        // The fresh list leaves it out.
        keep(ending, from);
        sure(view.id);
        reload();
        return;
      }
      case "changed":
        replace(outcome.view);
        return;
      case "closed":
        replace(outcome.view);
        if (!shown.current.some((v) => v.id === view.id))
          keep(outcome.view, from);
        sure(view.id);
        proposals.decided(view.id, Date.now());
        toast?.({ text: outcome.line });
        return;
      case "reload":
        reload();
        return;
      case "refused":
        if (outcome.reload) reload();
        return;
      case "failed":
        // A sync finds out whether Hum is out of reach, so the offline line replaces the buttons.
        proposals.sync();
        return;
    }
  };

  /** The one check still to come for each decision, whose Undo or next confirm ends it. */
  const checks = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const stopChecking = (id: string) => {
    clearTimeout(checks.current.get(id));
    checks.current.delete(id);
  };
  /** Hum saves the later kinds only once their Undo closes, so a confirm can come back, even after the person has left this page. */
  const sayIfReturned = (id: string, ms: number, tries = OUTCOME_TRIES) => {
    stopChecking(id);
    const check = setTimeout(async () => {
      const answer = await api.detail(id);
      if (checks.current.get(id) !== check) return;
      if (page.current.stay.api !== api) return;
      checks.current.delete(id);
      if (answer.kind !== "ok") return;
      const { proposal } = answer.value;
      if (finishing(proposal) && tries > 1) {
        sayIfReturned(id, OUTCOME_WAIT_MS, tries - 1);
        return;
      }
      const line = returnedLine(proposal);
      if (!line) return;
      say(line);
      reload();
      proposals.sync();
    }, ms);
    checks.current.set(id, check);
  };

  const showMade = (text: string, made: CreatedRecord) =>
    toast?.({
      text,
      action: {
        label: decisionCopy.open(made.code),
        onPress: () => {
          toast(null);
          onOpenMade?.(made);
        },
      },
    });
  const confirm = async (view: AgentProposalView, pick: ProposalPick) => {
    if (deciding.current.has(view.id)) return;
    const body = confirmBody(view, pick);
    if (
      view.kind === "change" &&
      correctsWork(writtenFields(view, body)) &&
      correctedOnWeb?.()
    ) {
      setRefused({ id: view.id, line: t("mobile.approvals.planner") });
      return;
    }
    deciding.current.add(view.id);
    setBusy(view.id);
    setMissed(null);
    // An earlier one that got no answer can still reach Hum after this one.
    const unsettled = lostHere.some((l) => l.view.id === view.id);
    mark(view.id, "waiting");
    reopen(view.id);
    const currentTurn = start(view.id);
    const revealUndo = prepareUndo?.();
    let sent = performance.now();
    let answer = await stay.api.confirm(view.id, body);
    const result = answer.kind === "ok" ? answer.value.proposal : null;
    const left = result?.undo_remaining_ms;
    const checkedAt = performance.now();
    // A slow outbound request can consume the whole estimate before Hum
    // even decides. Ask once, never holding the buttons past the grant.
    if (
      !toast &&
      answer.kind === "ok" &&
      result?.undo_until &&
      !result.final &&
      result.id === view.id &&
      result.kind === view.kind &&
      result.record?.id === view.record?.id &&
      left !== undefined &&
      left > 0 &&
      left - (checkedAt - sent) < UNDO_MS &&
      here.current &&
      page.current.line === line &&
      currentTurn()
    ) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const detail = await Promise.race([
        stay.api.detail(view.id),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), left);
        }),
      ]);
      clearTimeout(timer);
      const fresh = detail?.kind === "ok" ? detail.value.proposal : null;
      if (
        !fresh ||
        !matches(fresh, result) ||
        fresh.undo_remaining_ms === undefined ||
        !here.current ||
        page.current.line !== line ||
        !currentTurn()
      ) {
        deciding.current.delete(view.id);
        setBusy((was) => (was === view.id ? null : was));
        if (here.current && page.current.stay === stay && currentTurn()) {
          sure(view.id);
          reload();
          proposals.sync();
        }
        return;
      }
      sent = checkedAt;
      answer = { ...answer, value: { ...answer.value, proposal: fresh } };
    }
    deciding.current.delete(view.id);
    setBusy((was) => (was === view.id ? null : was));
    if (!toast && answer.kind === "ok") {
      if (!currentTurn() || (here.current && page.current.line !== line))
        return;
      const result = answer.value.proposal;
      // A sync can already have brought back a newer card after Undo.
      const current = shown.current.find((v) => v.id === view.id);
      if (
        (current && current.state !== "waiting" && !matches(current, result)) ||
        result.id !== view.id ||
        result.kind !== view.kind ||
        result.record?.id !== view.record?.id ||
        (current?.comment?.decision_version ?? 0) >
          (result.comment?.decision_version ?? 0)
      ) {
        reload();
        return;
      }
    }
    if (cameLate(view, answer, stay, unsettled)) return;
    const outcome = decisionOutcome(answer, timeZone);
    settle(
      view,
      outcome,
      outcome.kind === "done" && outcome.created
        ? approvedToast(view, pick, outcome.created.code)
        : confirmedToast(view, pick),
      stay,
      sent,
      outcome.kind === "done" &&
        !outcome.view.final &&
        (outcome.view.state === "confirmed" ||
          outcome.view.state === "edited") &&
        page.current.line === line
        ? revealUndo
        : undefined,
    );
  };
  const reject = async (
    view: AgentProposalView,
    reason: string,
    seenDecision?: number,
  ): Promise<boolean> => {
    if (deciding.current.has(view.id)) return false;
    deciding.current.add(view.id);
    setBusy(view.id);
    setMissed(null);
    const unsettled = lostHere.some((l) => l.view.id === view.id);
    mark(view.id, "waiting");
    reopen(view.id);
    start(view.id);
    const sent = performance.now();
    const answer = await stay.api.reject(view.id, reason, seenDecision);
    deciding.current.delete(view.id);
    setBusy((was) => (was === view.id ? null : was));
    if (cameLate(view, answer, stay, unsettled)) return false;
    settle(
      view,
      decisionOutcome(answer, timeZone),
      decisionCopy.rejected(view.agent.name),
      stay,
      sent,
    );
    return (
      answer.kind === "refused" &&
      rejectNeedsNewLook(answer.error, seenDecision)
    );
  };
  const undoNow = async (view: AgentProposalView) => {
    setUndo(null);
    reopen(view.id);
    const current = start(view.id);
    const answer = await api.undo(view.id);
    if (!current()) return;
    // A read that left before Hum answered may still say it was decided.
    start(view.id);
    if (page.current.stay.api !== api) return;
    proposals.undone(view.id);
    if (answer.kind === "ok") {
      stopChecking(view.id);
      replace(answer.value.proposal);
    } else {
      say(undoLine(view, answer));
      reload();
    }
  };

  if (cards.length === 0 && !failed && !undo && !missed && !unsure.length)
    return null;
  const undoBar = undo ? (
    <View
      key={undo.key}
      ref={bar}
      collapsable={false}
      onLayout={() => {
        const node = bar.current;
        if (
          !node ||
          !undo.reveal ||
          !prepareUndo ||
          revealedUndo.current === undo.reveal
        )
          return;
        revealedUndo.current = undo.reveal;
        undo.reveal(
          node,
          () =>
            here.current &&
            bar.current === node &&
            activeUndo.current === undo &&
            page.current.line === line &&
            performance.now() < undo.expires,
        );
      }}
    >
      <PhoneHoldUndoBar
        text={undo.text}
        undoLabel={decisionCopy.undo}
        onUndo={() => {
          if (activeUndo.current === undo && performance.now() < undo.expires)
            void undoNow(undo.view);
        }}
        onDismiss={() => setUndo(null)}
      />
    </View>
  ) : null;
  return (
    <View
      style={styles.stack}
      onLayout={
        revealProposalId
          ? (e) => {
              stackY.current = e.nativeEvent.layout.y;
              reveal();
            }
          : undefined
      }
    >
      {missed ? <Note tone="neutral" icon="alert" body={missed} /> : null}
      {unsure.map((view) => (
        <Note
          key={view.id}
          tone="neutral"
          icon="alert"
          body={lateLine(view, { kind: "unreachable" })}
          action={
            <TextButton
              align="start"
              label={blockCopy.tryAgain}
              onPress={() => {
                reload();
                void readAgain(view);
              }}
            />
          }
        />
      ))}
      {failed && unsure.length === 0 ? (
        <Note
          tone="neutral"
          icon="alert"
          title={blockCopy.failedTitle}
          body={blockCopy.failedChange(code)}
          action={
            <TextButton
              align="start"
              label={blockCopy.tryAgain}
              onPress={reload}
            />
          }
        />
      ) : null}
      {cards.map((view) => (
        <View
          key={view.id}
          style={styles.stack}
          onLayout={
            view.id === revealProposalId
              ? (e) => {
                  targetY.current = { id: view.id, y: e.nativeEvent.layout.y };
                  reveal();
                }
              : undefined
          }
        >
          {view.id === undo?.view.id ? undoBar : null}
          <ProposalBlock
            view={view}
            timeZone={timeZone}
            online={proposals.online}
            offlineSince={proposals.offlineSince}
            busy={busy === view.id}
            lists={lists}
            problem={refused?.id === view.id ? refused.line : null}
            note={priorityOf ? mergeNote(view, priorityOf) : null}
            onDeadline={() => void readAgain(view)}
            onConfirm={(pick) => void confirm(view, pick)}
            onReject={(reason, seen) => reject(view, reason, seen)}
            onOpenWorkOrder={onOpenWorkOrder}
          />
        </View>
      ))}
    </View>
  );
}

/** The work order page's blocks (#572). */
export const WorkOrderProposals = RecordProposals;

/** A request's triage proposals in Request triage, above its actions (#575). */
export function RequestProposals({
  proposals,
  requestId,
  code,
  timeZone,
  lists,
  toast,
  priorityOf,
  onOpenMade,
}: {
  proposals: PhoneProposals;
  requestId: string;
  code: string;
  timeZone: string;
  lists: EditLists;
  toast: (toast: PreviewToast | null) => void;
  priorityOf: (workOrderId: string) => Priority | null;
  onOpenMade: (made: CreatedRecord) => void;
}) {
  const state = useRecordProposals(proposals, "request", requestId, 0);
  return (
    <RecordProposals
      proposals={proposals}
      state={state}
      code={code}
      timeZone={timeZone}
      lists={lists}
      toast={toast}
      priorityOf={priorityOf}
      onOpenMade={onOpenMade}
    />
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.xl },
});
