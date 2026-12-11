import { type Role, roleShownAt, type Session } from "@hum/session";

/**
 * Who acts on this phone: the person and the role shown at the open site,
 * stamped on flags and work-order changes. A contractor guest holds no role
 * at their one site (#176), so theirs is null rather than an error (#867).
 */
export function actorOf(
  session: Session,
  person: { id: string; name: string },
): { id: string; name: string; role: Role | null } {
  return {
    id: person.id,
    name: person.name,
    role: roleShownAt(session, session.currentSiteCode),
  };
}
