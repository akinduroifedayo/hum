import type { Pool } from "pg";
import { rolesAt } from "./access.ts";
import type { PurchasingPolicy } from "./purchasing.ts";

interface SiteRules {
  primary: string;
  escalation?: string;
  // No limits unless the site Admin configures them. Unlisted Managers
  // cannot approve a spend while limits are active.
  limits?: ReadonlyMap<string, { request: bigint; order: bigint }>;
}

/** In-memory configuration for isolated fixtures only. No public settings route. */
export function purchasingFixture() {
  const sites = new Map<string, SiteRules>();
  async function configure(
    db: Pool,
    actor: string,
    site: string,
    rules: SiteRules,
  ) {
    if (!(await rolesAt(db, actor, site)).site.includes("Admin")) return false;
    for (const manager of new Set([
      rules.primary,
      ...(rules.escalation ? [rules.escalation] : []),
      ...(rules.limits?.keys() ?? []),
    ])) {
      if (!(await rolesAt(db, manager, site)).site.includes("Manager"))
        return false;
    }
    const limits =
      rules.limits &&
      new Map(
        Array.from(rules.limits, ([id, value]) => [id, { ...value }] as const),
      );
    if (
      limits &&
      [...limits.values()].some(
        ({ request, order }) => request < 0n || order < 0n,
      )
    )
      return false;
    sites.set(site, { ...rules, limits });
    return true;
  }

  const policy: PurchasingPolicy = {
    authorize({ personId, siteId, held }, action) {
      const rules = sites.get(siteId);
      if (!rules) return null;
      const buyer = held.site.includes("Storekeeper");
      const manager = held.site.includes("Manager");
      if (action === "read") return buyer || manager ? {} : null;
      if (action !== "decide_request" && action !== "decide_order")
        return buyer ? {} : null;
      if (!manager) return null;
      const limit = rules.limits?.get(personId);
      if (rules.limits && !limit) return null;
      return limit
        ? {
            ceilingMinor:
              action === "decide_request" ? limit.request : limit.order,
          }
        : {};
    },
    limitsEnabled: (site) => sites.get(site)?.limits !== undefined,
    requestApprover: (site) => sites.get(site)?.primary ?? null,
    escalationApprover: (site) => sites.get(site)?.escalation ?? null,
  };
  return { configure, policy };
}
