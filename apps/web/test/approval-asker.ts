import type { ApprovalAsker } from "../src/work-orders/ApprovalAsk.tsx";

/** A site whose saves ask nobody, for a form drawn without its page. */
export const asksNobody: ApprovalAsker = {
  siteId: "s1",
  viewerId: "planner-a",
  readRules: async () => ({
    ok: true,
    value: { on: false, currency: "USD", rules: [] },
  }),
  assets: [],
  places: [],
};
