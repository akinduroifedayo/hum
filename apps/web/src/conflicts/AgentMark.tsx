import type {
  SiteRequest,
  WorkOrderAgentField,
  WorkOrderGrantField,
} from "@hum/session";
import {
  type FieldMark,
  fieldMarkOf,
  requestMarkOf,
} from "../agent-grants-model.ts";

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
      <MarkText mark={mark} />
    </span>
  ) : null;
}

/** The same line under a request's state, once an outside agent decided it. */
export function RequestMark({
  request,
  now,
  timeZone,
}: {
  request: Pick<SiteRequest, "state" | "decided_at" | "agent_decision">;
  now: Date;
  timeZone: string;
}) {
  const mark = requestMarkOf(request, now, timeZone);
  return mark ? (
    <p className="wo-plan-sub ap-provenance">
      <MarkText mark={mark} />
    </p>
  ) : null;
}

function MarkText({ mark }: { mark: FieldMark }) {
  return (
    <>
      {mark.text}
      {mark.time ? <span className="agent-mark-time">{mark.time}</span> : null}
    </>
  );
}
