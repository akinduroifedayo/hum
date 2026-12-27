import {
  type AddPersonRequest,
  type ImportedInviteResult,
  type InviteImportedRequest,
  type NotInvitedPerson,
  type PeopleAndAgentsView,
  type PeopleError,
  type PersonDetail,
  type PersonWithLink,
  parseEmailing,
  parseImportedPeople,
  parseIssuedLink,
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

/** People & roles' own list: `not_invited` stays apart, so no picker reads it. */
export interface PeoplePageView extends PeopleAndAgentsView {
  not_invited: NotInvitedPerson[];
}

/** `name` only when the server lets this Admin know who holds the address. */
export type ImportedEmailFailure = api.Failure<
  | Exclude<PeopleError, { error: "email_taken" }>
  | { error: "email_taken"; name?: string }
>;

export interface PeopleApi {
  /** The site's people, imported people and outside agents (#571, #1483). */
  list(siteId: string): Promise<PeopleResult<PeoplePageView>>;
  /** Gives a Not invited person the email they came in without. */
  saveImportedEmail(
    siteId: string,
    id: string,
    email: string,
  ): Promise<
    | { ok: true; value: { email: string } }
    | { ok: false; error: ImportedEmailFailure }
  >;
  /**
   * Invites a selection once: `siteId` holds the import, the request names
   * the site and roles they get. Sending it again never invites anyone twice.
   */
  inviteImported(
    siteId: string,
    request: InviteImportedRequest,
  ): Promise<PeopleResult<ImportedInviteResult[]>>;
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function parseSavedEmail(body: unknown): { email: string } {
  if (!isRecord(body) || typeof body.email !== "string")
    throw new Error("the answer holds no email");
  return { email: body.email };
}

/** The route's own check, ahead of the people rules, says `role_refused`. */
const parseImportedError = (body: unknown): PeopleError | null =>
  isRecord(body) && body.error === "role_refused"
    ? { error: "not_allowed" }
    : parsePeopleError(body);

/** Each person has their own result, so `not_found` here is a site they can't open any more. */
const parseInviteError = (body: unknown): PeopleError | null => {
  const failure = parseImportedError(body);
  return failure?.error === "not_found" ? { error: "not_allowed" } : failure;
};

function parseImportedEmailError(body: unknown) {
  if (isRecord(body) && body.error === "email_taken")
    return {
      error: "email_taken" as const,
      ...(typeof body.name === "string" ? { name: body.name } : {}),
    };
  const other = parseImportedError(body);
  return other?.error === "email_taken" ? null : other;
}

function parseInviteResults(body: unknown): ImportedInviteResult[] {
  if (!isRecord(body) || !Array.isArray(body.results))
    throw new Error("results is not a list");
  return body.results.map((row: unknown) => {
    if (!isRecord(row) || typeof row.id !== "string")
      throw new Error("a result names no person");
    const { id, status } = row;
    switch (status) {
      case "invited":
        return {
          id,
          status,
          link: parseIssuedLink(row.link),
          emailing: parseEmailing(row.emailing),
        };
      case "already_invited":
      case "missing_email":
      case "changed":
      case "not_found":
      case "failed":
        return { id, status };
      default:
        throw new Error("a result has no known status");
    }
  });
}

export function createPeopleApi(
  fetchImpl: api.Fetch = api.humFetch,
): PeopleApi {
  const call = api.createCaller(
    api.readingAgentWrites(fetchImpl),
    parsePeopleError,
  );
  const callToInvite = api.createCaller(
    api.readingAgentWrites(fetchImpl),
    parseInviteError,
  );
  const callForEmail = api.createCaller(
    api.readingAgentWrites(fetchImpl),
    parseImportedEmailError,
  );
  const person = (id: string, action = "") =>
    `/api/people/${encodeURIComponent(id)}${action}`;
  const at = (siteId: string) => `?site=${encodeURIComponent(siteId)}`;
  return {
    list: (siteId) =>
      call(
        `/api/people${at(siteId)}&include=not_invited`,
        { method: "GET" },
        (body) => ({
          ...parsePeopleAndAgentsView(body),
          not_invited: parseImportedPeople(body),
        }),
      ),
    saveImportedEmail: (siteId, id, email) =>
      callForEmail(
        `/api/sites/${encodeURIComponent(siteId)}/people/${encodeURIComponent(id)}/email`,
        { method: "PUT", body: { email } },
        parseSavedEmail,
      ),
    inviteImported: (siteId, request) =>
      callToInvite(
        `/api/sites/${encodeURIComponent(siteId)}/people/invite`,
        { method: "POST", body: request },
        parseInviteResults,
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
