import type { WorkOrderAgentField, WorkOrderGrantField } from "@hum/session";
import { fieldMarkOf } from "../agent-grants-model.ts";

/**
 * The muted line under a value an outside agent set (DESIGN.md #554, #575):
 * `Proposed by Plant Copilot · confirmed by Priya Nair`, or `Written by Plant
 * Copilot under grant · 09:12`. The first among fields shown together.
 */
export function AgentMark({
  proposed,
  granted,
  among,
  timeZone,
}: {
  proposed: readonly WorkOrderAgentField[] | undefined;
  granted: readonly WorkOrderGrantField[] | undefined;
  among: readonly string[];
  timeZone: string;
}) {
  const mark = fieldMarkOf(proposed, granted, among, new Date(), timeZone);
  return mark ? (
    <span className="wo-plan-sub ap-provenance">
      {mark.text}
      {mark.time ? <span className="agent-mono">{mark.time}</span> : null}
    </span>
  ) : null;
}
