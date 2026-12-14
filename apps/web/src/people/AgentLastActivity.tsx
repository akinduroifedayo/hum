import { type AgentDetail, agentGrantCopy } from "@hum/session";
import { lastActivity } from "../agent-grants-model.ts";
import { agentsCopy } from "../agents-copy.ts";
import { keyLastUsed } from "../agents-model.ts";

/**
 * Last activity (#553, #573): the latest change, each key's last use and the
 * recent entries, in the rail (web) or as the page's last section (compact).
 */
export function AgentActivity({
  agent,
  timeZone,
  rail,
  onOpenTrail,
}: {
  agent: AgentDetail;
  timeZone: string;
  rail: boolean;
  /** Opens the audit trail filtered to this agent; unset when the trail can't open. */
  onOpenTrail?: () => void;
}) {
  const now = new Date();
  const keys = keyLastUsed(agent.keys, now, timeZone);
  const { lastChange, recent } = lastActivity(agent, now, timeZone);
  const body = (
    <>
      <dl className="agent-activity">
        {lastChange ? (
          <>
            <dt>{agentGrantCopy.lastChange}</dt>
            <dd>{lastChange}</dd>
          </>
        ) : (
          <dd className="agent-activity-none">
            {agentGrantCopy.lastChangeNone}
          </dd>
        )}
        <dt>{agentsCopy.keyLastUsed}</dt>
        {keys.length > 0 ? (
          keys.map((line) => (
            <dd key={line} className="agent-mono">
              {line}
            </dd>
          ))
        ) : (
          <dd>{agentsCopy.noKey}</dd>
        )}
      </dl>
      {recent.length > 0 ? (
        <section className="agent-recent">
          <h3 className="agent-recent-title">{agentGrantCopy.recent}</h3>
          <ul className="agent-recent-list">
            {recent.map((row) => (
              <li key={row.id} className="agent-recent-row">
                <p>{row.line}</p>
                {row.outcome ? (
                  <p className="agent-recent-outcome">{row.outcome}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {onOpenTrail ? (
        <button
          type="button"
          className="audit-link agent-trail-link"
          onClick={onOpenTrail}
        >
          {agentGrantCopy.openInAuditTrail}
        </button>
      ) : null}
    </>
  );
  return rail ? (
    <aside
      className="shell-rail audit-record-rail"
      aria-label={agentsCopy.lastActivity}
    >
      <div className="rail-head">
        <h2 className="audit-rail-heading">{agentsCopy.lastActivity}</h2>
      </div>
      <div className="rail-body agent-activity-body">{body}</div>
    </aside>
  ) : (
    <section className="audit-record-section agent-activity-body">
      <h2 className="audit-rail-heading">{agentsCopy.lastActivity}</h2>
      {body}
    </section>
  );
}
