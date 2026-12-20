import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type CostReadoutModel,
  type CostScope,
  type CostState,
  correctionBody,
  costLines,
  costReadout,
  type OtherFix,
  parseAssetCostLinesPage,
  parseLabourLines,
  parseOtherCosts,
  parsePeriodCost,
  parseWorkOrderCost,
  scopeKey,
} from "./model.ts";
import { type RollupGroup, type RollupOrder, scopeTotals } from "./rollup.ts";

// Cost reads for one record, through the signed-in session's token. Nothing
// is stored: each answer becomes a state for exactly the scope it was asked
// for, and anything unexpected fails closed.

export type CostRefusal =
  | "signed_out"
  | "session_ended"
  | "not_found"
  | "role_refused"
  // A Supervisor's correction (rule 5): the server's own refusals.
  | "invalid"
  | "work_order_locked"
  | "other_cost_changed"
  | "other_cost_unchanged"
  | "other_cost_invalid"
  | "other_cost_category_invalid"
  | "other_cost_receipt_invalid";

const REFUSALS: readonly CostRefusal[] = [
  "signed_out",
  "session_ended",
  "not_found",
  "role_refused",
  "invalid",
  "work_order_locked",
  "other_cost_changed",
  "other_cost_unchanged",
  "other_cost_invalid",
  "other_cost_category_invalid",
  "other_cost_receipt_invalid",
];

const refusalOf = (body: unknown): CostRefusal | null => {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  return REFUSALS.find((r) => r === body.error) ?? null;
};

/** How a correction ended; a refusal keeps the draft for another go. */
export type CorrectionResult =
  | { kind: "saved" }
  | { kind: "offline" }
  | { kind: "refused"; problem: CostRefusal };

function failure<T>(
  key: string,
  answer: Answer<T | null, CostRefusal>,
): Extract<CostState, { status: "failed" }> | null {
  if (answer.kind === "unreachable")
    return { status: "failed", key, problem: "offline" };
  if (answer.kind === "refused")
    return { status: "failed", key, problem: "denied" };
  return answer.value === null
    ? { status: "failed", key, problem: "invalid" }
    : null;
}

