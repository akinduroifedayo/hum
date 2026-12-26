import type { AgentKind } from "@hum/session";
import { Badge } from "@/badge.tsx";
import { agentsCopy } from "../agents-copy.ts";

/** What an outside program is (#1462): `Agent` or `Integration`, in one badge style. */
export function ProgramBadge({ kind }: { kind: AgentKind | undefined }) {
  return (
    <Badge variant="agent">
      {kind === "integration" ? agentsCopy.integrationBadge : agentsCopy.badge}
    </Badge>
  );
}

/** The badge, then the name: how a program is named where there is room for both. */
export function ProgramName({ kind, name }: { kind: AgentKind; name: string }) {
  return (
    <span className="program-name">
      <ProgramBadge kind={kind} /> <span>{name}</span>
    </span>
  );
}
