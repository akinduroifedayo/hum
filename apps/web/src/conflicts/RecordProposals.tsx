import {
  type AgentProposalSource,
  type AgentProposalView,
  siteClock,
  type WorkOrdersView,
} from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AgentProposalsApi,
  ProposalFailure,
} from "../agent-proposals-api.ts";
import { proposalsCopy as copy } from "../agent-proposals-copy.ts";
import {
  confirmBody,
  decisionToast,
  type ProposalPick,
  refusalOf,
  startUndo,
  withDecided,
} from "../agent-proposals-model.ts";
import { LoadFailed } from "../shell/States.tsx";
import { ProposalBlock } from "./ProposalBlock.tsx";
import { ProposalUndoToast } from "./ProposalUndoToast.tsx";
import { useProposalUndo } from "./useProposalUndo.ts";

const POLL_MS = 15_000;

type Load =
  | { kind: "loading" }
  | { kind: "loaded"; proposals: AgentProposalView[]; at: number }
  | { kind: "failed" };

/**
 * The waiting proposals on one work order (DESIGN.md #554, *On the record*):
 * one block each, oldest first, under the header and status block, for
 * everyone who reads the record. Read again every 15 seconds while shown.
 */
export function RecordProposals({
  api,
  workOrderId,
  record,
  code,
  timeZone,
  online,
  options,
  notify,
  onChanged,
  onCountsChanged,
  onOpenSource,
  canOpen,
}: {
  api: AgentProposalsApi;
  workOrderId: string;
  /** The record as the page shows it: a new one reads the proposals again. */
  record: unknown;
  code: string;
  timeZone: string;
  online: boolean;
  options: WorkOrdersView | null;
  notify: (text: string) => void;
  /** The record's fields moved: read the work order again. */
  onChanged: () => void;
  /** A decision or an Undo moved the waiting counts. */
  onCountsChanged?: (() => void) | undefined;
  onOpenSource: (source: AgentProposalSource) => void;
  canOpen?: (source: AgentProposalSource) => boolean;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const countsChanged = useRef(onCountsChanged);
  countsChanged.current = onCountsChanged;
  const shown = useRef<AgentProposalView[]>([]);
  shown.current = load.kind === "loaded" ? load.proposals : [];
  const asked = useRef(0);

  const reload = useCallback(() => {
    const ask = ++asked.current;
    void api.onWorkOrder(workOrderId).then((result) => {
      if (ask !== asked.current) return;
      if (result.ok) {
        const proposals = [...result.value.proposals].sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        );
        // A decision made elsewhere, now final, has moved the record.
        const moved = shown.current.some(
          (p) => !proposals.some((n) => n.id === p.id && n.final === p.final),
        );
        setLoad({ kind: "loaded", proposals, at: Date.now() });
        if (moved) {
          changed.current();
          countsChanged.current?.();
        }
      } else if (result.error.error !== "no_connection")
        setLoad((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
    });
  }, [api, workOrderId]);

  // A new record is a fresh read.
  useEffect(() => {
    reload();
  }, [reload, record]);
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [online, reload]);

  const undoing = useProposalUndo({
    api,
    online,
    onClosed: () => {
      reload();
      changed.current();
    },
  });

  const put = (view: AgentProposalView) =>
    setLoad((was) =>
      was.kind === "loaded"
        ? {
            ...was,
            proposals: was.proposals.map((p) => (p.id === view.id ? view : p)),
          }
        : was,
    );

  const refused = (view: AgentProposalView, failure: ProposalFailure) => {
    const refusal = refusalOf(failure);
    if (refusal.kind === "replace") {
      put(refusal.view);
      if (refusal.toast) notify(refusal.toast);
    } else if (refusal.kind === "decided")
      put(withDecided(view, refusal.state, refusal.decided));
    else if (refusal.kind === "toast") notify(refusal.text);
    else if (refusal.toast) notify(refusal.toast);
    reload();
    changed.current();
    onCountsChanged?.();
  };

  const decide = async (
    view: AgentProposalView,
    decision:
      | { kind: "confirm"; pick: ProposalPick }
      | { kind: "reject"; reason: string },
  ): Promise<boolean> => {
    if (busy || !online) return false;
    setBusy(true);
    const result =
      decision.kind === "confirm"
        ? await api.confirm(view.id, confirmBody(view, decision.pick))
        : await api.reject(view.id, decision.reason);
    setBusy(false);
    if (!result.ok) {
      if (result.error.error === "no_connection") notify(offlineLine());
      else refused(view, result.error);
      return false;
    }
    put(result.value.proposal);
    onCountsChanged?.();
    undoing.start(
      startUndo(
        view.id,
        decisionToast(view, decision, result.value.work_order),
        Date.now(),
      ),
    );
    return true;
  };

  const undo = async () => {
    const u = undoing.take();
    if (!u || busy) return;
    setBusy(true);
    const result = await api.undo(u.id);
    setBusy(false);
    if (result.ok) {
      put(result.value.proposal);
      onCountsChanged?.();
    } else {
      const view =
        load.kind === "loaded"
          ? load.proposals.find((p) => p.id === u.id)
          : undefined;
      if (view) refused(view, result.error);
    }
  };

  const offlineLine = () =>
    copy.offline(
      siteClock(
        new Date(load.kind === "loaded" ? load.at : Date.now()).toISOString(),
        timeZone,
      ),
    );

  if (load.kind === "loading") return null;
  if (load.kind === "failed")
    return (
      <div className="ap-record">
        <LoadFailed
          title={copy.oneFailed}
          body={copy.oneFailedRecord(code)}
          offline={!online}
          onRetry={reload}
        />
      </div>
    );
  if (load.proposals.length === 0 && !undoing.undo) return null;
  const since = siteClock(new Date(load.at).toISOString(), timeZone);
  return (
    <div className="ap-record">
      {load.proposals.map((view) => (
        <ProposalBlock
          key={view.id}
          view={view}
          online={online}
          offlineSince={since}
          timeZone={timeZone}
          busy={busy}
          options={options}
          onConfirm={(pick) => decide(view, { kind: "confirm", pick })}
          onReject={(reason) => decide(view, { kind: "reject", reason })}
          onOpenSource={onOpenSource}
          canOpen={canOpen}
        />
      ))}
      {undoing.undo ? (
        <ProposalUndoToast
          text={undoing.undo.text}
          onUndo={() => void undo()}
          onHold={undoing.hold}
        />
      ) : null}
    </div>
  );
}
