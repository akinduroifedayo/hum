import { formatMinor } from "./vendors.ts";

type Limits = { request: string; order: string };
type Manager = { id: string; name: string };

export type PurchaseApprovalSettingsInput = {
  currency: string;
  version: number;
  escalation_person_id: string | null;
  limits: Record<string, Limits> | null;
};
export type PurchaseApprovalSettings = PurchaseApprovalSettingsInput & {
  managers: Manager[];
};
export type PurchaseApprovalDraft = {
  enabled: boolean;
  escalation: string;
  limits: Record<string, Limits>;
};

export function purchaseApprovalSettingsPath(site: string) {
  return `/api/sites/${encodeURIComponent(site)}/purchase-approval-settings`;
}

const minor = /^(0|[1-9][0-9]{0,23})$/;

function approvalLimit(value: string): string | null {
  const match = /^(\d{1,22})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return String(
    BigInt(match[1] ?? "0") * 100n + BigInt((match[2] ?? "").padEnd(2, "0")),
  );
}

export function parsePurchaseApprovalSettings(
  value: unknown,
): PurchaseApprovalSettings {
  const row = value as Partial<PurchaseApprovalSettings> | null;
  if (
    typeof row?.currency !== "string" ||
    !/^[A-Z]{3}$/.test(row.currency) ||
    typeof row.version !== "number" ||
    !Number.isSafeInteger(row.version) ||
    row.version < 0 ||
    !(
      row.escalation_person_id === null ||
      typeof row.escalation_person_id === "string"
    ) ||
    !Array.isArray(row.managers) ||
    !row.managers.every(
      (person) =>
        typeof person?.id === "string" && typeof person.name === "string",
    ) ||
    !(
      row.limits === null ||
      (row.limits &&
        !Array.isArray(row.limits) &&
        typeof row.limits === "object" &&
        Object.values(row.limits).every(
          (limit) =>
            typeof limit?.request === "string" &&
            typeof limit.order === "string" &&
            minor.test(limit.request) &&
            minor.test(limit.order),
        ))
    )
  )
    throw new Error("invalid_purchase_approval_settings");
  return row as PurchaseApprovalSettings;
}

export function purchaseApprovalDraft(
  view: PurchaseApprovalSettings,
): PurchaseApprovalDraft {
  return {
    enabled: view.limits !== null,
    escalation: view.escalation_person_id ?? "",
    limits: Object.fromEntries(
      Object.entries(view.limits ?? {})
        .filter(([id]) => view.managers.some((manager) => manager.id === id))
        .map(([id, limit]) => [
          id,
          {
            request: formatMinor(BigInt(limit.request)),
            order: formatMinor(BigInt(limit.order)),
          },
        ]),
    ),
  };
}

export function purchaseApprovalInput(
  view: PurchaseApprovalSettings,
  draft: PurchaseApprovalDraft,
): PurchaseApprovalSettingsInput | null {
  if (
    draft.escalation &&
    !view.managers.some(({ id }) => id === draft.escalation)
  )
    return null;
  const limits: Record<string, Limits> = {};
  if (draft.enabled) {
    for (const { id } of view.managers) {
      const limit = draft.limits[id];
      if (!limit || (!limit.request.trim() && !limit.order.trim())) continue;
      const request = approvalLimit(limit.request);
      const order = approvalLimit(limit.order);
      if (request === null || order === null) return null;
      limits[id] = { request, order };
    }
  }
  return {
    currency: view.currency,
    version: view.version,
    escalation_person_id: draft.escalation || null,
    limits: draft.enabled ? limits : null,
  };
}
