import {
  type PersonDetail,
  type PersonWithLink,
  type Role,
  type Site,
  signInLockedUntil,
  siteClock,
} from "@hum/session";
import { iconSize, peopleStyle } from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { firstName } from "../device.ts";
import { linkUrl } from "../links.ts";
import type { PeopleApi, PeopleFailure, PeopleResult } from "../people-api.ts";
import { peopleCopy } from "../people-copy.ts";
import {
  abilities,
  openPersonPage,
  type PersonAction,
  personPageReducer,
  rolesThatEnd,
  shortDay,
} from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { CopyButton, copyText, LinkField } from "./CopyLink.tsx";

export function Avatar({
  initials,
  access,
  size = "row",
}: {
  initials: string;
  access: PersonDetail["access"];
  size?: "row" | "page";
}) {
  return (
    <span
      className={`person-avatar is-${size} is-${access}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function AccessPill({ access }: { access: PersonDetail["access"] }) {
  return <span className="access-pill">{peopleCopy.accessStates[access]}</span>;
}

function RoleChips({
  roles,
  muted,
}: {
  roles: readonly Role[];
  muted: boolean;
}) {
  return (
    <span className="role-chips">
      {roles.map((r) => (
        <span key={r} className={`role-chip${muted ? " is-muted" : ""}`}>
          {r}
        </span>
      ))}
    </span>
  );
}

function RolesSection({
  person,
  openSiteId,
}: {
  person: PersonDetail;
  openSiteId: string;
}) {
  const first = firstName(person.name);
  const ended = person.access === "ended";
  const aside = ended
    ? peopleCopy.restoredWithAccess
    : person.access === "invited"
      ? peopleCopy.getsAfterPassword(first)
      : peopleCopy.moreThanOne;
  return (
    <section className="person-section">
      <div className="person-section-head">
        <h2 className="person-section-title">
          {ended ? peopleCopy.rolesHad(first) : peopleCopy.rolesBySite}
        </h2>
        <p className="person-section-aside">{aside}</p>
      </div>
      <ul className="person-rows">
        {person.sites.map((s) => (
          <li key={s.id} className="site-role-row">
            <span
              className={`site-tile${s.id === openSiteId ? " is-strong" : ""}`}
              aria-hidden="true"
            >
              {s.code}
            </span>
            <span className="site-role-name">{s.name}</span>
            <RoleChips roles={s.roles} muted={ended} />
          </li>
        ))}
        <li className="site-role-row">
          <span className="site-tile is-company" aria-hidden="true">
            <Icon id="building" size={iconSize.compact} />
          </span>
          <span className="site-role-name">
            {peopleCopy.companyRole}
            <span className="site-role-help">
              {peopleCopy.appliesEverywhere}
            </span>
          </span>
          {person.company_role ? (
            <RoleChips roles={[person.company_role]} muted={ended} />
          ) : (
            <span className="site-role-none">{peopleCopy.none}</span>
          )}
        </li>
      </ul>
      {ended && person.may_act ? (
        <p className="person-note">{peopleCopy.changeAfterRestoring(first)}</p>
      ) : null}
    </section>
  );
}

function CanDo({ person, site }: { person: PersonDetail; site: Site }) {
  const roles = person.sites.find((s) => s.id === site.id)?.roles ?? [];
  const { may, mayNot } = abilities(roles, person.company_role);
  return (
    <section className="person-section">
      <div className="person-section-head">
        <h2 className="person-section-title">
          {peopleCopy.canDoAt(firstName(person.name), site.name)}
        </h2>
      </div>
      <div className="can-do">
        <ul aria-label={peopleCopy.may}>
          {may.map((label) => (
            <li key={label}>
              <span className="can-do-mark is-may" aria-hidden="true">
                <Icon id="check" size={iconSize.compact} />
              </span>
              {label}
            </li>
          ))}
        </ul>
        <ul aria-label={peopleCopy.mayNot}>
          {mayNot.map((label) => (
            <li key={label} className="is-not">
              <span className="can-do-mark" aria-hidden="true" />
              {label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function EndConfirm({
  person,
  busy,
  onEnd,
  onKeep,
}: {
  person: PersonDetail;
  busy: boolean;
  onEnd: () => void;
  onKeep: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    keepRef.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      className="end-confirm"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onKeep();
      }}
    >
      <h2 id={titleId} className="end-confirm-title">
        {peopleCopy.endTitle(person.name)}
      </h2>
      <p className="hum-type-body end-confirm-body">
        {peopleCopy.endBody(firstName(person.name))}
      </p>
      <div className="end-confirm-roles">
        <p>{peopleCopy.rolesThatEnd}</p>
        <ul>
          {rolesThatEnd(person).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <div className="end-confirm-actions">
        <button
          ref={keepRef}
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onKeep}
        >
          {peopleCopy.keepAccess}
        </button>
        <button
          type="button"
          className="hum-btn is-destructive"
          aria-busy={busy}
          onClick={() => {
            if (!busy) onEnd();
          }}
        >
          {busy ? <span className="hum-spinner" aria-hidden="true" /> : null}
          {peopleCopy.endAccess}
        </button>
      </div>
    </dialog>
  );
}

function LockCard({
  person,
  until,
  timeZone,
  mayUnlock,
  busy,
  onUnlock,
}: {
  person: PersonDetail;
  until: string;
  timeZone: string;
  mayUnlock: boolean;
  busy: boolean;
  onUnlock: () => void;
}) {
  const time = siteClock(until, timeZone);
  return (
    <section className="lock-card">
      <Icon id="lock" />
      <div>
        <h2 className="lock-card-title">{peopleCopy.lockedUntil(time)}</h2>
        <p className="lock-card-body">{peopleCopy.lockedBody(time)}</p>
        {person.may_act ? null : (
          <p className="lock-card-body">
            {peopleCopy.unlockSooner(firstName(person.name))}
          </p>
        )}
      </div>
      {mayUnlock ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary lock-card-action"
          aria-busy={busy}
          disabled={busy}
          onClick={onUnlock}
        >
          {busy ? <span className="hum-spinner" aria-hidden="true" /> : null}
          {peopleCopy.unlockNow}
        </button>
      ) : null}
    </section>
  );
}

export function useLockExpiry(until: string | null) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(rerender, Date.parse(until) - Date.now() + 1);
    return () => clearTimeout(timer);
  }, [until]);
}

function AccessRow({
  title,
  help,
  children,
}: {
  title: string;
  help: string;
  children?: ReactNode;
}) {
  return (
    <li className="access-row">
      <div>
        <p className="access-row-title">{title}</p>
        <p className="access-row-help">{help}</p>
      </div>
      {children}
    </li>
  );
}

/**
 * The person page: header, invite card, roles, what they can do, and
 * sign-in and access (51-01, 51-05, 51-08, 51-09, 51-10, and 51-34 drawn
 * for the web).
 */
export function PersonPage({
  id,
  issued,
  api,
  site,
  online,
  compact,
  notify,
  onFailure,
  onChanged,
}: {
  id: string;
  /** A link just issued for this person by the add form, shown once. */
  issued: PersonWithLink | null;
  api: PeopleApi;
  site: Site;
  online: boolean;
  compact: boolean;
  notify: (message: string) => void;
  onFailure: (failure: PeopleFailure) => void;
  onChanged: (person: PersonDetail) => void;
}) {
  const [page, dispatch] = useReducer(personPageReducer, null, () =>
    openPersonPage(id, issued),
  );
  const [linkShown, setLinkShown] = useState(issued !== null);
  const sending = useRef(false);
  const detailRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++detailRequest.current;
    api.detail(id).then((result) => {
      if (request !== detailRequest.current) return;
      dispatch({ type: "loaded", result });
      if (!result.ok) onFailure(result.error);
    });
  }, [api, id, onFailure]);

  useEffect(() => {
    if (!issued) load();
  }, [issued, load]);

  const answered = useCallback(
    (result: PeopleResult<PersonDetail | PersonWithLink>) => {
      sending.current = false;
      dispatch({ type: "answered", result });
      if (result.ok) {
        detailRequest.current++;
        onChanged(
          "person" in result.value ? result.value.person : result.value,
        );
      } else {
        onFailure(result.error);
        if (result.error.error !== "no_connection") load();
      }
      return result;
    },
    [load, onChanged, onFailure],
  );

  const run = (action: PersonAction) => {
    if (page.kind !== "ready" || sending.current) return null;
    const next = personPageReducer(page, { type: "started", action });
    if (next === page) return null;
    sending.current = true;
    dispatch({ type: "started", action });
    const call =
      action === "link"
        ? api.issueLink(id)
        : action === "end"
          ? api.endAccess(id)
          : action === "unlock"
            ? api.unlock(id)
            : api.restore(id);
    return call.then(answered);
  };

  const shownLock = page.kind === "ready" ? page.person.locked_until : null;
  useLockExpiry(shownLock);

  if (page.kind === "loading") return <PersonSkeleton />;
  if (page.kind === "failed") return null;

  const { person, link, busy } = page;
  const first = firstName(person.name);
  const now = new Date();
  const mayAct = online && person.may_act;
  const locked = signInLockedUntil(person, now);
  const url = link ? linkUrl(window.location.origin, link) : null;

  const copyNewLink = async () => {
    const call = run("link");
    if (!call) return false;
    const copied = await copyText(
      call.then((result) =>
        result.ok && "person" in result.value
          ? linkUrl(window.location.origin, result.value.link)
          : Promise.reject(new Error("no link")),
      ),
    );
    const result = await call;
    setLinkShown(result.ok && !copied);
    return copied;
  };

  return (
    <div className="person-page">
      <header className="person-head">
        <Avatar initials={person.initials} access={person.access} size="page" />
        <div className="person-head-text">
          <h1 className="hum-type-title-page person-name">{person.name}</h1>
          <p className="person-email">{person.email}</p>
        </div>
        <AccessPill access={person.access} />
      </header>

      {locked ? (
        <LockCard
          person={person}
          until={locked}
          timeZone={site.time_zone}
          mayUnlock={mayAct}
          busy={busy === "unlock"}
          onUnlock={() => {
            run("unlock")?.then((result) => {
              if (result.ok) notify(peopleCopy.canSignInAgain(first));
            });
          }}
        />
      ) : null}
      {locked && !person.may_act ? (
        <p className="person-note">{peopleCopy.onlyAdminForAll(first)}</p>
      ) : null}

      {url && linkShown && link && mayAct ? (
        <section className="link-card">
          <h2 className="link-card-title">
            {link.kind === "invite"
              ? peopleCopy.sendInvite(first)
              : peopleCopy.sendReset(first)}
          </h2>
          <p className="link-card-body">
            {link.kind === "invite"
              ? peopleCopy.sendInviteBody(first)
              : peopleCopy.sendResetBody(first)}
          </p>
          <div className="link-card-copy">
            <LinkField url={url} />
            <CopyButton
              primary
              label={
                link.kind === "invite"
                  ? peopleCopy.copyInviteLink
                  : peopleCopy.copyResetLink
              }
              onCopy={() => copyText(Promise.resolve(url))}
            />
          </div>
          <p className="link-card-help">
            {link.kind === "invite"
              ? peopleCopy.inviteHelp
              : peopleCopy.resetHelp}
          </p>
        </section>
      ) : null}

      {person.access === "invited" && person.link && mayAct && !linkShown ? (
        <section className="invite-card">
          <Icon id="clock" />
          <div>
            <h2 className="invite-card-title">
              {person.link.expired
                ? peopleCopy.inviteExpiredTitle(
                    first,
                    shortDay(person.link.expires_at, now),
                  )
                : peopleCopy.inviteLiveTitle(
                    first,
                    shortDay(person.link.expires_at, now),
                  )}
            </h2>
            <p className="invite-card-body">
              {person.link.expired
                ? peopleCopy.inviteExpiredBody(first)
                : peopleCopy.inviteLiveBody(first)}
            </p>
            <div className="invite-card-actions">
              <CopyButton
                primary={person.link.expired}
                busy={busy === "link"}
                label={peopleCopy.copyNewInviteLink}
                onCopy={copyNewLink}
              />
              <span className="invite-card-help">
                {peopleCopy.newInviteHelp}
              </span>
            </div>
          </div>
        </section>
      ) : null}

      {person.access === "ended" && person.ended ? (
        <section className="ended-card">
          <Icon id="ban" />
          <div>
            <h2 className="ended-card-title">
              {peopleCopy.accessEndedOn(shortDay(person.ended.at, now))}
            </h2>
            <p className="ended-card-body">
              {person.ended.by_name
                ? peopleCopy.endedBy(person.ended.by_name, first)
                : peopleCopy.endedStays(first)}
            </p>
          </div>
        </section>
      ) : null}

      <RolesSection person={person} openSiteId={site.id} />

      {person.access === "active" && !compact ? (
        <CanDo person={person} site={site} />
      ) : null}

      {person.may_act ? (
        <section className="person-section">
          <div className="person-section-head">
            <h2 className="person-section-title">
              {peopleCopy.signInAndAccess}
            </h2>
          </div>
          {!online ? (
            <p className="person-note">
              {locked ? peopleCopy.lockedOffline : peopleCopy.accessOffline}
            </p>
          ) : (
            <ul className="person-rows">
              {person.access === "active" ? (
                <AccessRow
                  title={peopleCopy.forgottenPassword}
                  help={peopleCopy.forgottenHelp(first)}
                >
                  <CopyButton
                    busy={busy === "link"}
                    label={peopleCopy.copyResetLink}
                    onCopy={copyNewLink}
                  />
                </AccessRow>
              ) : null}
              {person.access === "ended" ? (
                <AccessRow
                  title={peopleCopy.restoreAccess}
                  help={peopleCopy.restoreHelp(first)}
                >
                  <button
                    type="button"
                    className="hum-btn hum-btn--primary"
                    aria-busy={busy === "restore"}
                    onClick={() => {
                      run("restore")?.then((result) => {
                        if (result.ok) setLinkShown(true);
                      });
                    }}
                  >
                    {busy === "restore" ? (
                      <span className="hum-spinner" aria-hidden="true" />
                    ) : null}
                    {peopleCopy.restoreAccess}
                  </button>
                </AccessRow>
              ) : null}
              {person.may_end && person.access !== "ended" ? (
                <AccessRow
                  title={peopleCopy.endAccess}
                  help={
                    person.access === "invited"
                      ? peopleCopy.endInvitedHelp(first)
                      : peopleCopy.endActiveHelp(first)
                  }
                >
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary is-destructive-outline"
                    onClick={() => dispatch({ type: "confirm_opened" })}
                  >
                    {peopleCopy.endAccess}
                  </button>
                </AccessRow>
              ) : null}
            </ul>
          )}
        </section>
      ) : null}

      {page.confirming && online ? (
        <EndConfirm
          person={person}
          busy={busy === "end"}
          onEnd={() => {
            run("end")?.then(() => setLinkShown(false));
          }}
          onKeep={() => dispatch({ type: "confirm_closed" })}
        />
      ) : null}
    </div>
  );
}

export function PersonSkeleton() {
  return (
    <div className="person-page" aria-hidden="true">
      <div className="person-head">
        <span className="skeleton is-avatar" />
        <div className="person-head-text">
          <span className="skeleton" style={peopleStyle.web.skeleton.title} />
          <span
            className="skeleton"
            style={peopleStyle.web.skeleton.subtitle}
          />
        </div>
      </div>
      <div className="person-section">
        <span className="skeleton" style={peopleStyle.web.skeleton.section} />
        <div className="person-rows">
          {peopleStyle.web.skeleton.roles.map((w) => (
            <div key={w} className="site-role-row">
              <span className="skeleton is-tile" />
              <span className="skeleton" style={{ width: w }} />
            </div>
          ))}
        </div>
      </div>
      <div className="person-section">
        {peopleStyle.web.skeleton.actions.map((w) => (
          <span key={w} className="skeleton" style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}
