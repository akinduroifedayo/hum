import { t } from "@hum/i18n/mobile";
import {
  type AgentDetail,
  can,
  type Emailing,
  endAccessAgentsLine,
  type IssuedLink,
  type LinkKind,
  type NotInvitedPerson,
  type PeopleError,
  type PersonDetail,
  type PersonRow,
  requesterSites,
  roleName,
  type SessionView,
  signInLockedUntil,
} from "@hum/session";
import type { PeopleAnswer } from "./api.ts";
import {
  addPerson,
  endAccess,
  linkStep,
  peopleScreen,
  personScreen,
} from "./copy.ts";
import type { PeopleCache, SavedPeople } from "./saved.ts";

/**
 * What a people answer means for a screen. `refused`: the person's roles no
 * longer allow it (Foundation rule 10). `stale`: the person changed or went
 * out of sight since the screen loaded, so it loads again.
 */
export type Outcome<T> =
  | { kind: "ok"; value: T }
  | { kind: "refused" }
  | { kind: "stale" }
  | { kind: "lost"; error: "signed_out" | "session_ended" }
  /** The change would leave no company-level Admin. */
  | { kind: "last_admin" }
  | { kind: "unreachable" }
  | { kind: "failed" };

export function outcome<T>(answer: PeopleAnswer<T>): Outcome<T> {
  if (answer.kind !== "refused") return answer;
  const error: PeopleError = answer.error;
  switch (error.error) {
    case "not_allowed":
      return { kind: "refused" };
    case "not_found":
    case "not_ended":
    case "access_ended":
    case "roles_changed":
      return { kind: "stale" };
    case "last_admin":
      return { kind: "last_admin" };
    case "signed_out":
    case "session_ended":
      return { kind: "lost", error: error.error };
    default:
      return { kind: "failed" };
  }
}

/** The answer refuses Requester at a site that doesn't require sign-in (#287). */
/** A role edit refused because Requester and a company-level role never mix (#287). */
export type CompanyRequesterProblem =
  | "requester_company_role"
  | "company_role_requester";

/** The problem when the server refused one, else null. */
export function companyRequesterRefused<T>(
  answer: PeopleAnswer<T>,
): CompanyRequesterProblem | null {
  if (answer.kind !== "refused" || answer.error.error !== "invalid")
    return null;
  const { problem } = answer.error;
  return problem === "requester_company_role" ||
    problem === "company_role_requester"
    ? problem
    : null;
}

/** The message for that refusal, naming the person and their Requester sites. */
export function companyRequesterText(
  person: Pick<PersonDetail, "name" | "sites">,
  problem: CompanyRequesterProblem,
): string {
  const name = firstName(person.name);
  const [site, ...others] = requesterSites(person);
  return problem === "requester_company_role"
    ? addPerson.problems.requesterCompanyRole(name)
    : addPerson.problems.companyRoleRequester(
        name,
        site?.name ?? "",
        others.length,
      );
}

/**
 * The note a role sheet shows while it is open (#287, DESIGN *Requester and a
 * company-level role*): at a sign-in site, why Requester isn't offered to
 * someone with a company-level role; in the company sheet, that their
 * Requester roles go first. Null when neither applies.
 */
export function companyRequesterNote(
  person: Pick<
    PersonDetail,
    "name" | "sites" | "company_role" | "sign_in_sites"
  >,
  edit:
    | { scope: "company" }
    | { scope: "site"; site_id: string; from: readonly string[] },
): string | null {
  if (edit.scope === "company")
    return requesterSites(person).length > 0
      ? companyRequesterText(person, "company_role_requester")
      : null;
  return person.company_role !== null &&
    person.sign_in_sites.includes(edit.site_id) &&
    // i18n-ignore: a role key, not words
    !edit.from.includes("Requester")
    ? companyRequesterText(person, "requester_company_role")
    : null;
}

export function requesterRefused<T>(answer: PeopleAnswer<T>): boolean {
  return (
    answer.kind === "refused" &&
    answer.error.error === "invalid" &&
    answer.error.problem === "requester_no_sign_in"
  );
}

function details() {
  return {
    people: new Map<string, PersonDetail>(),
    agents: new Map<string, AgentDetail>(),
  };
}

