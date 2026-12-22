import {
  type HomeDestinations,
  mayHere,
  type Session,
  type UnreadCount,
} from "@hum/session";
import {
  type CommandGates,
  type CommandId,
  commandsFor,
} from "./command-menu-model.ts";

/** What the shell already opens, with the gates it opens them behind. */
export interface WebDestinations {
  session: Session;
  online: boolean;
  gates: CommandGates;
  runs: Record<CommandId, () => void>;
  openBoard: (board: "new" | { weekDay: string }) => void;
  settings: {
    onPeople?: (() => void) | undefined;
    onSites?: (() => void) | undefined;
  };
  unread: UnreadCount;
}

export function webHomeDestinations({
  session,
  online,
  gates,
  runs,
  openBoard,
  settings,
  unread,
}: WebDestinations): HomeDestinations {
  const commands = new Set(commandsFor(session, gates).map(({ id }) => id));
  const command = (id: CommandId) =>
    commands.has(id) ? { open: runs[id] } : undefined;
  const to = (open: (() => void) | undefined) => open && { open };
  const week = command("planner-week");
  const creates =
    online && commands.has("work-orders") && mayHere(session, "planWorkOrders");
  return {
    new_work_order: creates ? { open: () => openBoard("new") } : undefined,
    assign_work: week && {
      ...week,
      openDay: (weekDay) => openBoard({ weekDay }),
    },
    request_triage: command("request-triage"),
    work_order_review: command("work-orders"),
    conflict_review: command("conflict-inbox"),
    purchase_approvals: command("purchases"),
    people: to(settings.onPeople),
    site_settings: to(settings.onSites),
    inbox: commands.has("notifications")
      ? { open: runs.notifications, unread }
      : undefined,
  };
}
