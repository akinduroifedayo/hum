import {
  type AddPersonRequest,
  type NotInvitedPerson,
  type PeopleAndAgentsView,
  type PeopleError,
  type PersonDetail,
  type PersonWithLink,
  parseImportedPeople,
  parsePeopleAndAgentsView,
  parsePeopleError,
  parsePersonDetail,
  parsePersonWithLink,
  parseRoleChangeAnswer,
  type RoleChange,
  type RoleChangeAnswer,
} from "@hum/session";
import { phoneAgentWritesHeaders } from "../agent-proposals/api.ts";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type PeopleAnswer<T> = Answer<T, PeopleError>;

export type PeopleList = PeopleAndAgentsView & {
  not_invited: NotInvitedPerson[];
};

export function parsePeopleList(body: unknown): PeopleList {
  const view = parsePeopleAndAgentsView(body);
  const accounts = new Set(view.people.map((person) => person.id));
  return {
    ...view,
    not_invited: parseImportedPeople(body).filter(
      (row) => !accounts.has(row.id),
    ),
  };
}

export interface PeopleApi {
  /** The people at the site, and the agents beside them (#552). */
  list(siteId: string): Promise<PeopleAnswer<PeopleList>>;
  detail(id: string): Promise<PeopleAnswer<PersonDetail>>;
  /**
   * Adding, a new link and a restore name the site the Admin is acting in,
   * so that site's mail service emails the link (#413).
   */
  add(
    request: AddPersonRequest,
    siteId: string,
  ): Promise<PeopleAnswer<PersonWithLink>>;
  /** A new invite or reset link, cancelling the old one. */
  issueLink(id: string, siteId: string): Promise<PeopleAnswer<PersonWithLink>>;
  endAccess(id: string): Promise<PeopleAnswer<PersonDetail>>;
  unlock(id: string): Promise<PeopleAnswer<PersonDetail>>;
  restore(
    id: string,
    siteId: string,
    endsOn?: string,
  ): Promise<PeopleAnswer<PersonWithLink>>;
  /** One role assignment: the company role, or every role at one site. */
  changeRoles(
    id: string,
    change: RoleChange,
  ): Promise<PeopleAnswer<RoleChangeAnswer>>;
  /**
   * Whether the site has a mail service, read before an add or restore so
   * the helper says who sends the link (#413). A failed read counts as Off.
   */
  mailOn(siteId: string): Promise<boolean>;
}

/** The mail-service answer is On while the site has one set up (#413). */
export const mailServiceOn = (body: unknown): boolean =>
  typeof body === "object" &&
  body !== null &&
  "status" in body &&
  body.status === "on";

export function peopleApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): PeopleApi {
  const call = apiCaller(baseUrl, parsePeopleError, options);
  const list = apiCaller(baseUrl, parsePeopleError, {
    ...options,
    headers: { ...options.headers, ...phoneAgentWritesHeaders },
  });
  const person = (id: string, action = "") =>
    `/api/people/${encodeURIComponent(id)}${action}`;
  const at = (siteId: string) => `?site=${encodeURIComponent(siteId)}`;
  const post = <T>(
    path: string,
    parse: (body: unknown) => T,
    body: unknown = {},
  ) => call(path, { method: "POST", secret: true, token, body }, parse);
  return {
    list: (siteId) =>
      list(
        `/api/people${at(siteId)}&include=not_invited`,
        { method: "GET", secret: true, token },
        parsePeopleList,
      ),
    detail: (id) =>
      call(person(id), { method: "GET", secret: true, token }, (body) =>
        parsePersonDetail(body),
      ),
    add: (request, siteId) =>
      post(`/api/people${at(siteId)}`, parsePersonWithLink, request),
    issueLink: (id, siteId) =>
      post(person(id, `/link${at(siteId)}`), parsePersonWithLink),
    endAccess: (id) =>
      post(person(id, "/end-access"), (body) => parsePersonDetail(body)),
    unlock: (id) =>
      post(person(id, "/unlock"), (body) => parsePersonDetail(body)),
    restore: (id, siteId, endsOn) =>
      post(
        person(id, `/restore${at(siteId)}`),
        parsePersonWithLink,
        endsOn ? { ends_on: endsOn } : {},
      ),
    changeRoles: (id, change) =>
      call(
        person(id, "/roles"),
        { method: "PATCH", secret: true, token, body: change },
        parseRoleChangeAnswer,
      ),
    mailOn: async (siteId) => {
      const got = await call(
        `/api/sites/${encodeURIComponent(siteId)}/mail-service`,
        { method: "GET", secret: true, token },
        mailServiceOn,
      );
      return got.kind === "ok" && got.value;
    },
  };
}