// One request order per site survives navigation. A denial retires every
// outstanding read, including a later request that hasn't answered yet.
function sitePeople(id: string, allowed: () => boolean, cache?: PeopleCache) {
  let issued = 0;
  let list: SavedPeople | null = null;
  const checking = new Set<number>();
  let restore: (() => void) | null = null;
  let fallback: SavedPeople | null = null;
  let changed = false;
  let pages = details();
  const listeners = new Set<() => void>();

  function current(captured = pages) {
    return captured === pages && allowed() && (cache?.current(id) ?? true);
  }

  function invalidate() {
    checking.clear();
    restore = null;
    fallback = null;
    changed = false;
    list = null;
    // Detach maps captured by pending detail reads and edits.
    pages = details();
  }

  function save(answer: SavedPeople) {
    if (!current()) return;
    list = answer;
    if (checking.size) changed = true;
    else cache?.save(id, answer);
  }

  return {
    current,
    invalidate,
    save,
    get details() {
      return pages;
    },
    get list() {
      return list;
    },
    read() {
      if (!current()) return null;
      return list ?? (checking.size ? fallback : (cache?.read(id) ?? null));
    },
    beginList() {
      if (!current()) return null;
      // Overlapping requests share one suspension. Neither a detail edit nor
      // an earlier success may publish while a later refusal is possible.
      if (!checking.size && cache) {
        fallback = list ?? cache.read(id);
        restore = cache.suspend(id);
        if (!restore) {
          invalidate();
          cache.forget(id);
          return null;
        }
      }
      const number = ++issued;
      checking.add(number);
      // null revokes access. An inconclusive response (undefined) releases
      // only this request and never cancels an older outstanding check.
      return (answer: SavedPeople | null | undefined) => {
        if (!current() || !checking.delete(number)) return false;
        if (answer === null) {
          invalidate();
          cache?.forget(id);
          for (const notify of listeners) notify();
          return true;
        }
        if (answer) {
          for (const older of checking) {
            if (older < number) checking.delete(older);
          }
          list = answer;
          changed = true;
        }
        if (!checking.size) {
          if (changed && list) cache?.save(id, list);
          else restore?.();
          restore = null;
          fallback = null;
          changed = false;
        }
        return true;
      };
    },
    onRefused(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
}

// A failed device lookup (null) must not launch an unscoped list request.
export function newPeopleMemory(cache?: PeopleCache | null) {
  const sites = new Map<string, ReturnType<typeof sitePeople>>();
  let allowed: Set<string> | undefined;
  return {
    cache,
    site(id: string) {
      let site = sites.get(id);
      if (!site) {
        site = sitePeople(
          id,
          () => cache !== null && (allowed === undefined || allowed.has(id)),
          cache ?? undefined,
        );
        sites.set(id, site);
      }
      return site;
    },
    retain(ids: string[]) {
      allowed = new Set(ids);
      cache?.retain(ids);
      for (const [id, site] of sites) {
        if (!allowed.has(id)) site.invalidate();
      }
    },
    retire() {
      allowed = new Set();
      for (const site of sites.values()) site.invalidate();
    },
  };
}

export type PeopleMemory = ReturnType<typeof newPeopleMemory>;

/** All listed people open online; offline the phone needs a saved detail. */
export function mayOpenPerson(
  personId: string,
  live: boolean,
  memory: ReturnType<typeof details>,
): boolean {
  return live || memory.people.has(personId);
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

const MONTHS = t("mobile.people.model.MONTHS").split(" ");

/** `Nov 14`, on the phone's calendar. */
export function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

/** `09:42`, on the phone's clock. */
export function clock(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export type ListPerson = PersonRow | NotInvitedPerson;
export type PeopleStatus = "all" | ListPerson["access"];

export const peopleStatuses: [PeopleStatus, string][] = [
  ["all", peopleScreen.all],
  ["active", personScreen.active],
  ["invited", peopleScreen.invited],
  ["not_invited", peopleScreen.notInvited],
  ["ended", peopleScreen.accessEnded],
];

export function importedNote(row: NotInvitedPerson, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
  }).format(new Date(row.imported_at));
  return peopleScreen.importedNote(row.import_number, day, firstName(row.name));
}

/** The line under a name in the list: `Planner · Storekeeper`, `Manager · Every site`. */
export function rowMeta(row: ListPerson): string {
  if (row.access === "not_invited")
    return row.email
      ? peopleScreen.fromImport(row.import_number)
      : peopleScreen.noEmail;
  const parts = row.company_role
    ? [row.company_role, peopleScreen.everySite]
    : [...row.roles];
  if (row.access === "ended") parts.push(peopleScreen.accessEnded);
  else if (row.access === "invited" && row.link?.expired)
    parts.push(peopleScreen.linkExpired);
  return parts.join(" · ");
}

/**
 * The role under the name on a person's page: theirs at the open site, or
 * where they work when they have none there. Ended access, an invite and a
 * link that ran out are said by the page itself.
 */
export function pageMeta(
  person: PersonRow | PersonDetail,
  siteId: string,
): string {
  if (!("sites" in person)) return rowMeta({ ...person, access: "active" });
  const roles = person.sites.find((site) => site.id === siteId)?.roles ?? [];
  return rowMeta({ ...person, roles, access: "active" }) || placeLine(person);
}

export function filterPeople(
  rows: readonly ListPerson[],
  query: string,
  status: PeopleStatus = "all",
): ListPerson[] {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (status === "all" || r.access === status) &&
      (!q ||
        r.name.toLowerCase().includes(q) ||
        r.email?.toLowerCase().includes(q)),
  );
}

export interface Chip {
  label: string;
  /** The company-level role, shown on every site row and never editable. */
  inherited: boolean;
}

export function siteChips(
  detail: Pick<PersonDetail, "company_role">,
  roles: readonly string[],
): Chip[] {
  return [
    ...roles.map((label) => ({ label, inherited: false })),
    ...(detail.company_role
      ? [
          {
            label: personScreen.inherited(detail.company_role),
            inherited: true,
          },
        ]
      : []),
  ];
}

/** The End access sheet's text, with the agents that stop working too (#1008). */
export function endAccessBody(
  detail: Pick<PersonDetail, "name" | "agents">,
): string {
  const agents = endAccessAgentsLine(detail.name, detail.agents ?? []);
  const body = endAccess.body(firstName(detail.name));
  return agents ? `${body} ${agents}` : body;
}

/** `Manager · Every site`, then `Planner · Dallas Plant 02`, one line per role. */
export function endingRoles(
  detail: Pick<PersonDetail, "company_role" | "sites">,
): string[] {
  return [
    ...(detail.company_role
      ? [`${detail.company_role} · ${peopleScreen.everySite}`]
      : []),
    ...detail.sites.flatMap((site) =>
      site.roles.map((role) => `${roleName(role)} · ${site.name}`),
    ),
  ];
}

/** `Technician at Dallas Plant 02`, under the name once a person is added. */
export function placeLine(
  detail: Pick<PersonDetail, "company_role" | "sites">,
): string {
  return [
    ...(detail.company_role ? [linkStep.everySite(detail.company_role)] : []),
    ...detail.sites
      .filter((site) => site.roles.length > 0)
      .map((site) => linkStep.rolesAt(site.roles.join(" · "), site.name)),
  ].join(", ");
}

/**
 * The link an Admin can share for the person, or null when they may not act
 * on them or their access ended (restore them instead). A person with a
 * password gets a reset link; one without keeps their link's kind.
 */
export function shareableLink(detail: PersonDetail): LinkKind | null {
  if (!detail.may_act || detail.access === "ended") return null;
  if (detail.access === "active") return "reset";
  return detail.link?.kind ?? "reset";
}

/**
 * A locked sign-in's card: when it unlocks by itself, and whether this Admin
 * may unlock it now (online, and may act on the whole account).
 */
export function signInLock(
  person: Pick<PersonRow, "locked_until" | "may_act">,
  live: boolean,
  now: Date,
): { until: string; mayUnlock: boolean } | null {
  const until = signInLockedUntil(person, now);
  return until ? { until, mayUnlock: live && person.may_act } : null;
}

export function mayEndAccess(detail: PersonDetail, live: boolean): boolean {
  return live && detail.access !== "ended" && detail.may_end;
}

/** When an invited person's invite link expired, or null. */
export function expiredInvite(detail: PersonDetail): string | null {
  return detail.access === "invited" &&
    detail.link?.kind === "invite" &&
    detail.link.expired
    ? detail.link.expires_at
    : null;
}

/**
 * The words and order of the step that hands over a new link. Mail on
 * (#413): Hum is emailing it, so no "Send it yourself", Done on top and
 * sharing second. Mail off: the share-only step as before.
 */
export interface LinkStepWords {
  card: string | null;
  body: string | null;
  emailing: string | null;
  help: string;
  share: string;
  primary: "done" | "share";
}

export function linkStepOf(
  link: Pick<IssuedLink, "kind">,
  emailing: Emailing | null,
  first: string,
): LinkStepWords {
  const words = link.kind === "invite" ? linkStep.invite : linkStep.reset;
  if (emailing)
    return {
      card: null,
      body: null,
      emailing: words.emailing(emailing.to),
      help: link.kind === "invite" ? linkStep.invite.helpMailOn : words.help,
      share: words.copy,
      primary: "done",
    };
  return {
    card: words.card(first),
    body: words.body(first),
    emailing: null,
    help: words.help,
    share: words.share,
    primary: "share",
  };
}

/** `<server>/invite/<token>` or `<server>/reset/<token>`, opened on the web. */
export const linkUrl = (server: string, link: IssuedLink) =>
  `${server}/${link.kind}/${link.token}`;

export interface SiteChoice {
  id: string;
  code: string;
  name: string;
}

/** Sites where the signed-in person may add people: an Admin role there or a company-level one. */
export function manageableSites(view: SessionView): SiteChoice[] {
  const everywhere =
    view.company_role !== null && can(view.company_role, "managePeople");
  return view.sites
    .filter(
      (site) => everywhere || site.roles.some((r) => can(r, "managePeople")),
    )
    .map(({ id, code, name }) => ({ id, code, name }));
}
