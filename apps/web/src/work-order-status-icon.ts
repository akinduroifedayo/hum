import { workOrderStatusIcon as sharedIcon } from "@hum/tokens";

/** Phones still read the shared map, which keeps the old icon until #1514. */
export const workOrderStatusIcon = {
  ...sharedIcon,
  approved: "status-to-plan",
} as const;
