import {
  type NotInvitedPerson,
  type Role,
  type RoleToggleNotice,
  rolesOfferedAt,
  roleToggleNotice,
  type Site,
  toggleSiteRole,
} from "@hum/session";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { Field, FieldError, SheetNote } from "../auth/Field.tsx";
import { authCopy } from "../auth-copy.ts";
import { firstName } from "../device.ts";
import { linkUrl } from "../links.ts";
import {
  allLinks,
  type InviteOutcome,
  inviteOutcome,
  splitByEmail,
  stillTicked,
  type Ticked,
} from "../not-invited-model.ts";
import type { PeopleApi, PeopleFailure } from "../people-api.ts";
import {
  notInvitedCopy,
  peopleCopy,
  personProblemMessage,
} from "../people-copy.ts";
import { failureEffect, offeredHere, shortDay } from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { CopyButton, copyText, LinkField } from "./CopyLink.tsx";
import { AccessPill, Avatar } from "./PersonPage.tsx";
import { RolePicker, SitePicker } from "./RolePicker.tsx";
import { useMailOn } from "./useMailOn.ts";

/** The person page of someone an import brought in: a note, then their invite. */
export function NotInvitedPage({
  person,
  site,
  organisation,
  online,
  api,
  onInvite,
  onEmail,
  onStale,
  onFailure,
}: {
  person: NotInvitedPerson;
  site: Site;
  organisation: string;
  online: boolean;
  api: Pick<PeopleApi, "saveImportedEmail">;
  onInvite: () => void;
  onEmail: (email: string) => void;
  /** Someone else changed them first; `gone` once they aren't waiting here. */
  onStale: (gone: boolean) => void;
  onFailure: (failure: PeopleFailure) => void;
}) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const saved = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const invite = useRef<HTMLButtonElement>(null);

  // Saving takes the field away, so focus goes on to what follows it.
  useEffect(() => {
    if (person.email === null || !saved.current) return;
    saved.current = false;
    invite.current?.focus();
  }, [person.email]);
  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const result = await api.saveImportedEmail(site.id, person.id, email);
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      saved.current = true;
      onEmail(result.value.email);
      return;
    }
    const failure = result.error;
    if (failure.error === "email_taken") {
      setError(
        failure.name
          ? notInvitedCopy.emailUsed(failure.name)
          : peopleCopy.emailTaken(organisation),
      );
      onStale(false);
    } else if (failure.error === "invalid")
      setError(personProblemMessage(failure.field, failure.problem));
    else if (failure.error === "not_found") onStale(true);
    else onFailure(failure);
  };

  return (
    <div className="person-page">
      <header className="person-head">
        <Avatar initials={person.initials} access={person.access} size="page" />
        <div className="person-head-text">
          <h1 className="hum-type-title-page person-name">{person.name}</h1>
          {person.email ? <p className="person-email">{person.email}</p> : null}
        </div>
        <AccessPill access={person.access} className="person-head-pill" />
      </header>
      <section className="invite-card">
        <Icon id="info" />
        <div>
          <h2 className="invite-card-title">{notInvitedCopy.notYet}</h2>
          <p className="invite-card-body">
            {notInvitedCopy.cameIn(
              person.import_number,
              shortDay(
                person.imported_at,
                new Date(),
                undefined,
                site.time_zone,
              ),
              firstName(person.name),
            )}
          </p>
          {!online ? null : person.email ? (
            <div className="invite-card-actions">
              <button
                ref={invite}
                type="button"
                className="hum-btn hum-btn--primary"
                onClick={onInvite}
              >
                {notInvitedCopy.invite}
              </button>
            </div>
          ) : (
            <form className="add-email" onSubmit={save} noValidate>
              <Field label={notInvitedCopy.addEmail} error={error}>
                {(control) => (
                  <input
                    {...control}
                    ref={input}
                    className="hum-input auth-input"
                    type="email"
                    autoComplete="off"
                    spellCheck={false}
                    readOnly={busy}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError(null);
                    }}
                  />
                )}
              </Field>
              <button
                type="submit"
                className="hum-btn hum-btn--primary"
                aria-busy={busy}
              >
                {busy ? (
                  <span className="hum-spinner" aria-hidden="true" />
                ) : null}
                {busy ? notInvitedCopy.saving : notInvitedCopy.save}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

/**
 * Invites one person or everyone ticked, at one site with one set of roles.
 * It keeps the people it opened with, so a list that reloads behind it never
 * drops a row that failed. Links live in this dialog alone.
 */
export function InviteDialog({
  people,
  site,
  sites,
  signInSites,
  online,
  api,
  onAnswered,
  onStale,
  onFailure,
  onClose,
}: {
  people: readonly NotInvitedPerson[];
  /** The site whose import brought them in, and the first one offered. */
  site: Site;
  /** Sites where the signed-in person may give roles. */
  sites: readonly Site[];
  signInSites: readonly string[];
  online: boolean;
  api: Pick<PeopleApi, "inviteImported" | "mailOn">;
  onAnswered: (ticked: Ticked) => void;
  /** What the site offers changed: read it again. */
  onStale: () => void;
  onFailure: (failure: PeopleFailure, siteName: string) => void;
  onClose: () => void;
}) {
  const [{ ready, missing }] = useState(() => splitByEmail(people));
  const [siteId, setSiteId] = useState(site.id);
  const [picked, setPicked] = useState<readonly Role[]>([]);
  const [cleared, setCleared] = useState<RoleToggleNotice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<
    "offline" | "no_answer" | "server_error" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<InviteOutcome | null>(null);
  const sending = useRef(false);
  const mailOn = useMailOn(api, siteId);

  const at = sites.find((s) => s.id === siteId) ?? site;
  const roles = offeredHere(signInSites, siteId, picked);

  const submit = async () => {
    if (sending.current) return;
    setCleared(null);
    if (roles.length === 0) {
      setError(personProblemMessage("roles", "no_role"));
      return;
    }
    setError(null);
    if (!online) {
      setNote("offline");
      return;
    }
    sending.current = true;
    setNote(null);
    setBusy(true);
    const result = await api.inviteImported(site.id, {
      site_id: siteId,
      roles,
      people: ready.map(({ id, email }) => ({ id, email })),
    });
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      const next = inviteOutcome(ready, result.value);
      setOutcome(next);
      onAnswered(stillTicked(next, missing));
      return;
    }
    if (result.error.error === "invalid") {
      setError(personProblemMessage(result.error.field, result.error.problem));
      onStale();
      return;
    }
    const effect = failureEffect(result.error);
    if (effect === "refused" || effect === "signed_out") {
      onClose();
      onFailure(result.error, at.name);
    } else setNote(effect === "no_connection" ? "no_answer" : "server_error");
  };

  const [only, ...others] = people;
  const emailing = outcome?.invited.filter((i) => i.emailing).length ?? 0;
  const invited = outcome?.invited.length ?? 0;
  if (outcome)
    return (
      <Modal
        width={640}
        className="invite-dialog"
        title={notInvitedCopy.invited(invited)}
        intro={
          invited === 0
            ? ""
            : emailing > 0
              ? `${notInvitedCopy.emailing(emailing)} ${notInvitedCopy.linksWork(invited)}`
              : notInvitedCopy.sendLinks(invited)
        }
        busy={false}
        onClose={onClose}
        onSubmit={onClose}
        note={null}
        body={
          <InviteResults
            outcome={outcome}
            missing={missing}
            copyFirst={emailing === 0}
          />
        }
        actions={
          <button
            type="submit"
            className={`hum-btn ${emailing > 0 || invited === 0 ? "hum-btn--primary" : "hum-btn--secondary"}`}
          >
            {peopleCopy.done}
          </button>
        }
      />
    );
  return (
    <Modal
      width={640}
      className="invite-dialog"
      title={
        only && others.length === 0
          ? notInvitedCopy.inviteOne(only.name)
          : notInvitedCopy.inviteSeveral
      }
      intro={ready.length > 0 ? peopleCopy.addIntro(mailOn) : ""}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready.length > 0) void submit();
      }}
      note={null}
      body={
        <>
          {missing.length > 0 ? (
            <p className="invite-dialog-missing">
              {notInvitedCopy.needEmail(missing.map((p) => p.name))}
            </p>
          ) : null}
          {note ? (
            <SheetNote
              tone="neutral"
              icon={note === "server_error" ? undefined : "wifi-off"}
              title={
                note === "server_error"
                  ? authCopy.serverErrorTitle
                  : peopleCopy.offlineTitle
              }
              body={
                note === "offline"
                  ? peopleCopy.offlineChange
                  : notInvitedCopy.unsure
              }
            />
          ) : null}
          {ready.length > 0 ? (
            <>
              <SitePicker
                value={siteId}
                sites={sites}
                busy={busy}
                onPick={(next) => {
                  setCleared(null);
                  setPicked(offeredHere(signInSites, next, roles));
                  setSiteId(next);
                }}
              />
              <div>
                <RolePicker
                  title={peopleCopy.rolesAt(at.name)}
                  aside={peopleCopy.siteRolesAside(
                    rolesOfferedAt(signInSites, siteId),
                  )}
                  pick="many"
                  name="invite-roles"
                  roles={rolesOfferedAt(signInSites, siteId)}
                  picked={roles}
                  notice={
                    cleared === "others_cleared"
                      ? peopleCopy.othersCleared(at.name)
                      : cleared === "requester_cleared"
                        ? peopleCopy.requesterCleared
                        : null
                  }
                  busy={busy}
                  onPick={(role) => {
                    setCleared(roleToggleNotice(roles, role));
                    setPicked(toggleSiteRole(roles, role));
                    setError(null);
                  }}
                />
                <FieldError id="invite-roles-error" text={error} />
              </div>
            </>
          ) : null}
        </>
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {peopleCopy.cancel}
          </button>
          {ready.length > 0 ? (
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={busy}
            >
              {busy ? (
                <span className="hum-spinner" aria-hidden="true" />
              ) : null}
              {busy
                ? notInvitedCopy.inviting
                : notInvitedCopy.invitePeople(ready.length)}
            </button>
          ) : null}
        </>
      }
    />
  );
}

