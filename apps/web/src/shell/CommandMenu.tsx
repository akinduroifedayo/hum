import { useRef, useState } from "react";
import {
  CommandPalette,
  CommandPaletteItem,
  CommandPaletteSection,
} from "@/command-palette.tsx";
import {
  type Command,
  type CommandId,
  commandCopy,
  commandSections,
  commandStatus,
  filterCommands,
} from "../command-menu-model.ts";

/**
 * The web command menu (#871, DESIGN.md › Command menu): the commands this
 * person may run at the site, searched as they type. The shell mounts it to
 * open it and runs what is chosen.
 */
export function CommandMenu({
  commands,
  siteName,
  narrow,
  trigger,
  onRun,
  onClose,
}: {
  /** The live list from `commandsFor`; re-read when a row is chosen. */
  commands: readonly Command[];
  siteName: string;
  narrow: boolean;
  /** The narrow header button, when it opened the menu. */
  trigger: HTMLElement | null;
  onRun: (id: CommandId) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [gone, setGone] = useState(false);
  const latest = useRef(commands);
  latest.current = commands;
  const shown = filterCommands(commands, query);
  const status = gone
    ? [commandCopy.unavailable()]
    : commandStatus(commands.length, shown.length);

  return (
    <CommandPalette
      aria-label={commandCopy.name()}
      searchLabel={commandCopy.searchLabel()}
      placeholder={commandCopy.placeholder()}
      scope={commandCopy.scope(siteName)}
      inputValue={query}
      onInputChange={(value) => {
        setQuery(value);
        setGone(false);
      }}
      onAction={(key) => {
        // Permissions can change while the menu is open: check again.
        const id = latest.current.find((c) => c.id === key)?.id;
        if (id) onRun(id);
        else setGone(true);
      }}
      onClose={onClose}
      emptyState={commandStatus(commands.length, shown.length)}
      status={status.join(" ")}
      narrow={narrow}
      trigger={trigger}
    >
      {commandSections(shown).map((section) => (
        <CommandPaletteSection key={section.group} title={section.title}>
          {section.commands.map((command) => (
            <CommandPaletteItem
              key={command.id}
              id={command.id}
              icon={command.icon}
              textValue={command.label}
            >
              {command.label}
            </CommandPaletteItem>
          ))}
        </CommandPaletteSection>
      ))}
    </CommandPalette>
  );
}
