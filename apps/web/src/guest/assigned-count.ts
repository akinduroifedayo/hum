import type { AssignedBinCount, WorkOrderDetail } from "@hum/session";

/** The guest's open count window. It outlives its count only to hear its own save. */
export interface CountWindow {
  key: number;
  count: AssignedBinCount;
  sending: boolean;
  /** When the guest sent it. */
  at: number;
  /** Hum's refusal of its save, while the window is out of sight. */
  refusal: string | null;
}

interface CountPage {
  access: "checking" | "open" | "failed";
  value: WorkOrderDetail | null;
  /** Parts Hum is being asked about again. */
  doubt: readonly string[];
  counting: CountWindow | null;
}

const settled = ({ access, doubt }: CountPage) =>
  access === "open" && !doubt.includes("assigned_bin_count");

/**
 * The count the guest can make now, if any. Its state says so, once access and
 * the count itself are settled. Its id only says which count it is: Hum keeps
 * the id when another tab records it.
 */
export function countToMake(page: CountPage): AssignedBinCount | null {
  const count = page.value?.assigned_bin_count;
  return settled(page) && count?.state === "ready" ? count : null;
}

/** Whether the open window is for that count: it shows, and may send. */
export function windowMayAct(page: CountPage): boolean {
  const count = countToMake(page);
  const open = page.counting?.count;
  return (
    count !== null && count.id === open?.id && count.bin_id === open.bin_id
  );
}

/** What is left of the open window on this page. */
export function windowLeft(page: CountPage): CountWindow | null {
  const { counting } = page;
  const count = countToMake(page);
  if (!counting || !settled(page)) return counting;
  if (count && windowMayAct(page)) {
    // Hum replays the stock moves since this version, or asks for a recount.
    // A newer one would claim a count of stock the guest never saw.
    const { balance_version } = counting.count;
    return { ...counting, count: { ...count, balance_version }, refusal: null };
  }
  return counting.sending ? counting : null;
}
