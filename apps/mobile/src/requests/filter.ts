import type { RequestFilter } from "@hum/session";

/** A choice belongs to the person, site and access it was made in. */
export interface ChosenRequestFilter {
  scope: string;
  filter: RequestFilter;
}

/** What Home and My requests need to draw and apply `All | Unread · 2`. */
export interface RequestFilterControl {
  value: RequestFilter;
  /** The person's own requests with an unread update, whatever the filter. */
  unread: ReadonlySet<string>;
  onChange: (filter: RequestFilter) => void;
}

/**
 * The filter for a Requester's own requests. Absent for anyone else, and
 * until this phone holds a copy, so `Unread · 0` never stands for unknown.
 */
export function requestFilterOf({
  data,
  loaded,
  scope,
  chosen,
  onChoose,
}: {
  data:
    | {
        siteId: string;
        requests: readonly { id: string }[];
        unread: ReadonlySet<string>;
        canEdit: boolean;
      }
    | { siteId: null }
    | null;
  loaded: boolean;
  scope: string;
  chosen: ChosenRequestFilter | null;
  onChoose: (chosen: ChosenRequestFilter) => void;
}): RequestFilterControl | undefined {
  if (!data || data.siteId === null || !data.canEdit || !loaded)
    return undefined;
  return {
    value: chosen?.scope === scope ? chosen.filter : "all",
    unread: new Set(
      data.requests.map(({ id }) => id).filter((id) => data.unread.has(id)),
    ),
    onChange: (filter) => onChoose({ scope, filter }),
  };
}
