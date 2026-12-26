import { iconSize } from "@hum/tokens";
import { createContext, useContext } from "react";
import { agentsCopy } from "../agents-copy.ts";
import { Icon } from "../shell/Icon.tsx";

/**
 * The Manage tray's `Agents and integrations` row, under `People and roles`
 * (#552, #1462). The Shell provides it only to Admins; it opens People with
 * `Kind` set to them, as they have no list of their own.
 */
export const AgentsTrayContext = createContext<{ onOpen: () => void } | null>(
  null,
);

export function AgentsTrayRow() {
  const row = useContext(AgentsTrayContext);
  if (!row) return null;
  return (
    <button type="button" className="settings-item" onClick={row.onOpen}>
      <Icon id="source-agent" size={iconSize.small} />
      {agentsCopy.programs}
    </button>
  );
}
