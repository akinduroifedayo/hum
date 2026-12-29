import {
  type AgentProposalSource,
  type AgentProposalView,
  type ProposalTarget,
  rejectNeedsNewLook,
  siteClock,
  type WorkOrder,
  type WorkOrdersView,
} from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AgentProposalsApi,
  ProposalFailure,
} from "../agent-proposals-api.ts";
import { proposalsCopy as copy } from "../agent-proposals-copy.ts";
import {
  barredView,
  confirmBody,
  decisionToast,
  lateLine,
  madeRecord,
  makesRecord,
  type ProposalAct,
  type ProposalPick,
  refusalOf,
  staleCommentDecision,
  startUndo,
  undoLine,
  withDecided,
} from "../agent-proposals-model.ts";
import { writeSignal } from "../api-call.ts";
import { LoadFailed } from "../shell/States.tsx";
import type { NotifyStaleProposal, ToastAction } from "../shell/Toast.tsx";
import { type DecideAnswer, ProposalBlock } from "./ProposalBlock.tsx";
import { UndoToast } from "./UndoToast.tsx";
import { useProposalUndo } from "./useProposalUndo.ts";

const POLL_MS = 15_000;

type Load =
  | { kind: "loading" }
  | { kind: "loaded"; proposals: AgentProposalView[]; at: number }
  | { kind: "failed" };

/**
 * The waiting proposals on one work order, asset, location or request
 * (DESIGN.md #554, *On the record*; #575): one block each, oldest first,
 * under the header and status block, for everyone who reads the record.
 * Read again every 15 seconds while shown.
 */
