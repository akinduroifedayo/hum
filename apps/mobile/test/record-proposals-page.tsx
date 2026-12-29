import type { ProposalTarget } from "@hum/session";
import type { ComponentProps } from "react";
import type { PhoneProposals } from "../src/agent-proposals/phone.ts";
import {
  RecordProposals,
  useRecordProposals,
} from "../src/agent-proposals/WorkOrderProposals";

/** A record's page as its screens put it together: the shipped reads under the shipped blocks. */
export function RecordProposalsPage({
  target,
  id,
  version,
  covered = false,
  ...page
}: Omit<ComponentProps<typeof RecordProposals>, "state"> & {
  proposals: PhoneProposals;
  target: ProposalTarget;
  id: string;
  version: number;
  /** Another tab of the record shows in place of its blocks. */
  covered?: boolean;
}) {
  const state = useRecordProposals(page.proposals, target, id, version);
  return covered ? null : <RecordProposals {...page} state={state} />;
}
