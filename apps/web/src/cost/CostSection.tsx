import { type CostKindId, isLiveMedia, type Media } from "@hum/session";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import {
  type CostApi,
  loadWorkOrderCost,
  type OtherCostOperation,
  type WorkOrderCostView,
} from "../cost-api.ts";
import { costCopy as words } from "../cost-copy.ts";
import {
  activeKind,
  costReadout,
  costWaitsOnDetail,
  heldRefreshKey,
  ledgerLines,
  ledgerView,
  toggledKind,
} from "../cost-model.ts";
import type { GuestsApi } from "../guest-api.ts";
import { SectionLoadFailed } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import { CostLedger } from "./CostLedger.tsx";
import { CostReadout } from "./CostReadout.tsx";
import { OtherCostDialog } from "./OtherCostDialog.tsx";

/**
 * A Cost section's parts, sharing one state, for a page that places the
 * strip apart from the ledger (#819). `strip` is the failed plate when cost
 * didn't load; `ledger` is then null.
 */
export interface CostParts {
  heading: ReactNode;
  strip: ReactNode;
  ledger: ReactNode;
  headingId: string;
  busy: boolean;
}

/** The parts in today's order, in one section. */
export function CostStack({
  parts,
  className = "cost-section",
}: {
  parts: CostParts;
  className?: string;
}) {
  return (
    <section
      className={className}
      aria-labelledby={parts.headingId}
      aria-busy={parts.busy}
    >
      {parts.heading}
      {parts.strip}
      {parts.ledger}
    </section>
  );
}

export function CostStrip({
  parts,
  className,
}: {
  parts: CostParts;
  className: string;
}) {
  return (
    <section
      className={className}
      aria-labelledby={parts.headingId}
      aria-busy={parts.busy}
    >
      {parts.heading}
      {parts.strip}
    </section>
  );
}

/**
 * A work order's Cost section (#416): readout, ledger and other cost entry. Labour
 * money shows only where the server sends it (rule 7). A new `refreshKey`
 * (the work order or its time changed) reads again; null waits for the
 * detail, and the same key again reads nothing. `children` places the parts;
 * without it they stack as `CostStack`.
 */
