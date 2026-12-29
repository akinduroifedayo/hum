import {
  type AgentProposalDecision,
  type AgentProposalView,
  laterWrites,
  type Priority,
  type ProposalTarget,
  UNDO_MS,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { Note, TextButton } from "../auth/ui";
import { PhoneHoldUndoBar } from "../work-orders/HoldSection";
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

type WithSetViews = RecordProposalsState & {
  setViews: (
    update: (views: AgentProposalView[]) => AgentProposalView[],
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
  const api = proposals?.api;
  const online = proposals?.online ?? false;
  const syncedAt = proposals?.offlineSince ?? null;
  const asked = useRef(0);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const reload = useCallback(() => {
    if (!api || !online || !id) return;
    const ask = ++asked.current;
    void Promise.all([
      api.onRecord(target, id),
      target === "work_order"
        ? api.agentFields(id)
        : target === "request"
          ? null
          : api.recordMarks(target, id, siteId),
    ]).then(([waiting, agent]) => {
      if (!live.current || ask !== asked.current) return;
      if (waiting.kind === "ok") show(waiting.value.proposals);
      else if (waiting.kind === "refused") show([]);
      setFailed(waiting.kind === "unreachable");
      if (agent?.kind === "ok") {
        setFields(agent.value.confirmed);
        setGrantFields(agent.value.granted);
      }
    });
  }, [api, online, target, id, siteId]);
  useEffect(() => {
    asked.current += 1;
    show([]);
    setFields([]);
    setGrantFields([]);
    setFailed(false);
  }, [target, id]);
  // A decision here outranks a read that left before it.
  const setViews = useCallback(
    (update: (views: AgentProposalView[]) => AgentProposalView[]) => {
      asked.current += 1;
      // Hum just answered, so an earlier load that failed says nothing now.
      setFailed(false);
      show(update);
    },
    [],
  );
  // A proposal made or decided elsewhere leaves the record's version alone, so each sync reads again.
  useEffect(reload, [reload, version, syncedAt]);
  return { views, fields, grantFields, failed, reload, setViews };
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
  revealProposalId,
  onReveal,
  onOpenWorkOrder,
  toast,
  onMessage,
  priorityOf,
  onOpenMade,
}: {
  proposals: PhoneProposals;
  state: WithSetViews;
  code: string;
  timeZone: string;
  lists: EditLists;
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
}) {
  const { views, failed, reload, setViews } = state;
  const [busy, setBusy] = useState<string | null>(null);
  /** Decisions on their way: a second press, before `busy` shows, sends nothing. */
  const deciding = useRef(new Set<string>());
  /** Decisions that got no answer, each on its record's page: Hum may have saved them. Kept until a read says. */
  const [lost, setLost] = useState<{ view: AgentProposalView; code: string }[]>(
    [],
  );
  const unsure = lost.filter((l) => l.code === code).map((l) => l.view);
  const sure = (id: string) =>
    setLost((was) => was.filter((l) => l.view.id !== id));
  const [refused, setRefused] = useState<{ id: string; line: string } | null>(
    null,
  );
  const [undo, setUndo] = useState<{
    view: AgentProposalView;
    text: string;
  } | null>(null);
  /** A choice or Undo that didn't go through, for a page with no toast. */
  const [missed, setMissed] = useState<string | null>(null);
  const here = useRef(true);
  const shown = useRef(views);
  shown.current = views;
  const page = useRef({ api: proposals.api, code });
  page.current = { api: proposals.api, code };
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
  /** Asks Hum how a proposal stands. Only its answer closes one here. */
  const readAgain = async (view: AgentProposalView) => {
    const from = page.current;
    const current = start(view.id);
    const answer = await from.api.detail(view.id);
    if (
      answer.kind !== "ok" ||
      !here.current ||
      !current() ||
      page.current.api !== from.api ||
      page.current.code !== from.code
    )
      return;
    const { proposal } = answer.value;
    sure(view.id);
    // Still waiting: its block and buttons stay as they are.
    if (proposal.state === "waiting") return;
    // A sync's list leaves out one that isn't waiting, so it may have gone.
    setViews((was) =>
      was.some((v) => v.id === proposal.id)
        ? was.map((v) => (v.id === proposal.id ? proposal : v))
        : [...was, proposal],
    );
    proposals.decided(
      view.id,
      proposal.undo_until ? Date.parse(proposal.undo_until) : Date.now(),
    );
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
  // Back online, or after a sync, Hum can say what became of a lost decision.
  const { online, offlineSince: syncedAt } = proposals;
  useEffect(() => {
    if (online) for (const view of unsure) void readAgain(view);
  }, [online, syncedAt, code]);

  const say = (text: string) => {
    if (toast) toast({ text });
    else if (here.current) setMissed(text);
    else onMessage?.(text);
  };
  /** An answer whose block has left the screen: the block can't show it. */
  const cameLate = (
    view: AgentProposalView,
    answer: ProposalsAnswer<AgentProposalDecision>,
  ) => {
    if (answer.kind === "ok") return false;
    if (here.current && shown.current.some((v) => v.id === view.id))
      return false;
    say(lateLine(view, answer));
    reload();
    proposals.sync();
    return true;
  };

  const settle = (
    view: AgentProposalView,
    outcome: DecisionOutcome,
    text: string,
  ) => {
    if (outcome.kind === "failed")
      setLost((was) => [...was, { view, code: page.current.code }]);
    setRefused(
      outcome.kind === "refused" ? { id: view.id, line: outcome.line } : null,
    );
    switch (outcome.kind) {
      case "done": {
        replace(outcome.view);
        const until = outcome.view.undo_until;
        if (outcome.created) {
          proposals.decided(view.id, Date.now());
          showMade(text, outcome.created);
        } else if (until) {
          proposals.decided(view.id, Date.parse(until));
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
          else if (here.current) {
            setUndo({ view, text });
            later(UNDO_MS, () =>
              setUndo((was) => (was?.view.id === view.id ? null : was)),
            );
          } else onMessage?.(text);
        }
        const after = refreshAfterUndo(outcome.view, Date.now());
        later(after ?? 0, () => {
          reload();
          proposals.sync();
        });
        if (after !== null && view.kind in laterWrites)
          sayIfReturned(view.id, after);
        return;
      }
      case "decided":
        replace(
          withDecision(view, outcome.state, outcome.decided, outcome.closed_as),
        );
        reload();
        return;
      case "changed":
        replace(outcome.view);
        return;
      case "closed":
        replace(outcome.view);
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
      const answer = await proposals.api.detail(id);
      if (checks.current.get(id) !== check) return;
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
    deciding.current.add(view.id);
    setBusy(view.id);
    setMissed(null);
    sure(view.id);
    start(view.id);
    const answer = await proposals.api.confirm(
      view.id,
      confirmBody(view, pick),
    );
    deciding.current.delete(view.id);
    setBusy(null);
    if (cameLate(view, answer)) return;
    const outcome = decisionOutcome(answer, timeZone);
    settle(
      view,
      outcome,
      outcome.kind === "done" && outcome.created
        ? approvedToast(view, pick, outcome.created.code)
        : confirmedToast(view, pick),
    );
  };
  const reject = async (view: AgentProposalView, reason: string) => {
    if (deciding.current.has(view.id)) return;
    deciding.current.add(view.id);
    setBusy(view.id);
    setMissed(null);
    sure(view.id);
    start(view.id);
    const answer = await proposals.api.reject(view.id, reason);
    deciding.current.delete(view.id);
    setBusy(null);
    if (cameLate(view, answer)) return;
    settle(
      view,
      decisionOutcome(answer, timeZone),
      decisionCopy.rejected(view.agent.name),
    );
  };
  const undoNow = async (view: AgentProposalView) => {
    setUndo(null);
    start(view.id);
    const answer = await proposals.api.undo(view.id);
    proposals.undone(view.id);
    if (answer.kind === "ok") {
      stopChecking(view.id);
      replace(answer.value.proposal);
    } else {
      say(undoLine(view, answer));
      reload();
    }
  };

  if (views.length === 0 && !failed && !undo && !missed && !unsure.length)
    return null;
  const undoBar = undo ? (
    <PhoneHoldUndoBar
      text={undo.text}
      undoLabel={decisionCopy.undo}
      onUndo={() => void undoNow(undo.view)}
      onDismiss={() => setUndo(null)}
    />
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
      {views.some((view) => view.id === undo?.view.id) ? null : undoBar}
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
      {views.map((view) => (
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
            onReject={(reason) => void reject(view, reason)}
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
