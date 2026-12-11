import { currentRole, type Role, type Session } from "@hum/session";

/**
 * Who acts on this phone: the person and the role shown at the open site,
 * stamped on flags and work-order changes.
 */
export function actorOf(
  session: Session,
  person: { id: string; name: string },
): { id: string; name: string; role: Role | null } {
  return { id: person.id, name: person.name, role: currentRole(session) };
}
