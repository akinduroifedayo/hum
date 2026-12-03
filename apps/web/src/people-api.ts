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
} from "@hum/session";
import * as api from "./api-call.ts";

export type PeopleFailure = api.Failure<PeopleError>;

export type PeopleResult<T> = api.Result<T, PeopleError>;

export interface PeopleApi {
  list(siteId: string): Promise<PeopleResult<PeopleView>>;
  detail(id: string): Promise<PeopleResult<PersonDetail>>;
  add(request: AddPersonRequest): Promise<PeopleResult<PersonWithLink>>;
  /** A new invite or reset link; the old one stops working. */
  issueLink(id: string): Promise<PeopleResult<PersonWithLink>>;
  endAccess(id: string): Promise<PeopleResult<PersonDetail>>;
  unlock(id: string): Promise<PeopleResult<PersonDetail>>;
  restore(id: string): Promise<PeopleResult<PersonWithLink>>;
}

export function createPeopleApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): PeopleApi {
  const call = api.createCaller(fetchImpl, parsePeopleError);
  const person = (id: string, action = "") =>
    `/api/people/${encodeURIComponent(id)}${action}`;
  return {
    list: (siteId) =>
      call(
        `/api/people?site=${encodeURIComponent(siteId)}`,
        { method: "GET" },
        parsePeopleView,
      ),
    detail: (id) =>
      call(person(id), { method: "GET" }, (body) => parsePersonDetail(body)),
    add: (request) =>
      call(
        "/api/people",
        { method: "POST", body: request },
        parsePersonWithLink,
      ),
    issueLink: (id) =>
      call(person(id, "/link"), { method: "POST" }, parsePersonWithLink),
    endAccess: (id) =>
      call(person(id, "/end-access"), { method: "POST" }, (body) =>
        parsePersonDetail(body),
      ),
    unlock: (id) =>
      call(person(id, "/unlock"), { method: "POST" }, (body) =>
        parsePersonDetail(body),
      ),
    restore: (id) =>
      call(person(id, "/restore"), { method: "POST" }, parsePersonWithLink),
  };
}
