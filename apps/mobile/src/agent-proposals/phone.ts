import type { AgentProposalsApi } from "./api.ts";
import type { CreatedRecord, EditLists, QueueTarget } from "./model.ts";
import type { AgentProposals } from "./useAgentProposals.ts";

/** What the work order page and the Inbox need from SignedIn to show and decide proposals. */
export interface PhoneProposals {
  api: AgentProposalsApi;
  online: boolean;
  /** When this phone last heard from Hum, for the offline sentence. */
  offlineSince: number | null;
  decided: (id: string, until: number) => void;
  undone: (id: string) => void;
  /** After a decision Hum recorded: sync, so the record shows it. */
  sync: () => void;
}

export interface PreviewToast {
  text: string;
  ms?: number;
  action?: { label: string; onPress: () => void };
}

/** The Inbox tab's `Agent proposals` list and create preview. */
export interface InboxProposals {
  queue: AgentProposals;
  phone: PhoneProposals;
  lists: EditLists;
  /** The shell's toast: the list and preview sit in the Inbox tab, under no sheet. */
  toast: (toast: PreviewToast | null) => void;
  onOpen: (target: QueueTarget) => void;
  onOpenWorkOrder: (workOrder: { id: string; code: string }) => void;
  /** A confirmed asset or location create's record (#575). */
  onOpenRecord: (record: Required<CreatedRecord>) => void;
  /** A confirmed request, for a person whose Inbox holds requests to triage. */
  onOpenRequest?: ((request: CreatedRecord) => void) | undefined;
}

const ITEM = "agent-proposal:";

/** A create preview's place in the Inbox's detail slot. */
export const proposalItemId = (proposalId: string): string =>
  `${ITEM}${proposalId}`;

export const proposalOfItem = (itemId: string | null): string | null =>
  itemId?.startsWith(ITEM) ? itemId.slice(ITEM.length) : null;
