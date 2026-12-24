import { iconSize } from "@hum/tokens";
import { Badge } from "@/badge.tsx";
import { Icon } from "../shell/Icon.tsx";
import { weekCopy as words } from "../week-copy.ts";

/** The week's Break-in mark on a block or tile: icon and word in redline, no pill, no tint. */
export function BreakInMarker() {
  return (
    <span className="wk-tile-breakin">
      <Icon id="break-in" size={iconSize.compact} />
      <span>{words.breakIn}</span>
    </span>
  );
}

/** Break-in in a list: its icon and word in quiet text, as in *Registers and lists*. */
export function BreakInPill() {
  return (
    <Badge icon="break-in" className="pill-start">
      {words.breakIn}
    </Badge>
  );
}

/** The Proposal marker on AI actions; they never take Marigold. */
export function ProposalMark() {
  return <span className="wk-proposal-mark">{words.proposal}</span>;
}
