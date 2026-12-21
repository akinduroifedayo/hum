import {
  type AssetRollupSnapshot,
  type CostFailure,
  type CostTransport,
  createCostClient,
  type OtherCostRefusal,
  projectCostReadout,
  projectWorkOrderCost,
} from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type CostProblem,
  type CostReadoutModel,
  type CostScope,
  type CostState,
  correctionBody,
  costLine,
  type OtherFix,
  otherCorrection,
  readoutModel,
  scopeKey,
  type WorkOrderCostScope,
} from "./model.ts";

// Cost reads for one record, through the signed-in session's token and
// `@hum/session`'s cost client. Nothing is stored: each answer becomes a
// state for exactly the scope it was asked for, and anything unexpected
// fails closed.

export type CostRefusal = OtherCostRefusal;

/** How a correction ended; a refusal keeps the draft for another go. */
export type CorrectionResult =
  | { kind: "saved" }
  | { kind: "offline" }
  | { kind: "refused"; problem: CostRefusal };

/**
 * Hum's answers as the cost client reads them. The phone's caller hands
 * over a refusal's body but not its status; a server failure is unreachable.
 */
export function costTransport(
  server: string,
  token: string,
  options: ApiOptions = {},
): CostTransport {
  const call = apiCaller(server, (body) => ({ body }), options);
  return {
    async request({ method, path, body, signal }) {
      const answer = await call(
        path,
        {
          method,
          secret: true,
          token,
          ...(body === undefined ? {} : { body }),
          ...(signal ? { signal } : {}),
        },
        (value) => value,
      );
      if (answer.kind === "ok") return { kind: "ok", body: answer.value };
      if (answer.kind === "refused")
        return { kind: "refused", body: answer.error.body };
      return { kind: "unreachable" };
    },
  };
}

/** A read's failure as the phone says it. */
export function costProblem(failure: CostFailure<string>): CostProblem {
  return failure.error === "no_connection"
    ? "offline"
    : failure.error === "server_error"
      ? "invalid"
      : "denied";
}

export function costApi(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const client = createCostClient(costTransport(server, token, options));

  return {
    async read(scope: WorkOrderCostScope): Promise<CostState> {
      const key = scopeKey(scope);
      const read = await client.loadWorkOrder(scope.id);
      if (!read.ok)
        return { status: "failed", key, problem: costProblem(read.error) };
      // Either the cost or the labour read hiding money hides it (rule 7).
      // The screen groups the lines by site day itself.
      const view = projectWorkOrderCost(read.value, { kind: null }, "UTC");
      return {
        status: "ready",
        key,
        readout: readoutModel(view.readout),
        lines: view.ledger.map(costLine),
        correct: otherCorrection(read.value.other),
      };
    },

    /**
     * The asset roll-up (rule 6): the period readout and every page of the
     * server-grouped ledger, so filters and totals match the server. Any
     * failed read fails the whole view, so no partial money shows.
     */
    async readRollup(
      scope: Extract<CostScope, { record: "asset" }>,
      key: string,
    ): Promise<RollupState> {
      const read = await client.loadAssetRollup(
        scope.id,
        { from: scope.from, to: scope.to },
        { drain: true },
      );
      if (!read.ok)
        return { status: "failed", key, problem: costProblem(read.error) };
      return {
        status: "ready",
        key,
        readout: readoutModel(projectCostReadout(read.value.cost)),
        direct: read.value.cost.direct,
        snap: read.value,
      };
    },

    /**
     * Online only, never queued: the server re-checks role, order status and
     * that `fix.costId` is still the line's newest row. Only success is
     * read: the ledger is re-read after.
     */
    async correctOther(
      fix: OtherFix,
      draft: Parameters<typeof correctionBody>[1],
    ): Promise<CorrectionResult> {
      const answer = await client.correctOtherCost(
        fix.id,
        correctionBody(fix, draft),
      );
      if (answer.ok) return { kind: "saved" };
      const { error } = answer.error;
      return error === "no_connection" || error === "server_error"
        ? { kind: "offline" }
        : { kind: "refused", problem: error };
    },
  };
}

export type CostApi = ReturnType<typeof costApi>;

/** An asset's roll-up as read: the period readout and every ledger group. */
export type RollupState =
  | { status: "loading"; key: string }
  | {
      status: "ready";
      key: string;
      readout: CostReadoutModel;
      /** `direct` from the period read: charged to the asset, not a WO. */
      direct: { amount: string; lines: number };
      /** Filtered, paged and redacted through `rollupView`. */
      snap: AssetRollupSnapshot;
    }
  | Extract<CostState, { status: "failed" }>;