export function CostSection({
  api,
  workOrderId,
  timeZone,
  refreshKey,
  locked,
  online,
  media,
  uploadReceipt,
  onReceiptSaved,
  detailFailed,
  stripMax,
  children = (parts) => <CostStack parts={parts} />,
}: {
  api: CostApi;
  workOrderId: string;
  timeZone: string;
  refreshKey: string | null;
  locked: boolean;
  online: boolean;
  media: readonly Media[];
  uploadReceipt:
    | ((
        photo: Parameters<GuestsApi["addPhoto"]>[2],
      ) => ReturnType<GuestsApi["addPhoto"]>)
    | undefined;
  onReceiptSaved: () => void;
  /** The work order's own read failed, so no refresh key comes until it is
   * read again. `attempt` is that failure (a new object each time); `retry`
   * reads the detail. */
  detailFailed: { attempt: object; retry: () => void } | null;
  /** The record page's cap on strip columns (`recordLayoutOf`). */
  stripMax?: 4 | 2;
  children?: (parts: CostParts) => ReactNode;
}) {
  const headingId = useId();
  const [state, setState] = useState<
    | { kind: "loading" }
    | {
        kind: "loaded";
        view: WorkOrderCostView;
        key: string;
        tryNumber: number;
      }
    | { kind: "failed"; previous: WorkOrderCostView | null }
  >({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [operation, setOperation] = useState<OtherCostOperation | null>(null);
  const refresh = () => setTries((n) => n + 1);
  const [selected, setSelected] = useState<CostKindId | null>(null);
  const [asked, setAsked] = useState<object | null>(null);
  const [key, setKey] = useState(refreshKey);
  const nextKey = heldRefreshKey(key, refreshKey);
  if (nextKey !== key) setKey(nextKey);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    void loadWorkOrderCost(api, workOrderId).then((result) => {
      if (live)
        setState((last) =>
          result.ok
            ? { kind: "loaded", view: result.value, key, tryNumber: tries }
            : {
                kind: "failed",
                previous:
                  last.kind === "loaded"
                    ? last.view
                    : last.kind === "failed"
                      ? last.previous
                      : null,
              },
        );
    });
    return () => {
      live = false;
    };
  }, [api, workOrderId, key, tries]);

  // No cost comes while the connection is down or the work order's own read
  // has failed and Cost hasn't asked for it again. Fail to the note, which
  // reads again on reconnect or Try again, not skeleton bars that never
  // fill (#767).
  const detailStuck = !costWaitsOnDetail({
    key,
    attempt: detailFailed?.attempt ?? null,
    online,
    asked,
  });
  if (state.kind === "loading" && (!online || detailStuck))
    setState({ kind: "failed", previous: null });
  const view = state.kind === "loaded" ? state.view : null;
  const other = (state.kind === "failed" ? state.previous : view)?.other;
  const fresh =
    state.kind === "loaded" &&
    state.key === nextKey &&
    state.tryNumber === tries;
  const mayAdd = !locked && fresh && other?.may.add === true;
  const mayCorrect = !locked && fresh && other?.may.correct === true;
  const otherById = useMemo(
    () => new Map(other?.lines.map((line) => [line.id, line])),
    [other],
  );
  const receiptIds = useMemo(
    () =>
      new Set(
        media
          .filter(
            (item) =>
              item.kind === "photo" &&
              item.verified_at !== null &&
              isLiveMedia(item),
          )
          .map((item) => item.id),
      ),
    [media],
  );
  const readout = useMemo(() => view && costReadout(view.cost), [view]);
  const lines = useMemo(
    () =>
      view &&
      readout &&
      ledgerLines({
        // Either read leaving labour out keeps every labour line hidden.
        labour: readout.excludesLabour ? null : view.labour,
        other: view.other.lines,
      }),
    [view, readout],
  );
  const kind = readout ? activeKind(selected, readout) : null;
  const ledger = useMemo(
    () => lines && ledgerView(lines, kind, timeZone),
    [lines, kind, timeZone],
  );

  const parts: CostParts = {
    headingId,
    busy: state.kind === "loading",
    heading: (
      <h2 id={headingId} className="hum-type-title-section">
        {words.title}
      </h2>
    ),
    strip:
      state.kind === "failed" ? (
        <SectionLoadFailed
          title={words.loadFailedTitle}
          body={statesCopy.serverBody}
          offlineBody={words.loadOfflineBody}
          offline={!online}
          onRetry={() => {
            if (key === null && detailFailed) {
              setAsked(detailFailed.attempt);
              detailFailed.retry();
            } else refresh();
            setState({ kind: "loading" });
          }}
        />
      ) : (
        <>
          {state.kind === "loading" ? (
            <p className="sr-only" role="status">
              {words.loading}
            </p>
          ) : null}
          <CostReadout
            readout={readout}
            selected={kind}
            onSelect={(next) => setSelected(toggledKind(kind, next))}
            max={stripMax}
          />
        </>
      ),
    ledger:
      state.kind === "failed" ? null : (
        <div className="cost-ledger-part">
          <CostLedger
            view={ledger}
            otherById={otherById}
            receiptIds={receiptIds}
            timeZone={timeZone}
            onAdd={
              mayAdd
                ? () => setOperation({ kind: "add", id: crypto.randomUUID() })
                : undefined
            }
            onCorrect={
              mayCorrect
                ? (line) => setOperation({ kind: "correct", line })
                : undefined
            }
            onClearFilter={() => setSelected(null)}
          />
        </div>
      ),
  };

  return (
    <>
      {children(parts)}
      {operation ? (
        <OtherCostDialog
          operation={operation}
          api={api}
          workOrderId={workOrderId}
          currency={other?.currency ?? ""}
          categories={other?.categories ?? []}
          online={online}
          refreshFailed={state.kind === "failed"}
          refreshing={!fresh && state.kind !== "failed" && !locked}
          allowed={
            operation.kind === "add"
              ? mayAdd
              : mayCorrect &&
                otherById.get(operation.line.id)?.cost_id ===
                  operation.line.cost_id
          }
          receiptIds={receiptIds}
          uploadReceipt={uploadReceipt}
          onRefresh={refresh}
          onClose={() => setOperation(null)}
          onSaved={(uploaded) => {
            setOperation(null);
            refresh();
            if (uploaded) onReceiptSaved();
          }}
        />
      ) : null}
    </>
  );
}
