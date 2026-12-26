import {
  type AddPersonRequest,
  type PeopleAndAgentsView,
  type PeopleError,
  type PersonDetail,
  type PersonWithLink,
  parsePeopleAndAgentsView,
  parsePeopleError,
  parsePersonDetail,
  parsePersonWithLink,
  parseRoleChangeAnswer,
  type RoleChange,
  type RoleChangeAnswer,
} from "@hum/session";
import * as api from "./api-call.ts";

export type PeopleFailure = api.Failure<PeopleError>;

export type PeopleResult<T> = api.Result<T, PeopleError>;

export interface PeopleApi {
  /** The site's people, and the outside agents beside them (#571). */
  list(siteId: string): Promise<PeopleResult<PeopleAndAgentsView>>;
  detail(id: string): Promise<PeopleResult<PersonDetail>>;
  /**
   * Adding, a new link and a restore name the site the Admin is acting in,
   * so that site's mail service emails the link (#413).
   */
  add(
    request: AddPersonRequest,
    siteId: string,
  ): Promise<PeopleResult<PersonWithLink>>;
  /** A new invite or reset link; the old one stops working. */
  issueLink(id: string, siteId: string): Promise<PeopleResult<PersonWithLink>>;
  endAccess(id: string): Promise<PeopleResult<PersonDetail>>;
  unlock(id: string): Promise<PeopleResult<PersonDetail>>;
  /** A guest's restore carries a new end date (#176). */
  restore(
    id: string,
    siteId: string,
    endsOn?: string,
  ): Promise<PeopleResult<PersonWithLink>>;
  /** One role assignment: the company role, or every role at one site. */
  changeRoles(
    id: string,
    change: RoleChange,
  ): Promise<PeopleResult<RoleChangeAnswer>>;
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

export function createPeopleApi(
  fetchImpl: api.Fetch = api.humFetch,
): PeopleApi {
  const call = api.createCaller(
    api.readingAgentWrites(fetchImpl),
    parsePeopleError,
  );
  const person = (id: string, action = "") =>
    `/api/people/${encodeURIComponent(id)}${action}`;
  const at = (siteId: string) => `?site=${encodeURIComponent(siteId)}`;
  return {
    list: (siteId) =>
      call(
        `/api/people?site=${encodeURIComponent(siteId)}`,
        { method: "GET" },
        parsePeopleAndAgentsView,
      ),
    detail: (id) =>
      call(person(id), { method: "GET" }, (body) => parsePersonDetail(body)),
    add: (request, siteId) =>
      call(
        `/api/people${at(siteId)}`,
        { method: "POST", body: request },
        parsePersonWithLink,
      ),
    issueLink: (id, siteId) =>
      call(
        person(id, `/link${at(siteId)}`),
        { method: "POST" },
        parsePersonWithLink,
      ),
    endAccess: (id) =>
      call(person(id, "/end-access"), { method: "POST" }, (body) =>
        parsePersonDetail(body),
      ),
    unlock: (id) =>
      call(person(id, "/unlock"), { method: "POST" }, (body) =>
        parsePersonDetail(body),
      ),
    restore: (id, siteId, endsOn) =>
      call(
        person(id, `/restore${at(siteId)}`),
        endsOn === undefined
          ? { method: "POST" }
          : { method: "POST", body: { ends_on: endsOn } },
        parsePersonWithLink,
      ),
    changeRoles: (id, change) =>
      call(
        person(id, "/roles"),
        { method: "PATCH", body: change },
        parseRoleChangeAnswer,
      ),
    mailOn: async (siteId) => {
      const got = await call(
        `/api/sites/${encodeURIComponent(siteId)}/mail-service`,
        { method: "GET" },
        mailServiceOn,
      );
      return got.ok && got.value;
    },
  };
}
