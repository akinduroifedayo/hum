import { Badge } from "@/badge.tsx";
import { Icon } from "../shell/Icon.tsx";
import { weekCopy as words } from "../week-copy.ts";

/** The planner tile's Break-in line: icon and word in redline, no pill, no tint. */
export function BreakInMarker() {
  return (
    <span className="wk-tile-breakin">
      <Icon id="break-in" size={16} />
      <span className="wk-tile-breakin-text">{words.breakIn}</span>
    </span>
  );
}

/** The list pill, the same shape as `Needs review`. Never the dashed `Unplanned` chip. */
export function BreakInPill() {
  return (
    <Badge color="redline" icon="break-in" className="pill-start">
      {words.breakIn}
    </Badge>
  );
}

/** The Proposal marker on AI actions; they never take Marigold. */
export function ProposalMark() {
  return <span className="wk-proposal-mark">{words.proposal}</span>;
}
