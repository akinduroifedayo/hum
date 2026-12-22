/**
 * SQL: `home_default` row `d` is for `person`, who holds `roles` at its site.
 * Callers check first that they may read the site.
 */
export const publishedTo = (person: string, roles: string, d = "d") =>
  `((${d}.crew_id IS NULL AND ${d}.role IS NULL)
    OR ${d}.role = ANY(${roles}::text[])
    OR EXISTS (SELECT 1 FROM site_crew c
               WHERE c.id = ${d}.crew_id AND c.deleted_at IS NULL
                 AND c.archived_at IS NULL
                 AND c.member_ids ? (${person}::uuid)::text))`;
