import { useEffect, useId, useMemo, useState } from "react";
import {
  type CostApi,
  loadWorkOrderCost,
  type WorkOrderCostView,
} from "../cost-api.ts";
import { costCopy as words } from "../cost-copy.ts";
import {
  activeKind,
  type CostKindId,
  costReadout,
  heldRefreshKey,
  ledgerLines,
  ledgerView,
  toggledKind,
} from "../cost-model.ts";
import { CostLedger } from "./CostLedger.tsx";
import { CostReadout } from "./CostReadout.tsx";

/**
 * A work order's Cost section (#416): readout and ledger, read-only. Labour
 * money shows only where the server sends it (rule 7). A new `refreshKey`
 * (the work order or its time changed) reads again; null waits for the
 * detail, and the same key again reads nothing.
 */
export function CostSection({
  api,
  workOrderId,
  timeZone,
  refreshKey,
}: {
  api: CostApi;
  workOrderId: string;
  timeZone: string;
  refreshKey: string | null;
}) {
  const headingId = useId();
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "loaded"; view: WorkOrderCostView }
    | { kind: "failed" }
  >({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [selected, setSelected] = useState<CostKindId | null>(null);
  const [key, setKey] = useState(refreshKey);
  const nextKey = heldRefreshKey(key, refreshKey);
  if (nextKey !== key) setKey(nextKey);
  useEffect(() => {
    void tries;
    if (key === null) return;
    let live = true;
    void loadWorkOrderCost(api, workOrderId).then((result) => {
      if (live)
        setState(
          result.ok
            ? { kind: "loaded", view: result.value }
            : { kind: "failed" },
        );
    });
    return () => {
      live = false;
    };
  }, [api, workOrderId, key, tries]);

  const view = state.kind === "loaded" ? state.view : null;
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

  return (
    <section
      className="cost-section"
      aria-labelledby={headingId}
      aria-busy={state.kind === "loading"}
    >
      <h2 id={headingId} className="hum-type-title-section">
        {words.title}
      </h2>
      {state.kind === "failed" ? (
        <div className="cost-failed" role="alert">
          <p>{words.loadFailed}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => {
              setState({ kind: "loading" });
              setTries((n) => n + 1);
            }}
          >
            {words.tryAgain}
          </button>
        </div>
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
          />
          <CostLedger view={ledger} onClearFilter={() => setSelected(null)} />
        </>
      )}
    </section>
  );
}
