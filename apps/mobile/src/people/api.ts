import {
  type AddPersonRequest,
  type PeopleError,
  type PeopleView,
  type PersonDetail,
  type PersonWithLink,
  parsePeopleError,
  parsePeopleView,
  parsePersonDetail,
  parsePersonWithLink,
  parseRoleChangeAnswer,
  type RoleChange,
  type RoleChangeAnswer,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type PeopleAnswer<T> = Answer<T, PeopleError>;

export interface PeopleApi {
  list(siteId: string): Promise<PeopleAnswer<PeopleView>>;
  detail(id: string): Promise<PeopleAnswer<PersonDetail>>;
  add(request: AddPersonRequest): Promise<PeopleAnswer<PersonWithLink>>;
  /** A new invite or reset link, cancelling the old one. */
  issueLink(id: string): Promise<PeopleAnswer<PersonWithLink>>;
  endAccess(id: string): Promise<PeopleAnswer<PersonDetail>>;
  unlock(id: string): Promise<PeopleAnswer<PersonDetail>>;
  restore(id: string, endsOn?: string): Promise<PeopleAnswer<PersonWithLink>>;
  /** One role assignment: the company role, or every role at one site. */
  changeRoles(
    id: string,
    change: RoleChange,
  ): Promise<PeopleAnswer<RoleChangeAnswer>>;
}

export function peopleApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): PeopleApi {
  const call = apiCaller(baseUrl, parsePeopleError, options);
  const person = (id: string, action = "") =>
    `/api/people/${encodeURIComponent(id)}${action}`;
  const post = <T>(
    path: string,
    parse: (body: unknown) => T,
    body: unknown = {},
  ) => call(path, { method: "POST", secret: true, token, body }, parse);
  return {
    list: (siteId) =>
      call(
        `/api/people?site=${encodeURIComponent(siteId)}`,
        { method: "GET", secret: true, token },
        parsePeopleView,
      ),
    detail: (id) =>
      call(person(id), { method: "GET", secret: true, token }, (body) =>
        parsePersonDetail(body),
      ),
    add: (request) => post("/api/people", parsePersonWithLink, request),
    issueLink: (id) => post(person(id, "/link"), parsePersonWithLink),
    endAccess: (id) =>
      post(person(id, "/end-access"), (body) => parsePersonDetail(body)),
    unlock: (id) =>
      post(person(id, "/unlock"), (body) => parsePersonDetail(body)),
    restore: (id, endsOn) =>
      post(
        person(id, "/restore"),
        parsePersonWithLink,
        endsOn ? { ends_on: endsOn } : {},
      ),
    changeRoles: (id, change) =>
      call(
        person(id, "/roles"),
        { method: "PATCH", secret: true, token, body: change },
        parseRoleChangeAnswer,
      ),
  };
}
