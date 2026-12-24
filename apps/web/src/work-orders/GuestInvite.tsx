import {
  type GuestError,
  type GuestField,
  type GuestInvited,
  type GuestProblem,
  type InviteGuestRequest,
  inviteGuestProblem,
  type SiteGuest,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useState } from "react";
import { DateField } from "@/date-field.tsx";
import type { Result } from "../api-call.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { guestEmailingLine, guestInvitedNote } from "../guest-model.ts";
import { linkUrl } from "../links.ts";
import { CopyButton, copyText, LinkField } from "../people/CopyLink.tsx";
import { Icon } from "../shell/Icon.tsx";
import { workOrdersCopy as words } from "../work-orders-copy.ts";

export type InviteGuest = (
  request: InviteGuestRequest,
) => Promise<Result<GuestInvited, GuestError>>;

function problemText(problem: GuestProblem, field: GuestField): string {
  if (field === "name") return words.guestNameBlank;
  if (field === "email") return words.guestEmailBad;
  return problem === "date_passed"
    ? words.guestDatePassed
    : words.guestDateBlank;
}

/**
 * `Invite a contractor as a guest` where a Planner assigns work (#152,
 * #176): name, email and a required end date, then the invite link to copy.
 * The guest joins this work order's people at once. Online only: the
 * dialog is already.
 */
export function GuestInvite({
  invite,
  today,
  busy,
  onInvited,
}: {
  invite: InviteGuest;
  /** The site's today, the earliest end date. */
  today: string;
  busy: boolean;
  onInvited: (guest: SiteGuest) => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<InviteGuestRequest>({
    name: "",
    email: "",
    ends_on: "",
  });
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  // With the site's mail on, Hum emails the invite itself (#413).
  const [emailing, setEmailing] = useState<string | null>(null);
  const locked = busy || sending;
  const problem = inviteGuestProblem(form, today);
  const errorFor = (field: GuestField) =>
    tried && problem?.field === field
      ? problemText(problem.problem, field)
      : null;

  const send = async () => {
    if (sending) return;
    setTried(true);
    if (problem) return;
    setSending(true);
    const got = await invite(form);
    setSending(false);
    if (got.ok) {
      setLink(linkUrl(window.location.origin, got.value.link));
      setEmailing(guestEmailingLine(got.value));
      setNote(guestInvitedNote(got.value));
      onInvited(got.value.guest);
      return;
    }
    if (got.error.error === "email_taken" && got.error.guest) {
      setNote(words.guestAlready(got.error.guest.name));
      onInvited(got.error.guest);
      return;
    }
    setNote(
      got.error.error === "email_taken"
        ? words.guestEmailTaken
        : words.guestInviteRefused,
    );
  };

  if (!open)
    return (
      <div className="wo-guest-invite">
        <button
          type="button"
          className="wo-guest-invite-link"
          disabled={busy}
          onClick={() => setOpen(true)}
        >
          <Icon id="plus" size={iconSize.compact} />
          {words.inviteGuest}
        </button>
        <p className="at-help">{words.inviteGuestHelp}</p>
      </div>
    );
  return (
    <div className={`wo-guest-invite${locked ? " is-busy" : ""}`}>
      <p className="at-help">{words.inviteGuestHelp}</p>
      {link ? (
        <>
          {emailing ? <p className="at-help">{emailing}</p> : null}
          <LinkField url={link} />
          {/* Secondary: Save changes stays the dialog's one filled primary (#473). */}
          <CopyButton
            label={words.copyInviteLink}
            onCopy={() => copyText(Promise.resolve(link))}
          />
        </>
      ) : (
        <>
          <Row label={words.guestName} error={errorFor("name")}>
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                autoComplete="off"
                disabled={locked}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Row>
          <Row label={words.guestEmail} error={errorFor("email")}>
            {(control) => (
              <input
                {...control}
                type="email"
                className="hum-input at-input"
                autoComplete="off"
                disabled={locked}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            )}
          </Row>
          <Row
            label={words.guestEndsOn}
            help={words.guestEndsOnHelp}
            error={errorFor("ends_on")}
          >
            {(control) => (
              <DateField
                {...control}
                min={today}
                today={today}
                disabled={locked}
                value={form.ends_on}
                onChange={(e) => setForm({ ...form, ends_on: e.target.value })}
              />
            )}
          </Row>
          {/* Save changes stays the dialog's one filled button in every state (#477). */}
          <div className="wo-guest-invite-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              aria-busy={sending}
              disabled={locked}
              onClick={() => void send()}
            >
              {words.sendGuestInvite}
            </button>
            <button
              type="button"
              className="wo-guest-invite-link"
              disabled={sending}
              onClick={() => setOpen(false)}
            >
              {words.cancelGuestInvite}
            </button>
          </div>
        </>
      )}
      {note ? (
        <p className="at-help" role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}
