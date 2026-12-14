import {
  type AgentProposalView,
  UNDO_MS,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Note, TextButton } from "../auth/ui";
import { PhoneHoldUndoBar } from "../work-orders/HoldSection";
import { blockCopy, decisionCopy } from "./copy.ts";
import {
  confirmBody,
  confirmedToast,
  type DecisionOutcome,
  decisionOutcome,
  type EditLists,
  type ProposalPick,
  refreshAfterUndo,
  withDecision,
} from "./model.ts";
import { ProposalBlock } from "./ProposalBlock";
import type { PhoneProposals } from "./phone.ts";

export interface WorkOrderProposalsState {
  views: AgentProposalView[];
  fields: WorkOrderAgentField[];
  /** Fields an agent wrote under a grant (#573). */
  grantFields: WorkOrderGrantField[];
  failed: boolean;
  reload: () => void;
}

/**
 * The open work order's waiting proposals and its agent-set fields (#572,
 * #573).
 * Read online only, again after each sync; the phone keeps no copy.
 */
export function useWorkOrderProposals(
  proposals: PhoneProposals | undefined,
  workOrderId: string,
  version: number,
): WorkOrderProposalsState & {
  setViews: (
    update: (views: AgentProposalView[]) => AgentProposalView[],
  ) => void;
} {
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
    if (!api || !online) return;
    const ask = ++asked.current;
    void Promise.all([
      api.onWorkOrder(workOrderId),
      api.agentFields(workOrderId),
    ]).then(([waiting, agent]) => {
      if (!live.current || ask !== asked.current) return;
      if (waiting.kind === "ok") show(waiting.value.proposals);
      else if (waiting.kind === "refused") show([]);
      setFailed(waiting.kind === "unreachable");
      if (agent.kind === "ok") {
        setFields(agent.value.confirmed);
        setGrantFields(agent.value.granted);
      }
    });
  }, [api, online, workOrderId]);
  // A decision here outranks a read that left before it.
  const setViews = useCallback(
    (update: (views: AgentProposalView[]) => AgentProposalView[]) => {
      asked.current += 1;
      show(update);
    },
    [],
  );
  // A proposal made or decided elsewhere leaves the record's version alone, so each sync reads again.
  useEffect(reload, [reload, version, syncedAt]);
  return { views, fields, grantFields, failed, reload, setViews };
}

/**
 * The proposal blocks under the work order's header and status, oldest
 * first, with the in-page Undo: the page is a full-screen sheet, above the
 * shell's toasts.
 */
export function WorkOrderProposals({
  proposals,
  state,
  code,
  timeZone,
  lists,
  reveal,
  onReveal,
  onOpenWorkOrder,
}: {
  proposals: PhoneProposals;
  state: ReturnType<typeof useWorkOrderProposals>;
  code: string;
  timeZone: string;
  lists: EditLists;
  /** Opened from the Agent proposals list: scroll to the blocks once they show. */
  reveal: boolean;
  onReveal: (y: number) => void;
  onOpenWorkOrder: (id: string) => void;
}) {
  const { views, failed, reload, setViews } = state;
  const [busy, setBusy] = useState<string | null>(null);
  const [failedDecision, setFailedDecision] = useState(false);
  const [refused, setRefused] = useState<{ id: string; line: string } | null>(
    null,
  );
  const [undo, setUndo] = useState<{ id: string; text: string } | null>(null);
  const revealed = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
    },
    [],
  );
  // Back online, the blocks read again and the buttons return.
  useEffect(() => {
    if (proposals.online) setFailedDecision(false);
  }, [proposals.online]);
  const later = (ms: number, run: () => void) => {
    timers.current.push(setTimeout(run, ms));
  };
  const replace = (view: AgentProposalView) =>
    setViews((was) => was.map((v) => (v.id === view.id ? view : v)));

  const settle = (
    view: AgentProposalView,
    outcome: DecisionOutcome,
    text: string,
  ) => {
    setFailedDecision(outcome.kind === "failed");
    setRefused(
      outcome.kind === "refused" ? { id: view.id, line: outcome.line } : null,
    );
    switch (outcome.kind) {
      case "done": {
        replace(outcome.view);
        const until = outcome.view.undo_until;
        if (until) {
          proposals.decided(view.id, Date.parse(until));
          setUndo({ id: view.id, text });
          later(UNDO_MS, () =>
            setUndo((was) => (was?.id === view.id ? null : was)),
          );
        }
        const after = refreshAfterUndo(outcome.view, Date.now());
        later(after ?? 0, () => {
          reload();
          proposals.sync();
        });
        return;
      }
      case "decided":
        replace(withDecision(view, outcome.state, outcome.decided));
        reload();
        return;
      case "changed":
      case "closed":
        replace(outcome.view);
        return;
      case "reload":
        reload();
        return;
      case "refused":
        return;
      case "failed":
        // A sync finds out whether Hum is out of reach, so the offline line replaces the buttons.
        proposals.sync();
        return;
    }
  };

  const confirm = async (view: AgentProposalView, pick: ProposalPick) => {
    setBusy(view.id);
    const answer = await proposals.api.confirm(
      view.id,
      confirmBody(view, pick),
    );
    setBusy(null);
    settle(view, decisionOutcome(answer), confirmedToast(view, pick));
  };
  const reject = async (view: AgentProposalView, reason: string) => {
    setBusy(view.id);
    const answer = await proposals.api.reject(view.id, reason);
    setBusy(null);
    settle(
      view,
      decisionOutcome(answer),
      decisionCopy.rejected(view.agent.name),
    );
  };
  const undoNow = async (id: string) => {
    setUndo(null);
    const answer = await proposals.api.undo(id);
    if (answer.kind === "ok") {
      replace(answer.value.proposal);
      proposals.undone(id);
    } else reload();
  };

  if (views.length === 0 && !failed) return null;
  return (
    <View
      style={styles.stack}
      onLayout={(e) => {
        if (!reveal || revealed.current || views.length === 0) return;
        revealed.current = true;
        onReveal(e.nativeEvent.layout.y);
      }}
    >
      {undo ? (
        <PhoneHoldUndoBar
          text={undo.text}
          undoLabel={decisionCopy.undo}
          onUndo={() => void undoNow(undo.id)}
          onDismiss={() => setUndo(null)}
        />
      ) : null}
      {failed || failedDecision ? (
        <Note
          tone="neutral"
          icon="alert"
          title={blockCopy.failedTitle}
          body={blockCopy.failedChange(code)}
          action={
            <TextButton
              align="start"
              label={blockCopy.tryAgain}
              onPress={() => {
                setFailedDecision(false);
                reload();
              }}
            />
          }
        />
      ) : null}
      {views.map((view) => (
        <ProposalBlock
          key={view.id}
          view={view}
          timeZone={timeZone}
          online={proposals.online}
          offlineSince={proposals.offlineSince}
          busy={busy === view.id}
          lists={lists}
          problem={refused?.id === view.id ? refused.line : null}
          onConfirm={(pick) => void confirm(view, pick)}
          onReject={(reason) => void reject(view, reason)}
          onOpenWorkOrder={onOpenWorkOrder}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
});