/** What each person got: links shown once, and anyone it didn't reach. */
function InviteResults({
  outcome: { invited, already, failed },
  missing,
  copyFirst,
}: {
  outcome: InviteOutcome;
  missing: readonly NotInvitedPerson[];
  /** With mail off, copying is the next step. */
  copyFirst: boolean;
}) {
  const top = useRef<HTMLDivElement>(null);
  // Not on Done: a second Enter from the form would close the links away.
  useEffect(() => top.current?.focus(), []);
  // A browser that won't copy shows the link to copy by hand.
  const [byHand, setByHand] = useState<ReadonlySet<string>>(new Set());
  const { origin } = window.location;
  const copyFor = async (ids: readonly string[], text: string) => {
    const copied = await copyText(Promise.resolve(text));
    if (!copied) setByHand((was) => new Set([...was, ...ids]));
    return copied;
  };
  return (
    <div ref={top} className="invite-results" tabIndex={-1}>
      {missing.length > 0 ? (
        <p className="invite-dialog-missing">
          {notInvitedCopy.needEmail(missing.map((p) => p.name))}
        </p>
      ) : null}
      {failed.length > 0 ? (
        <section>
          <h3 className="invite-results-title">
            {notInvitedCopy.failedTitle(failed.length)}
          </h3>
          <ul>
            {failed.map(({ person, reason }) => (
              <li key={person.id}>
                <span className="invite-results-name">{person.name}</span>
                <span className="invite-results-reason">
                  {notInvitedCopy.reasons[reason]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {invited.length > 0 ? (
        <section>
          {invited.length > 1 ? (
            <CopyButton
              primary={copyFirst}
              label={notInvitedCopy.copyAll(invited.length)}
              onCopy={() =>
                copyFor(
                  invited.map((i) => i.person.id),
                  allLinks(origin, invited),
                )
              }
            />
          ) : null}
          <ul>
            {invited.map(({ person, link }) => {
              const url = linkUrl(origin, link);
              return (
                <li key={person.id}>
                  <span className="invite-results-name">{person.name}</span>
                  <CopyButton
                    primary={copyFirst && invited.length === 1}
                    label={peopleCopy.copyInviteLink}
                    name={notInvitedCopy.copyLinkFor(person.name)}
                    onCopy={() => copyFor([person.id], url)}
                  />
                  {byHand.has(person.id) ? <LinkField url={url} /> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {already.length > 0 ? (
        <section>
          <h3 className="invite-results-title">
            {notInvitedCopy.alreadyTitle(already.length)}
          </h3>
          <p className="invite-results-reason">{notInvitedCopy.alreadyBody}</p>
          <ul>
            {already.map((person) => (
              <li key={person.id}>
                <span className="invite-results-name">{person.name}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
