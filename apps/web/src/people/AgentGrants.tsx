import { type AgentDetail, agentGrantCopy, grantGroups } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useId, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import {
  type AgentSwitch,
  grantKeysOff,
  grantRows,
  grantSites,
  holdsAnyRole,
  neverRows,
  notYetSummary,
  pickedGrantSite,
  readOnlyOn,
} from "../agent-grants-model.ts";
import { agentsCopy } from "../agents-copy.ts";
import { AiSwitch } from "../ai/AiSettingsPage.tsx";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";

/** A row whose control is a lock and a word: never a disabled switch. */
function LockedRow({
  label,
  line,
  word,
}: {
  label: string;
  line: string;
  word: string;
}) {
  return (
    <li className="access-row agent-grant-row is-locked">
      <Icon id="lock" size={iconSize.compact} />
      <div className="agent-key-text">
        <p className="access-row-title">{label}</p>
        <p className="access-row-help">{line}</p>
      </div>
      <span className="agent-grant-word">{word}</span>
    </li>
  );
}

/**
 * The `Read-only` switch row (#573). An Admin who may not act reads its
 * position as text, under the one line saying who can.
 */
export function AgentReadOnly({
  agent,
  online,
  saving,
  disabled,
  adminLine,
  onSwitch,
}: {
  agent: AgentDetail;
  online: boolean;
  saving: AgentSwitch | null;
  disabled: boolean;
  /** `Only an Admin at D02 and FW1 can change …`, when this Admin may not act. */
  adminLine: string | null;
  onSwitch: (change: AgentSwitch) => void;
}) {
  const help = useId();
  const on = readOnlyOn(agent, saving);
  return (
    <section className="person-section agent-read-only">
      {adminLine ? <p className="person-note">{adminLine}</p> : null}
      <div className="access-row agent-grant-row">
        <div className="agent-key-text">
          <h2 className="access-row-title agent-grant-heading">
            {agentGrantCopy.readOnly}
          </h2>
          <p id={help} className="access-row-help">
            {agentGrantCopy.readOnlyHelp}
          </p>
        </div>
        {agent.may_act ? (
          <AiSwitch
            label={agentGrantCopy.readOnly}
            describedBy={help}
            checked={on}
            disabled={disabled || !online}
            busy={saving?.kind === "read_only"}
            onChange={(next) => onSwitch({ kind: "read_only", on: next })}
          />
        ) : (
          <span className="agent-grant-word">
            {on ? agentsCopy.readOnlyOn : agentsCopy.readOnlyOff}
          </span>
        )}
      </div>
    </section>
  );
}

/**
 * Direct-write grants (#551, #573, #1462): one switch per Role table row the
 * program's role holds at the picked site, grouped, with the writes it can't
 * make yet collapsed under them.
 */
export function AgentGrants({
  agent,
  online,
  saving,
  disabled,
  timeZone,
  onSwitch,
}: {
  agent: AgentDetail;
  online: boolean;
  saving: AgentSwitch | null;
  disabled: boolean;
  timeZone: string;
  onSwitch: (change: AgentSwitch) => void;
}) {
  const help = useId();
  const sites = grantSites(agent);
  const [picked, setPicked] = useState<string | null>(null);
  const site = pickedGrantSite(sites, picked);
  const reviewsGrants = Boolean(site?.reviewedActions.length);
  const keysOff = grantKeysOff(agent);
  const paused = readOnlyOn(agent, saving);
  const title =
    keysOff || paused || reviewsGrants
      ? agentGrantCopy.configuredTitle(agent.name)
      : agentGrantCopy.title(agent.name);
  const rows = site ? grantRows(site, agent, saving, new Date(), timeZone) : [];
  const more = site ? notYetSummary(site, agent.kind) : null;
  return (
    <section className="person-section agent-grants">
      <div className="person-section-head">
        <h2 className="person-section-title">{title}</h2>
        {sites.length > 1 && site ? (
          <SegmentedControl
            aria-label={title}
            selectedKeys={[site.site_id]}
            onSelectionChange={onChoice<string>(setPicked)}
          >
            {sites.map((s) => (
              <SegmentedControlItem key={s.site_id} id={s.site_id}>
                {s.code}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        ) : null}
      </div>
      {site ? (
        <p className="access-row-help">
          {paused
            ? agentGrantCopy.pausedHelp(agent.name)
            : keysOff
              ? agentGrantCopy.keysOffHelp(site.name)
              : reviewsGrants
                ? agentGrantCopy.configuredHelp(site.name)
                : agentGrantCopy.help(site.name)}
        </p>
      ) : null}
      {!site && holdsAnyRole(agent) ? (
        <p className="person-note">{agentGrantCopy.noSite(agent.name)}</p>
      ) : null}
      {grantGroups(rows).map(({ group, rows: under }) => (
        <div key={group}>
          <h3 id={`${help}-${group}`} className="agent-grant-group">
            {agentGrantCopy.groups[group]}
          </h3>
          <ul className="person-rows" aria-labelledby={`${help}-${group}`}>
            {under.map((row) => (
              <li key={row.action} className="access-row agent-grant-row">
                <div className="agent-key-text">
                  <p className="access-row-title">{row.label}</p>
                  <p id={`${help}-${row.action}`} className="access-row-help">
                    {row.line}
                  </p>
                </div>
                <AiSwitch
                  label={row.label}
                  describedBy={`${help}-${row.action}`}
                  checked={row.on}
                  disabled={disabled || !online || paused}
                  busy={row.saving}
                  onChange={(on) =>
                    site &&
                    onSwitch({
                      kind: "grant",
                      site_id: site.site_id,
                      action: row.action,
                      on,
                    })
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {site && more ? (
        <details className="agent-not-yet">
          <summary>{more}</summary>
          <ul className="person-rows">
            {site.list.not_yet.map((row) => (
              <LockedRow
                key={row.action}
                label={row.label}
                line={agentGrantCopy.notYetLine(agent.kind)}
                word={agentGrantCopy.notYet(agent.kind)}
              />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/** The rows a person always does, whatever the agent's role (#551). */
export function AgentNeverGranted({ agent }: { agent: AgentDetail }) {
  return (
    <section className="person-section">
      <div className="person-section-head">
        <h2 className="person-section-title">{agentsCopy.neverGranted}</h2>
      </div>
      <p className="access-row-help">{agentsCopy.neverGrantedHelp}</p>
      <ul className="person-rows">
        {neverRows(agent).map((row) => (
          <LockedRow
            key={row.action}
            label={row.label}
            line={row.line}
            word={agentGrantCopy.never}
          />
        ))}
      </ul>
    </section>
  );
}
