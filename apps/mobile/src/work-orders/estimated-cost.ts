import { t } from "@hum/i18n/mobile";
import {
  type EstimatedCostSuggestion,
  estimatedCostText,
  hoursText,
  type LabourPlan,
  labourEstimate,
  validEstimatedCost,
} from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

export function typedEstimate(text: string): number | null | undefined {
  const typed = text.trim().replace(",", ".");
  if (!typed) return null;
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(typed)) return undefined;
  const amount = Number(typed);
  return validEstimatedCost(amount) ? amount : undefined;
}

export function suggestionLines(
  suggestion: EstimatedCostSuggestion,
  currency: string,
  order: LabourPlan,
) {
  const { amount, reserved_parts, unpriced_parts } = suggestion;
  const lines: string[] = [];
  if (!reserved_parts) lines.push(t("mobile.estimate.noParts"));
  if (amount !== null) {
    lines.push(
      t("mobile.estimate.parts", {
        amount: estimatedCostText(currency, amount),
      }),
    );
    const labour = labourEstimate(order);
    if (labour.kind !== "missing")
      lines.push(
        t("mobile.estimate.hours", {
          hours: hoursText(labour.hundredths / 100),
        }),
      );
  }
  if (unpriced_parts)
    lines.push(t("mobile.estimate.unpriced", { count: unpriced_parts }));
  return {
    lines,
    use: amount !== null && validEstimatedCost(amount) ? String(amount) : null,
  };
}

export function sameEstimateEditor(
  opened: { id: string; source: ReturnType<typeof estimateSource> },
  orderId: string,
  source: ReturnType<typeof estimateSource> | undefined,
) {
  return opened.id === orderId && opened.source === source;
}

export interface SavedSuggestion {
  value: EstimatedCostSuggestion;
  at: number;
  /** Hum couldn't be reached, so this is the last total it gave. */
  kept?: true;
}

// Keep Hum's own calculation for a loss of signal within this session and site.
export function estimateSource(
  server: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, () => true, options);
  const saved = new Map<string, SavedSuggestion>();
  return {
    siteId,
    read: (id: string) => saved.get(id) ?? null,
    async load(
      id: string,
      signal: AbortSignal,
    ): Promise<SavedSuggestion | null> {
      const answer = await call(
        `/api/work-orders/${encodeURIComponent(id)}/estimated-cost-suggestion`,
        { method: "GET", secret: true, token, signal },
        (body): EstimatedCostSuggestion | null => {
          if (
            !body ||
            typeof body !== "object" ||
            !("amount" in body) ||
            !(body.amount === null || typeof body.amount === "number") ||
            !("reserved_parts" in body) ||
            typeof body.reserved_parts !== "number" ||
            !("unpriced_parts" in body) ||
            typeof body.unpriced_parts !== "number"
          )
            return null;
          return {
            amount: body.amount,
            reserved_parts: body.reserved_parts,
            unpriced_parts: body.unpriced_parts,
          };
        },
      );
      if (signal.aborted) return null;
      if (answer.kind !== "ok" || !answer.value) {
        const last = saved.get(id);
        if (answer.kind === "unreachable")
          return last ? { ...last, kept: true } : null;
        saved.delete(id);
        return null;
      }
      const result = { value: answer.value, at: Date.now() };
      saved.set(id, result);
      return result;
    },
  };
}
