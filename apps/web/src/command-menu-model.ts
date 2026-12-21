import { t } from "@hum/i18n/web";
import { mayHere, purchaseCopy, type Session } from "@hum/session";
import type { IconId } from "./shell-model.ts";

/**
 * The web command menu's catalog (#871, DESIGN.md › Command menu): pages
 * a signed-in person can open at the active site, in the design's order, with
 * the words each one is found by. The shell decides what each one runs.
 */

export type CommandId =
  | "work-orders"
  | "request-triage"
  | "assets"
  | "planner-week"
  | "pms"
  | "parts"
  | "purchases"
  | "reports"
  | "notifications"
  | "conflict-inbox"
  | "notification-settings";

export type CommandGroup = "go-to" | "settings";

export interface Command {
  id: CommandId;
  group: CommandGroup;
  icon: IconId;
  label: string;
  /** Localized search words, besides the label's own. */
  aliases: readonly string[];
}

/** What the shell already knows: which modules it has and what it shows. */
export interface CommandGates {
  /** The work orders module is built into this shell. */
  workOrders: boolean;
  /** Request triage is built into this shell. */
  triage: boolean;
  /** The shell's `notifications.inbox`. */
  notifications: boolean;
  /** The shell's `mayInbox`, a Viewer's own refused changes included. */
  conflictInbox: boolean;
  /** The shell's `mayNotificationSettings`. */
  notificationSettings: boolean;
}

const words = (text: string) => text.split(/\s+/).filter(Boolean);

/** Every command in the design's order, labels read in the current language. */
export function catalog(): Command[] {
  return [
    {
      id: "work-orders",
      group: "go-to",
      icon: "work-order",
      label: t("web.shell-model.modules.label"),
      aliases: words(t("web.command-menu-model.aliases.workOrders")),
    },
    {
      id: "request-triage",
      group: "go-to",
      icon: "doc",
      label: t("web.command-menu-model.label.requestTriage"),
      aliases: words(t("web.command-menu-model.aliases.requestTriage")),
    },
    {
      id: "assets",
      group: "go-to",
      icon: "asset",
      label: t("web.shell-model.modules.label.3"),
      aliases: words(t("web.command-menu-model.aliases.assets")),
    },
    {
      id: "planner-week",
      group: "go-to",
      icon: "planner-week",
      label: t("web.requests.TriagePage.BoardSwitch.aria-label"),
      aliases: words(t("web.command-menu-model.aliases.week")),
    },
    {
      id: "pms",
      group: "go-to",
      icon: "pm-schedule",
      label: t("web.shell-model.modules.label.2"),
      aliases: words(t("web.command-menu-model.aliases.pms")),
    },
    {
      id: "parts",
      group: "go-to",
      icon: "part",
      label: t("web.shell-model.modules.label.4"),
      aliases: words(t("web.command-menu-model.aliases.parts")),
    },
    {
      id: "purchases",
      group: "go-to",
      icon: "receipt",
      label: purchaseCopy.title,
      aliases: words(t("web.command-menu-model.aliases.purchases")),
    },
    {
      id: "reports",
      group: "go-to",
      icon: "reports",
      label: t("web.shell-model.modules.label.5"),
      aliases: words(t("web.command-menu-model.aliases.reports")),
    },
    {
      id: "notifications",
      group: "go-to",
      icon: "notifications",
      label: t("web.notifications.title"),
      aliases: words(t("web.command-menu-model.aliases.notifications")),
    },
    {
      id: "conflict-inbox",
      group: "go-to",
      icon: "inbox",
      label: t("web.shell-model.copy.conflictInbox"),
      aliases: words(t("web.command-menu-model.aliases.conflictInbox")),
    },
    {
      id: "notification-settings",
      group: "settings",
      icon: "manage",
      label: t("web.command-menu-model.label.notificationSettings"),
      aliases: words(t("web.command-menu-model.aliases.notificationSettings")),
    },
  ];
}

