import { type AgentProposalView, type Priority, UNDO_MS } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Note, TextButton } from "../auth/ui";
import { SKELETON_DELAY_MS } from "../inbox/notifications.ts";
import { Badge } from "../people/ui";
import { SkeletonBars } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { blockCopy, decisionCopy, queueCopy } from "./copy.ts";
import {
  confirmBody,
  createTitle,
  type DecisionOutcome,
  decisionOutcome,
  type EditLists,
  type ProposalPick,
  placeLine,
  urgencyOption,
  withDecision,
} from "./model.ts";
import { ProposalBlock } from "./ProposalBlock";
import type { PhoneProposals, PreviewToast } from "./phone.ts";

/**
 * A create proposal's preview (DESIGN *Create proposals*): the `New` chip,
 * the proposed title and the place, then the same block. Confirm creates
 * one work order and is final; Reject keeps its Undo.
 */
export function CreatePreview({
  proposals,
  proposalId,
  timeZone,
  lists,
  toast,
  onOpenWorkOrder,
  onDone,
}: {
  proposals: PhoneProposals;
  proposalId: string;
  timeZone: string;
  lists: EditLists;
  /** The shell's toast: this page sits in the Inbox tab, under no sheet. */
  toast: (toast: PreviewToast | null) => void;
  onOpenWorkOrder: (workOrder: { id: string; code: string }) => void;
  onDone: () => void;
}) {
  const { colors } = useShell();
  const { api } = proposals;
  const [view, setView] = useState<AgentProposalView | null>(null);
  const [failed, setFailed] = useState(false);
  const [waited, setWaited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [seen, setSeen] = useState<Priority | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const load = useCallback(() => {
    setFailed(false);
    void api.detail(proposalId).then((answer) => {
      if (!live.current) return;
      if (answer.kind === "ok") setView(answer.value.proposal);
      else setFailed(true);
    });
  }, [api, proposalId]);
  useEffect(load, [load]);
  const { online } = proposals;
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) load();
    wasOnline.current = online;
  }, [online, load]);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  const decide = async (
    shown: AgentProposalView,
    send: () => ReturnType<typeof api.confirm>,
    done: (
      decided: AgentProposalView,
      created: { id: string; code: string } | null,
    ) => void,
  ): Promise<DecisionOutcome["kind"] | null> => {
    setBusy(true);
    const outcome = decisionOutcome(await send());
    if (!live.current) return null;
    setBusy(false);
    setFailed(outcome.kind === "failed");
    setProblem(outcome.kind === "refused" ? outcome.line : null);
    switch (outcome.kind) {
      case "done":
        done(outcome.view, outcome.created);
        break;
      case "decided":
        setView(withDecision(shown, outcome.state, outcome.decided));
        load();
        break;
      case "changed":
      case "closed":
        setView(outcome.view);
        break;
      case "reload":
        load();
        break;
      case "failed":
        // A sync finds out whether Hum is out of reach, so the offline line replaces the buttons.
        proposals.sync();
        break;
    }
    return outcome.kind;
  };

  const confirm = (shown: AgentProposalView, pick: ProposalPick) => {
    const picked = urgencyOption(shown, pick.urgency)?.priority ?? null;
    void decide(
      shown,
      () => api.confirm(shown.id, confirmBody(shown, pick)),
      (_decided, created) => {
        proposals.decided(shown.id, Date.now());
        proposals.sync();
        if (created)
          toast({
            text: decisionCopy.created(created.code, shown.agent.name),
            action: {
              label: decisionCopy.open(created.code),
              onPress: () => {
                toast(null);
                onOpenWorkOrder(created);
              },
            },
          });
        onDone();
      },
    ).then((kind) => {
      // Hum refused on a moved priority: the block shows the level picked against the new one.
      if (kind === "changed") setSeen(picked);
    });
  };

  const reject = (shown: AgentProposalView, reason: string) =>
    void decide(
      shown,
      () => api.reject(shown.id, reason),
      (decided) => {
        const until = decided.undo_until
          ? Date.parse(decided.undo_until)
          : Date.now();
        proposals.decided(shown.id, until);
        toast({
          text: decisionCopy.rejected(shown.agent.name),
          ms: UNDO_MS,
          action: {
            label: decisionCopy.undo,
            onPress: () => {
              toast(null);
              void api.undo(shown.id).then(() => proposals.undone(shown.id));
            },
          },
        });
        onDone();
      },
    );

  if (!view)
    return failed ? (
      <FailedNote onRetry={load} />
    ) : waited ? (
      <SkeletonBars shape="document" label={queueCopy.title} />
    ) : null;

  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <View style={styles.chipLine}>
          <Badge label={queueCopy.newChip} />
        </View>
        <HumText
          type="title-page"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {createTitle(view)}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {placeLine(view)}
        </HumText>
      </View>
      {failed ? <FailedNote onRetry={load} /> : null}
      <ProposalBlock
        view={view}
        timeZone={timeZone}
        online={proposals.online}
        offlineSince={proposals.offlineSince}
        busy={busy}
        lists={lists}
        seenPriority={seen}
        problem={problem}
        onConfirm={(pick) => confirm(view, pick)}
        onReject={(reason) => reject(view, reason)}
      />
    </View>
  );
}

function FailedNote({ onRetry }: { onRetry: () => void }) {
  return (
    <Note
      tone="neutral"
      icon="alert"
      title={blockCopy.failedTitle}
      body={blockCopy.failedCreate}
      action={
        <TextButton
          align="start"
          label={blockCopy.tryAgain}
          onPress={onRetry}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  head: { gap: spacing.unit },
  chipLine: { flexDirection: "row" },
});