export function RecordProposals({
  api,
  target,
  recordId,
  record,
  code,
  timeZone,
  online,
  options,
  orders,
  notify,
  notifyStale = () => (_saved, text) => {
    if (text) notify(text);
  },
  onChanged,
  onCountsChanged,
  onOpenSource,
  onOpenRecord,
  canOpen,
}: {
  api: AgentProposalsApi;
  target: ProposalTarget;
  recordId: string;
  /** The record as the page shows it: a new one reads the proposals again. */
  record: unknown;
  code: string;
  timeZone: string;
  online: boolean;
  options: WorkOrdersView | null;
  /** The site's work orders, when the page has them: a merge target's priority. */
  orders?: readonly Pick<WorkOrder, "id" | "priority">[] | undefined;
  notifyStale?: NotifyStaleProposal | undefined;
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  /** The record's fields moved: read it again. */
  onChanged: () => void;
  /** A decision or an Undo moved the waiting counts. */
  onCountsChanged?: (() => void) | undefined;
  onOpenSource: (source: AgentProposalSource) => void;
  /** A triage approve's work order, from its toast. */
  onOpenRecord?: (target: ProposalTarget, id: string) => void;
  canOpen?: (source: AgentProposalSource) => boolean;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  /** Why a proposal's last decision wasn't saved. */
  const [unsaved, setUnsaved] = useState<{ id: string; text: string } | null>(
    null,
  );
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const countsChanged = useRef(onCountsChanged);
  countsChanged.current = onCountsChanged;
  const shown = useRef<AgentProposalView[]>([]);
  shown.current = load.kind === "loaded" ? load.proposals : [];
  const asked = useRef(0);
  /** False once the page is gone: a late answer then speaks from a toast. */
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const reload = useCallback(() => {
    const ask = ++asked.current;
    void api.onRecord(target, recordId).then((result) => {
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
  }, [api, target, recordId]);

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
    notify,
    onClosed: () => {
      reload();
      changed.current();
    },
    onFinished: (saved) => {
      writeSignal.announce();
      if (saved) return;
      reload();
      onCountsChanged?.();
    },
  });

  const put = (view: AgentProposalView, expected?: AgentProposalView) =>
    setLoad((was) =>
      was.kind === "loaded"
        ? {
            ...was,
            proposals: was.proposals.map((p) =>
              p.id === view.id && (!expected || p === expected) ? view : p,
            ),
          }
        : was,
    );

  const drop = (id: string) =>
    setLoad((was) =>
      was.kind === "loaded"
        ? { ...was, proposals: was.proposals.filter((p) => p.id !== id) }
        : was,
    );

  const refused = (
    view: AgentProposalView,
    failure: ProposalFailure,
    act: ProposalAct,
    say: (text: string) => void = notify,
  ) => {
    const refusal = refusalOf(failure, act);
    if (refusal.kind === "replace") {
      put(refusal.view);
      if (refusal.toast) notify(refusal.toast);
    } else if (refusal.kind === "decided")
      put(withDecided(view, refusal.state, refusal.decided, refusal.closed_as));
    else if (refusal.kind === "toast") say(refusal.text);
    else if (refusal.kind === "barred") {
      put(barredView(view));
      notify(refusal.text);
    } else if (refusal.kind === "gone") {
      drop(view.id);
      notify(refusal.text);
    } else if (refusal.toast) notify(refusal.toast);
    reload();
    changed.current();
    onCountsChanged?.();
  };

  const decide = async (
    view: AgentProposalView,
    decision:
      | { kind: "confirm"; pick: ProposalPick }
      | { kind: "reject"; reason: string; seen: number | undefined },
  ): Promise<DecideAnswer> => {
    if (busy || !online) return "unsaved";
    setBusy(true);
    setUnsaved(null);
    const say = (text: string) => setUnsaved({ id: view.id, text });
    const finish = notifyStale(view.id);
    const result =
      decision.kind === "confirm"
        ? await api.confirm(view.id, confirmBody(view, decision.pick))
        : await api.reject(view.id, decision.reason, decision.seen);
    setBusy(false);
    if (!result.ok) {
      const stale = staleCommentDecision(view, result.error, decision.kind);
      const visible =
        here.current && shown.current.some((p) => p.id === view.id);
      const warning = stale ? lateLine(view, result.error) : undefined;
      finish(false, visible ? undefined : warning);
      if (stale) {
        if (visible && warning) setUnsaved({ id: view.id, text: warning });
        if (here.current) {
          put(stale, view);
          reload();
          changed.current();
          onCountsChanged?.();
        }
      } else if (!here.current) {
        notify(lateLine(view, result.error));
        onCountsChanged?.();
      } else if (result.error.error === "no_connection") say(offlineLine());
      else refused(view, result.error, decision.kind, say);
      return decision.kind === "reject" &&
        rejectNeedsNewLook(result.error, decision.seen)
        ? "look"
        : "unsaved";
    }
    put(result.value.proposal);
    onCountsChanged?.();
    finish(true);
    const made = madeRecord(result.value);
    const text = decisionToast(view, decision, made ?? undefined);
    if (decision.kind === "confirm" && makesRecord(view) && made) {
      notify(
        text,
        true,
        onOpenRecord
          ? {
              label: copy.openCode(made.code),
              run: () => onOpenRecord(made.target, made.id),
            }
          : undefined,
      );
      changed.current();
    } else if (here.current) undoing.start(startUndo(view, text, Date.now()));
    else notify(text, true);
    return "done";
  };

  const undo = async () => {
    const u = undoing.take();
    if (!u || busy) return;
    setBusy(true);
    const finish = notifyStale(u.id);
    const result = await api.undo(u.id);
    finish(result.ok);
    setBusy(false);
    if (result.ok) {
      put(result.value.proposal);
      onCountsChanged?.();
    } else {
      notify(undoLine(u.view, result.error));
      reload();
      changed.current();
      onCountsChanged?.();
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
          problem={unsaved?.id === view.id ? unsaved.text : null}
          options={options}
          orders={orders}
          onConfirm={async (pick) =>
            (await decide(view, { kind: "confirm", pick })) === "done"
          }
          onReject={(reason, seen) =>
            decide(view, { kind: "reject", reason, seen })
          }
          onOpenSource={onOpenSource}
          canOpen={canOpen}
        />
      ))}
      {undoing.undo ? (
        <UndoToast
          text={undoing.undo.text}
          onUndo={() => void undo()}
          onHold={undoing.hold}
        />
      ) : null}
    </div>
  );
}