/**
 * The commands this person may run here. Site records follow the roles held
 * at the active site (with the company role, as `mayHere` combines them);
 * the notification entries keep the shell's own account-wide gates. A guest
 * has no command menu at all.
 */
export function commandsFor(session: Session, gates: CommandGates): Command[] {
  if (session.guest) return [];
  const reads = mayHere(session, "readSiteRecords");
  const allowed: Record<CommandId, boolean> = {
    "work-orders": gates.workOrders && reads,
    "request-triage": gates.triage && mayHere(session, "triageRequests"),
    assets: reads,
    "planner-week": gates.workOrders && reads,
    pms: reads,
    parts: reads,
    reports: reads,
    purchases: mayHere(session, "readPurchases"),
    notifications: gates.notifications,
    "conflict-inbox": gates.conflictInbox,
    "notification-settings": gates.notificationSettings,
  };
  return catalog().filter((command) => allowed[command.id]);
}

/** Accents and case read alike: "Équipement" is "equipement". */
const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** Whether `term` is `word` with letters left out: "wrk" in "work". */
const within = (term: string, word: string) => {
  let at = 0;
  for (const letter of word) if (letter === term[at]) at += 1;
  return at >= term.length;
};

/** Every query term matches inside one word of the row's label or aliases. */
export function matchesCommand(command: Command, query: string): boolean {
  const terms = words(fold(query.trim()));
  const rowWords = words(fold([command.label, ...command.aliases].join(" ")));
  return terms.every((term) => rowWords.some((word) => within(term, word)));
}

/** The commands the query finds, in catalog order; all of them for none. */
export function filterCommands(
  commands: readonly Command[],
  query: string,
): Command[] {
  return commands.filter((command) => matchesCommand(command, query));
}

export interface CommandSection {
  group: CommandGroup;
  title: string;
  commands: Command[];
}

/** Go to, then Settings, leaving out a group with no rows. */
export function commandSections(
  commands: readonly Command[],
): CommandSection[] {
  const titles: Record<CommandGroup, string> = {
    "go-to": t("web.command-menu-model.group.goTo"),
    settings: t("web.command-menu-model.group.settings"),
  };
  return (["go-to", "settings"] as const)
    .map((group) => ({
      group,
      title: titles[group],
      commands: commands.filter((command) => command.group === group),
    }))
    .filter((section) => section.commands.length > 0);
}

/**
 * What the menu's live status says: nothing while rows show, else why
 * there are none.
 */
export function commandStatus(
  available: number,
  shown: number,
): readonly string[] {
  if (available === 0) return [t("web.command-menu-model.empty")];
  if (shown === 0)
    return [
      t("web.command-menu-model.noMatches"),
      t("web.command-menu-model.tryAnother"),
    ];
  return [];
}

export const commandCopy = {
  name: () => t("web.shell-model.copy.commandMenu"),
  searchLabel: () => t("web.command-menu-model.searchLabel"),
  placeholder: () => t("web.command-menu-model.placeholder"),
  scope: (siteName: string) => t("web.command-menu-model.scope", { siteName }),
  unavailable: () => t("web.command-menu-model.unavailable"),
};

/** ⌘K on a Mac, iPhone or iPad; Ctrl+K elsewhere. */
export function commandKeycap(platform: string): string {
  return /Mac|iPhone|iPad/.test(platform)
    ? "⌘K"
    : t("web.command-menu-model.ctrlKey");
}

/** ⌘K or Ctrl+K, once per press and never mid-composition. */
export function isCommandShortcut(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  repeat: boolean;
  isComposing: boolean;
}): boolean {
  return (
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "k" &&
    !e.repeat &&
    !e.isComposing
  );
}

/**
 * Whether a dialog, drawer or menu already holds focus: it keeps the
 * shortcut, and the command menu stays shut.
 */
export function heldByWorkflow(doc: {
  activeElement: { closest: (selector: string) => unknown } | null;
  querySelector: (selector: string) => unknown;
}): boolean {
  if (doc.querySelector("dialog:modal")) return true;
  return (
    (doc.activeElement?.closest(
      "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]",
    ) ?? null) !== null
  );
}
