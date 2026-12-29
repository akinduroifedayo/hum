import {
  type AgentProposalView,
  isCreateProposal,
  type Priority,
  rejectNeedsNewLook,
  UNDO_MS,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { Tag } from "../asset-types/ui";
import { Note, TextButton } from "../auth/ui";
import { SKELETON_DELAY_MS } from "../inbox/notifications.ts";
import { SkeletonBars } from "../shell/states";
import { HumText, LargeTitle, RecordTag, useShell } from "../shell/ui";
import { blockCopy, decisionCopy, queueCopy } from "./copy.ts";
import {
  type CreatedRecord,
  confirmBody,
  confirmedToast,
  createdToast,
  createTitle,
  decisionOutcome,
  type EditLists,
  lateLine,
  mergeNote,
  type ProposalPick,
  placeLine,
  undoLine,
  withDecision,
} from "./model.ts";
import { ProposalBlock } from "./ProposalBlock";
import type { PhoneProposals, PreviewToast } from "./phone.ts";

/**
 * A create proposal's preview (DESIGN *Create proposals*): the `New` chip,
 * the proposed title or name and the place, then the same block. Confirm
 * creates one work order, asset or location and is final; Reject keeps its
 * Undo. A triage proposal whose request this phone doesn't hold opens here
 * too, under the request's code.
 */
export function CreatePreview({
  proposals,
  proposalId,
  timeZone,
  lists,
  toast,
  onOpenWorkOrder,
  onOpenRecord,
  onOpenRequest,
  priorityOf,
  onDone,
}: {
  proposals: PhoneProposals;
  proposalId: string;
  timeZone: string;
  lists: EditLists;
  /** The shell's toast: this page sits in the Inbox tab, under no sheet. */
  toast: (toast: PreviewToast | null) => void;
  onOpenWorkOrder: (workOrder: { id: string; code: string }) => void;
  /** A confirmed asset or location create's record. */
  onOpenRecord: (record: Required<CreatedRecord>) => void;
  /** A confirmed request; left out where this phone holds none to open. */
  onOpenRequest?: ((request: CreatedRecord) => void) | undefined;
  /** A triage merge's target, for `WO-1042 keeps Priority 3.` */
  priorityOf: (workOrderId: string) => Priority | null;
  onDone: () => void;
}) {
  const { colors, type } = useShell();
  const { api } = proposals;
  const [view, setView] = useState<AgentProposalView | null>(null);
  const [failed, setFailed] = useState(false);
  const [waited, setWaited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  /** A decision is on its way: a second press, before `busy` shows, sends nothing. */
  const deciding = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const load = useCallback(() => {
    setFailed(false);
    void api.detail(proposalId).then((answer) => {
      if (!live.current) return;
      if (answer.kind === "ok") setView(answer.value.proposal);
      else {
        setFailed(true);
        // No longer theirs to read, so its buttons go too.
        if (answer.kind === "refused") setView(null);
      }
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

  /** Back to the list, unless the person is already somewhere else. */
  const leave = () => {
    if (live.current) onDone();
  };

  const decide = async (
    shown: AgentProposalView,
    send: () => ReturnType<typeof api.confirm>,
    done: (decided: AgentProposalView, created: CreatedRecord | null) => void,
  ): Promise<void> => {
    if (deciding.current) return;
    deciding.current = true;
    setBusy(true);
    const answer = await send();
    deciding.current = false;
    const outcome = decisionOutcome(answer, timeZone);
    if (!live.current) {
      // The person has moved on: what they see now stays, and the toast tells them.
      if (outcome.kind === "done") done(outcome.view, outcome.created);
      else if (answer.kind !== "ok") {
        toast({ text: lateLine(shown, answer) });
        proposals.sync();
      }
      return;
    }
    setBusy(false);
    setFailed(outcome.kind === "failed");
    setProblem(outcome.kind === "refused" ? outcome.line : null);
    switch (outcome.kind) {
      case "done":
        done(outcome.view, outcome.created);
        break;
      case "decided":
        setView(
          withDecision(
            shown,
            outcome.state,
            outcome.decided,
            outcome.closed_as,
          ),
        );
        load();
        break;
      case "changed":
        setView(outcome.view);
        break;
      case "closed":
        proposals.decided(shown.id, Date.now());
        toast({ text: outcome.line });
        onDone();
        break;
      case "reload":
        if (
          answer.kind === "refused" &&
          (answer.error.error === "role_refused" ||
            answer.error.error === "not_found")
        ) {
          toast({ text: lateLine(shown, answer) });
          proposals.sync();
          onDone();
        } else load();
        break;
      case "failed":
        // A sync finds out whether Hum is out of reach, so the offline line replaces the buttons.
        proposals.sync();
        break;
    }
  };

  const confirm = (shown: AgentProposalView, pick: ProposalPick) => {
    void decide(
      shown,
      () => api.confirm(shown.id, confirmBody(shown, pick)),
      (decided, created) => {
        proposals.sync();
        if (created) {
          proposals.decided(shown.id, Date.now());
          const { target } = created;
          const text = createdToast(shown, pick, created.code);
          const open = (label: string, onOpen: () => void) =>
            toast({
              text,
              action: {
                label,
                onPress: () => {
                  toast(null);
                  onOpen();
                },
              },
            });
          if (target === "request") {
            if (onOpenRequest)
              open(decisionCopy.openRequest, () => onOpenRequest(created));
            else toast({ text });
          } else
            open(decisionCopy.open(created.code), () => {
              if (target && target !== "work_order")
                onOpenRecord({ ...created, target });
              else onOpenWorkOrder(created);
            });
        } else if (decided.undo_until)
          undoToast(shown, decided, confirmedToast(shown, pick));
        else proposals.decided(shown.id, Date.now());
        leave();
      },
    );
  };

  const undoToast = (
    shown: AgentProposalView,
    decided: AgentProposalView,
    text: string,
  ) => {
    const until = decided.undo_until
      ? Date.parse(decided.undo_until)
      : Date.now();
    proposals.decided(shown.id, until);
    toast({
      text,
      ms: UNDO_MS,
      action: {
        label: decisionCopy.undo,
        onPress: () => {
          toast(null);
          void api.undo(shown.id).then((answer) => {
            // Refused or unanswered, Hum's list says where it stands now.
            proposals.undone(shown.id);
            if (answer.kind !== "ok") toast({ text: undoLine(shown, answer) });
          });
        },
      },
    });
  };

  const reject = async (
    shown: AgentProposalView,
    reason: string,
    seenDecision?: number,
  ): Promise<boolean> => {
    let again = false;
    await decide(
      shown,
      async () => {
        const answer = await api.reject(shown.id, reason, seenDecision);
        again =
          answer.kind === "refused" &&
          rejectNeedsNewLook(answer.error, seenDecision);
        return answer;
      },
      (decided) => {
        undoToast(shown, decided, decisionCopy.rejected(shown.agent.name));
        leave();
      },
    );
    return again;
  };

  if (!view)
    return failed ? (
      <FailedNote onRetry={load} />
    ) : waited ? (
      <SkeletonBars shape="document" label={queueCopy.title} />
    ) : null;

  const place = placeLine(view);
  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <View style={styles.chipLine}>
          {isCreateProposal(view.kind) ? (
            // A request's title says `New request` already.
            view.kind === "request_create" ? null : (
              <Tag label={queueCopy.newChip} />
            )
          ) : view.record ? (
            <RecordTag code={view.record.code} />
          ) : null}
        </View>
        <LargeTitle kind="record" text={createTitle(view)} />
        <WordsBy by={view.record?.title_by} />
        {place ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {place}
          </HumText>
        ) : null}
      </View>
      {failed ? <FailedNote onRetry={load} /> : null}
      <ProposalBlock
        view={view}
        timeZone={timeZone}
        online={proposals.online}
        offlineSince={proposals.offlineSince}
        busy={busy}
        lists={lists}
        problem={problem}
        note={mergeNote(view, priorityOf)}
        onConfirm={(pick) => confirm(view, pick)}
        onReject={(reason, seen) => reject(view, reason, seen)}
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