export function costApi(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, refusalOf, options);
  const get = <T>(path: string, parse: (body: unknown) => T | null) =>
    call(path, { method: "GET", secret: true, token }, parse);

  return {
    async read(scope: CostScope): Promise<CostState> {
      const key = scopeKey(scope);
      const id = encodeURIComponent(scope.id);
      if (scope.record === "asset") {
        const query = `from=${scope.from}&to=${scope.to}`;
        const cost = await get(
          `/api/assets/${id}/cost?${query}`,
          parsePeriodCost,
        );
        const failed = failure(key, cost);
        if (failed || cost.kind !== "ok" || !cost.value)
          return failed ?? { status: "failed", key, problem: "invalid" };
        return {
          status: "ready",
          key,
          readout: costReadout(cost.value),
          lines: null,
        };
      }
      // Two labour sources: either one hiding money hides it (rule 7).
      const [cost, labour, other] = await Promise.all([
        get(`/api/work-orders/${id}/cost`, parseWorkOrderCost),
        get(`/api/work-orders/${id}/labour`, parseLabourLines),
        get(`/api/work-orders/${id}/other-costs`, parseOtherCosts),
      ]);
      const failed =
        failure(key, cost) ?? failure(key, labour) ?? failure(key, other);
      if (
        failed ||
        cost.kind !== "ok" ||
        !cost.value ||
        labour.kind !== "ok" ||
        !labour.value ||
        other.kind !== "ok" ||
        !other.value
      )
        return failed ?? { status: "failed", key, problem: "invalid" };
      const readout = costReadout(cost.value, !labour.value.excludes_labour);
      return {
        status: "ready",
        key,
        readout,
        lines: costLines({
          labour: labour.value.lines,
          other: other.value.lines,
          purchases: cost.value.purchase_lines,
          stockParts: cost.value.part_lines,
          labourAllowed: !readout.excludes_labour,
        }),
        correct: other.value.correct,
      };
    },

    /**
     * The asset roll-up (rule 6): the period readout and the server-grouped
     * ledger (including work orders, checkpoint parts, and direct/re-charged
     * stock parts), drained across pages so filters and totals match the
     * server. Any failed read fails the whole view, so no partial money shows.
     */
    async readRollup(
      scope: Extract<CostScope, { record: "asset" }>,
      key: string,
    ): Promise<RollupState> {
      const id = encodeURIComponent(scope.id);
      const query = `from=${scope.from}&to=${scope.to}`;
      const [cost, first] = await Promise.all([
        get(`/api/assets/${id}/cost?${query}`, parsePeriodCost),
        get(`/api/assets/${id}/cost/lines?${query}`, parseAssetCostLinesPage),
      ]);
      const failed = failure(key, cost) ?? failure(key, first);
      if (
        failed ||
        cost.kind !== "ok" ||
        !cost.value ||
        first.kind !== "ok" ||
        !first.value
      )
        return failed ?? { status: "failed", key, problem: "invalid" };
      const period = cost.value;
      const groups: RollupGroup[] = [...first.value.groups];
      let cursor = first.value.next_cursor;
      while (cursor !== null) {
        const next = await get(
          `/api/assets/${id}/cost/lines?${query}&cursor=${encodeURIComponent(cursor)}`,
          parseAssetCostLinesPage,
        );
        const bad = failure(key, next);
        if (bad || next.kind !== "ok" || !next.value)
          return bad ?? { status: "failed", key, problem: "invalid" };
        groups.push(...next.value.groups);
        cursor = next.value.next_cursor;
      }
      // Rule 7: never show labour groups or labour-bearing scope totals when
      // the period readout excludes labour (even if the two reads raced across
      // a site labour-visibility change).
      const visibleGroups = period.excludes_labour
        ? groups.filter((g) => g.kind !== "labour")
        : groups;
      const scopes = period.excludes_labour
        ? (() => {
            const ids = first.value.scopes.map((s) => s.asset_id);
            const computed = scopeTotals(visibleGroups, ids);
            return ids.map((asset_id) => ({
              asset_id,
              total: computed.get(asset_id) ?? "0.00",
            }));
          })()
        : first.value.scopes;
      return {
        status: "ready",
        key,
        readout: costReadout(period),
        direct: period.direct,
        orders: [],
        groups: visibleGroups,
        scopes,
      };
    },

    /**
     * Online only, never queued: the server re-checks role, order status and
     * that `fix.costId` is still the line's newest row. The answer is only
     * read for success; the ledger is re-read after, so no money comes back
     * through this path (rule 7).
     */
    async correctOther(
      fix: OtherFix,
      draft: Parameters<typeof correctionBody>[1],
    ): Promise<CorrectionResult> {
      const answer = await call(
        `/api/other-costs/${encodeURIComponent(fix.id)}/correct`,
        {
          method: "POST",
          secret: true,
          token,
          body: correctionBody(fix, draft),
        },
        () => true,
      );
      if (answer.kind === "unreachable") return { kind: "offline" };
      if (answer.kind === "refused")
        return { kind: "refused", problem: answer.error };
      return { kind: "saved" };
    },
  };
}

export type CostApi = ReturnType<typeof costApi>;

/** An asset's roll-up as read: the period readout and its orders' lines. */
export type RollupState =
  | { status: "loading"; key: string }
  | {
      status: "ready";
      key: string;
      readout: CostReadoutModel;
      /** `direct` from the period read: charged to the asset, not a WO. */
      direct: { amount: string; lines: number };
      orders: RollupOrder[];
      /** Server-grouped ledger when read from `/api/assets/:id/cost/lines`. */
      groups?: RollupGroup[];
      scopes?: readonly { asset_id: string; total: string }[];
    }
  | Extract<CostState, { status: "failed" }>;
