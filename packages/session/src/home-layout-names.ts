import { isHomeLayoutRevision } from "./home-layout.ts";
import { isObject, isUuid, SessionViewError } from "./parse.ts";
import { SavedViewProblem, savedName } from "./saved-view.ts";

/** What to save over the revision last read; 0 makes the layout. */
export interface SaveHomeLayoutName {
  revision: number;
  name: string;
}

export interface HomeLayoutName extends SaveHomeLayoutName {
  id: string;
}

/** Null is the original Home, which has no name of its own. */
export interface StartingHomeLayout {
  layout_id: string | null;
}

export interface PhoneStartingHomeLayout {
  /** Null shares the starting layout every device opens with. */
  phone_starting: StartingHomeLayout | null;
}

/** A person's own layouts at a site, and the one a fresh session opens with. */
export interface HomeLayoutNames extends PhoneStartingHomeLayout {
  layouts: HomeLayoutName[];
  starting: StartingHomeLayout["layout_id"];
}

export type HomeLayoutNameRefusal =
  | { error: "not_found" }
  | { error: "home_layout_name_changed" }
  | { error: "home_layout_name_taken" };

export const isHomeLayoutId = isUuid;

/** Which layout an address asks for, and the revision a discard is checked against. */
export function homeLayoutQuery(
  layoutId: string | null,
  revision?: number,
): string {
  const params = new URLSearchParams();
  if (revision !== undefined) params.set("revision", String(revision));
  if (layoutId !== null) params.set("layout", layoutId);
  const query = params.toString();
  return query && `?${query}`;
}

export function parseSaveHomeLayoutName(
  body: unknown,
):
  | SaveHomeLayoutName
  | { error: "bad_request"; field: keyof SaveHomeLayoutName } {
  const refuse = (field: keyof SaveHomeLayoutName) =>
    ({ error: "bad_request", field }) as const;
  if (!isObject(body) || Object.keys(body).length !== 2) return refuse("name");
  const { revision } = body;
  if (!isHomeLayoutRevision(revision)) return refuse("revision");
  try {
    return { revision, name: savedName(body.name, "name") };
  } catch (err) {
    if (!(err instanceof SavedViewProblem)) throw err;
    return refuse("name");
  }
}

export function parseStartingHomeLayout(
  body: unknown,
): StartingHomeLayout | { error: "bad_request"; field: "layout_id" } {
  const id = isObject(body) ? body.layout_id : undefined;
  if (id === null) return { layout_id: null };
  return isUuid(id)
    ? { layout_id: id.toLowerCase() }
    : { error: "bad_request", field: "layout_id" };
}

export function parsePhoneStartingHomeLayout(
  body: unknown,
): PhoneStartingHomeLayout | { error: "bad_request"; field: "phone_starting" } {
  const given = isObject(body) ? body.phone_starting : undefined;
  if (given === null) return { phone_starting: null };
  const phone_starting = parseStartingHomeLayout(given);
  return "error" in phone_starting
    ? { error: "bad_request", field: "phone_starting" }
    : { phone_starting };
}

export function parseHomeLayoutName(value: unknown): HomeLayoutName {
  if (!isObject(value) || !isUuid(value.id))
    throw new SessionViewError("layout.id is not an id");
  const { id, revision, name } = value;
  const saved = parseSaveHomeLayoutName({ revision, name });
  if ("error" in saved || saved.revision === 0)
    throw new SessionViewError("layout has no name or revision");
  return { id, ...saved };
}

export function parseHomeLayoutNames(body: unknown): HomeLayoutNames {
  if (!isObject(body) || !Array.isArray(body.layouts))
    throw new SessionViewError("layouts is not a list");
  const layouts = body.layouts.map(parseHomeLayoutName);
  const ids = new Set(layouts.map(({ id }) => id));
  if (ids.size !== layouts.length)
    throw new SessionViewError("layouts lists a layout twice");
  const { starting } = body;
  if (starting !== null && !(isUuid(starting) && ids.has(starting)))
    throw new SessionViewError("starting is not one of the layouts");
  const phone = parsePhoneStartingHomeLayout(body);
  if ("error" in phone)
    throw new SessionViewError("phone_starting can't be read");
  const own = phone.phone_starting?.layout_id ?? null;
  if (own !== null && !ids.has(own))
    throw new SessionViewError("phone_starting is not one of the layouts");
  return { layouts, starting, ...phone };
}
