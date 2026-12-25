import {
  type PurchaseApprovalDraft,
  type PurchaseApprovalSettings,
  purchaseApprovalInput,
} from "@hum/session";

export type LimitKind = "request" | "order";
export const limitKinds = ["request", "order"] as const;

/** The amounts typed for a Manager that can't be sent as they are. */
export function wrongLimits(
  view: PurchaseApprovalSettings,
  draft: PurchaseApprovalDraft,
  id: string,
): LimitKind[] {
  const typed = draft.limits[id] ?? { request: "", order: "" };
  // One amount in both places: the pair is refused only when the amount is.
  const isAmount = (value: string) =>
    purchaseApprovalInput(
      { ...view, managers: view.managers.filter((m) => m.id === id) },
      {
        enabled: true,
        escalation: "",
        limits: { [id]: { request: value, order: value } },
      },
    ) !== null;
  if (!typed.request.trim() && !typed.order.trim()) return [];
  return limitKinds.filter(
    (kind) => !typed[kind].trim() || !isAmount(typed[kind]),
  );
}
