import {
  type GuestError,
  type GuestInvited,
  type InviteGuestRequest,
  inviteGuestProblem,
  parseGuestError,
  parseGuestInvited,
  type SiteGuest,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { linkUrl } from "../people/model.ts";
import { workOrderCopy as words } from "./copy.ts";

/**
 * Inviting a contractor guest from Assign people on the phone (#152, #176):
 * a Planner, Supervisor, Manager or Admin, online only. The guest is ticked
 * as another person on the work, and the invite link goes out through the
 * share sheet.
 */
export type GuestInviteOutcome =
  | {
      kind: "invited";
      guest: SiteGuest;
      url: string;
      note: string;
      /** With the site's mail on (#413), the line saying Hum is emailing it. */
      emailing: string | null;
    }
  /** The email is a guest of this site already: tick them instead. */
  | { kind: "existing"; guest: SiteGuest; note: string }
  | { kind: "problem"; note: string };

export function inviteGuestApi(
  server: string,
  token: string,
  options: ApiOptions = {},
): (
  siteId: string,
  request: InviteGuestRequest,
) => Promise<Answer<GuestInvited, GuestError>> {
  const call = apiCaller(server, parseGuestError, options);
  return (siteId, request) =>
    call(
      `/api/sites/${encodeURIComponent(siteId)}/guests`,
      { method: "POST", secret: true, token, body: request },
      parseGuestInvited,
    );
}

/** The first thing wrong with the form, judged on the site's today, in words. */
export function guestFormProblem(
  request: InviteGuestRequest,
  today: string,
): string | null {
  const problem = inviteGuestProblem(request, today);
  if (!problem) return null;
  if (problem.field === "name") return words.guestNameBlank;
  if (problem.field === "email") return words.guestEmailBad;
  return problem.problem === "date_passed"
    ? words.guestDatePassed
    : problem.problem === "bad_date"
      ? words.guestDateBad
      : words.guestDateBlank;
}

export function guestInviteOutcome(
  server: string,
  answer: Answer<GuestInvited, GuestError>,
): GuestInviteOutcome {
  if (answer.kind === "ok")
    return {
      kind: "invited",
      guest: answer.value.guest,
      url: linkUrl(server, answer.value.link),
      // With mail on Hum emails the link, so the note doesn't ask for it (#759).
      note: answer.value.emailing
        ? words.guestInvitedMailOn(answer.value.guest.name)
        : words.guestInvited(answer.value.guest.name),
      emailing: answer.value.emailing
        ? words.guestEmailing(answer.value.emailing.to)
        : null,
    };
  if (answer.kind === "unreachable")
    return { kind: "problem", note: words.guestInviteOffline };
  const error = answer.error;
  if (error.error === "email_taken")
    return error.guest
      ? {
          kind: "existing",
          guest: error.guest,
          note: words.guestAlready(error.guest.name),
        }
      : { kind: "problem", note: words.guestEmailTaken };
  if (error.error === "invalid")
    return {
      kind: "problem",
      note:
        error.field === "ends_on" && error.problem === "date_passed"
          ? words.guestDatePassed
          : words.guestInviteRefused,
    };
  return { kind: "problem", note: words.guestInviteRefused };
}
