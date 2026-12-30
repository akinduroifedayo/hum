import type { ProposalTarget } from "@hum/session";
import type { ComponentProps, RefObject } from "react";
import { type HostInstance, View } from "react-native";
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
  content,
  covered = false,
  ...page
}: Omit<ComponentProps<typeof RecordProposals>, "state"> & {
  proposals: PhoneProposals;
  target: ProposalTarget;
  id: string;
  version: number;
  /** Scroll content with room for the sections above and below the proposals. */
  content?: RefObject<HostInstance | null>;
  /** Another tab of the record shows in place of its blocks. */
  covered?: boolean;
}) {
  const state = useRecordProposals(page.proposals, target, id, version);
  const cards = covered ? null : <RecordProposals {...page} state={state} />;
  return content ? (
    <View ref={content} style={{ paddingTop: 500, paddingBottom: 900 }}>
      {cards}
    </View>
  ) : (
    cards
  );
}
