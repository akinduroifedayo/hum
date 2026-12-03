import {
  ADD_FORM_ROLES,
  initials,
  type PersonWithLink,
  ROLE_SUMMARIES,
  type Role,
  type Site,
  type TakenPerson,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { type FormEvent, useEffect, useId, useReducer, useRef } from "react";
import { Field, SheetNote } from "../auth/Field.tsx";
import { authCopy } from "../auth-copy.ts";
import { firstName } from "../device.ts";
import { linkUrl } from "../links.ts";
import type { PeopleApi } from "../people-api.ts";
import { peopleCopy, personProblemMessage } from "../people-copy.ts";
import {
  type AddStatus,
  addFormReducer,
  addRequest,
  openAddForm,
  rolesSummary,
  shortDay,
  sitesLeft,
  started,
} from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { CopyButton, copyText, LinkField } from "./CopyLink.tsx";
import { AccessPill, Avatar } from "./PersonPage.tsx";

export type AddOutcome = Extract<
  AddStatus,
  { kind: "added" } | { kind: "restored" } | { kind: "failed" }
>;

function SitePicker({
  value,
  sites,
  onPick,
}: {
  value: string;
  sites: readonly Site[];
  onPick: (siteId: string) => void;
}) {
  const site = sites.find((s) => s.id === value);
  return (
    <Field label={peopleCopy.site}>
      {(control) => (
        <div className="auth-input-wrap auth-chevron add-site-picker">
          {site ? (
            <span className="site-tile is-strong" aria-hidden="true">
              {site.code}
            </span>
          ) : null}
          <select
            {...control}
            className="hum-input auth-input has-trailing"
            value={value}
            onChange={(e) => onPick(e.target.value)}
          >
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <Icon id="chevron-down" size={iconSize.compact} />
        </div>
      )}
    </Field>
  );
}

function RolePicker({
  title,
  aside,
  type,
  name,
  picked,
  onPick,
  onRemove,
}: {
  title: string;
  aside: string;
  type: "checkbox" | "radio";
  name: string;
  picked: readonly Role[];
  onPick: (role: Role) => void;
  onRemove?: () => void;
}) {
  return (
    <fieldset className="add-roles">
      <legend className="add-roles-head">
        <span className="add-roles-title">{title}</span>
        <span className="add-roles-aside">{aside}</span>
      </legend>
      <div className="add-roles-grid">
        {ADD_FORM_ROLES.map((role) => (
          <label key={role} className="add-role">
            <input
              type={type}
              name={name}
              checked={picked.includes(role)}
              onChange={() => onPick(role)}
            />
            <span>
              <span className="add-role-name">{role}</span>
              <span className="add-role-summary">{ROLE_SUMMARIES[role]}</span>
            </span>
          </label>
        ))}
      </div>
      {onRemove ? (
        <button type="button" className="add-remove" onClick={onRemove}>
          {peopleCopy.remove}
        </button>
      ) : null}
    </fieldset>
  );
}

function TakenCard({
  person,
  organisation,
  onOpen,
}: {
  person: TakenPerson;
  organisation: string;
  onOpen: () => void;
}) {
  const first = firstName(person.name);
  const ended = person.access === "ended";
  const roles = [
    ...new Set([
      ...person.sites.flatMap((s) => s.roles),
      ...(person.company_role ? [person.company_role] : []),
    ]),
  ];
  return (
    <section className="taken-card" aria-live="polite">
      <div className="taken-card-head">
        <Avatar initials={initials(person.name)} access={person.access} />
        <div>
          <p className="taken-card-title">
            {ended
              ? peopleCopy.takenTitle(person.name)
              : peopleCopy.alreadyHere(person.name)}
          </p>
          {ended && person.ended_at ? (
            <p className="taken-card-meta">
              {peopleCopy.takenEnded(
                roles.join(", ") || null,
                shortDay(person.ended_at, new Date()),
              )}
            </p>
          ) : null}
        </div>
      </div>
      {ended ? (
        <>
          <p className="taken-card-body">
            {peopleCopy.takenBody(organisation, first)}
          </p>
          <div className="taken-card-roles">
            <p>{peopleCopy.rolesHad(first)}</p>
            <ul>
              {person.sites.map((s) => (
                <li key={s.id}>
                  <span className="site-tile is-strong" aria-hidden="true">
                    {s.code}
                  </span>
                  {s.roles.map((r) => (
                    <span key={r} className="role-chip is-muted">
                      {r}
                    </span>
                  ))}
                </li>
              ))}
              {person.company_role ? (
                <li>
                  <span className="role-chip is-muted">
                    {person.company_role} · {peopleCopy.everySite}
                  </span>
                </li>
              ) : null}
            </ul>
          </div>
        </>
      ) : (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onOpen}
        >
          {peopleCopy.openPage(first)}
        </button>
      )}
    </section>
  );
}

/** 51-02 and 51-35 drawn for the web: name, email, roles at sites. */
export function AddPerson({
  site,
  sites,
  organisation,
  mayGiveCompanyRole,
  online,
  api,
  onDone,
  onOpen,
  onCancel,
}: {
  site: Site;
  /** Sites where the signed-in person may give roles. */
  sites: readonly Site[];
  organisation: string;
  mayGiveCompanyRole: boolean;
  online: boolean;
  api: PeopleApi;
  onDone: (outcome: AddOutcome) => void;
  onOpen: (personId: string) => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  const [form, dispatch] = useReducer(addFormReducer, site.id, openAddForm);
  const { values, status } = form;
  const editing = status.kind === "editing" ? status : null;
  const problem = editing?.problem ?? null;
  const taken = editing?.taken ?? null;
  const busy = status.kind === "adding" || status.kind === "restoring";

  useEffect(() => {
    if (
      status.kind === "added" ||
      status.kind === "restored" ||
      status.kind === "failed"
    )
      onDone(status);
  }, [status, onDone]);

  useEffect(() => {
    if (problem)
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], input')
        ?.focus();
  }, [problem]);

  const send = (event: Parameters<typeof addFormReducer>[1]) => {
    const next = addFormReducer(form, event);
    dispatch(event);
    const call = started(form, next);
    if (!call || sending.current) return;
    sending.current = true;
    if (call === "add")
      api.add(addRequest(next.values)).then((result) => {
        sending.current = false;
        dispatch({ type: "answered", result });
      });
    else if (next.status.kind === "restoring")
      api.restore(next.status.person.id).then((result) => {
        sending.current = false;
        dispatch({ type: "restore_answered", result });
      });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (taken?.person?.access === "ended")
      send({ type: "restore_started", online });
    else send({ type: "submitted", online });
  };

  const errorFor = (field: "name" | "email") => {
    if (problem?.field === field)
      return personProblemMessage(problem.field, problem.problem);
    if (field === "email" && taken && !taken.person)
      return peopleCopy.emailTaken(organisation);
    return null;
  };
  const rolesError =
    problem && (problem.field === "roles" || problem.field === "sites")
      ? personProblemMessage(problem.field, problem.problem)
      : null;
  const holder = taken?.person ?? null;
  const restoring = holder?.access === "ended";
  const left = sitesLeft(sites, values);
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? "";

  return (
    <form
      ref={formRef}
      className="add-person"
      aria-labelledby={titleId}
      onSubmit={submit}
      noValidate
    >
      <header className="add-head">
        <h1 id={titleId} className="hum-type-title-page">
          {peopleCopy.addPerson}
        </h1>
        <p className="hum-type-body add-intro">{peopleCopy.addIntro}</p>
      </header>
      {editing?.note === "no_connection" ? (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          title={peopleCopy.offlineTitle}
          body={peopleCopy.offlineChange}
        />
      ) : editing?.note === "server_error" ? (
        <SheetNote
          tone="neutral"
          title={authCopy.serverErrorTitle}
          body={authCopy.serverErrorBody}
        />
      ) : null}
      <div className={`add-fields${busy ? " is-busy" : ""}`}>
        <div className="add-pair">
          <Field label={peopleCopy.fullName} error={errorFor("name")}>
            {(control) => (
              <input
                {...control}
                className="hum-input auth-input"
                autoComplete="off"
                readOnly={busy}
                value={values.name}
                onChange={(e) =>
                  dispatch({
                    type: "edited",
                    field: "name",
                    value: e.target.value,
                  })
                }
              />
            )}
          </Field>
          <Field label={peopleCopy.email} error={errorFor("email")}>
            {(control) => (
              <input
                {...control}
                className="hum-input auth-input"
                type="email"
                autoComplete="off"
                spellCheck={false}
                readOnly={busy}
                value={values.email}
                onChange={(e) =>
                  dispatch({
                    type: "edited",
                    field: "email",
                    value: e.target.value,
                  })
                }
              />
            )}
          </Field>
        </div>

        {holder ? (
          <TakenCard
            person={holder}
            organisation={organisation}
            onOpen={() => onOpen(holder.id)}
          />
        ) : (
          <>
            {values.sites.map((row, index) => (
              <div key={row.site_id} className="add-site">
                <div className="add-site-picker-row">
                  <SitePicker
                    value={row.site_id}
                    sites={sites.filter(
                      (s) =>
                        s.id === row.site_id || left.some((l) => l.id === s.id),
                    )}
                    onPick={(siteId) =>
                      dispatch({ type: "site_picked", index, siteId })
                    }
                  />
                </div>
                <RolePicker
                  title={peopleCopy.rolesAt(siteName(row.site_id))}
                  aside={peopleCopy.pickOneOrMore}
                  type="checkbox"
                  name={`roles-${index}`}
                  picked={row.roles}
                  onPick={(role) =>
                    dispatch({ type: "role_toggled", index, role })
                  }
                  onRemove={
                    index === 0
                      ? undefined
                      : () => dispatch({ type: "site_removed", index })
                  }
                />
              </div>
            ))}
            {values.companyRole !== undefined ? (
              <RolePicker
                title={peopleCopy.companyRole}
                aside={peopleCopy.appliesEverywhere}
                type="radio"
                name="company-role"
                picked={values.companyRole ? [values.companyRole] : []}
                onPick={(role) => dispatch({ type: "company_picked", role })}
                onRemove={() => dispatch({ type: "company_removed" })}
              />
            ) : null}
            {rolesError ? (
              <p className="hum-field-error auth-error" role="alert">
                <span>
                  <Icon id="alert" size={iconSize.compact} />
                  {rolesError}
                </span>
              </p>
            ) : null}
            <div className="add-more">
              {left[0] ? (
                <button
                  type="button"
                  className="add-more-button"
                  onClick={() =>
                    left[0] &&
                    dispatch({ type: "site_added", siteId: left[0].id })
                  }
                >
                  <Icon id="plus" size={iconSize.compact} />
                  {peopleCopy.giveAnotherSite}
                </button>
              ) : null}
              {mayGiveCompanyRole && values.companyRole === undefined ? (
                <button
                  type="button"
                  className="add-more-button"
                  onClick={() => dispatch({ type: "company_opened" })}
                >
                  <Icon id="plus" size={iconSize.compact} />
                  {peopleCopy.giveCompanyRole}
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
      <div className="add-foot">
        {holder && !restoring ? null : (
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            aria-busy={busy}
          >
            {busy ? <span className="hum-spinner" aria-hidden="true" /> : null}
            {restoring && holder
              ? busy
                ? peopleCopy.restoring
                : peopleCopy.restoreThem(firstName(holder.name))
              : busy
                ? peopleCopy.adding
                : peopleCopy.addPerson}
          </button>
        )}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {peopleCopy.cancel}
        </button>
        {restoring && holder ? (
          <span className="add-foot-help">
            {peopleCopy.sameRoles(firstName(holder.name))}
          </span>
        ) : null}
      </div>
    </form>
  );
}

/** 51-03: the new person and their invite link to copy. */
export function PersonAdded({
  answer,
  onAddAnother,
  onOpen,
}: {
  answer: PersonWithLink;
  onAddAnother: () => void;
  onOpen: () => void;
}) {
  const { person, link } = answer;
  const first = firstName(person.name);
  const url = linkUrl(window.location.origin, link);
  const summary = rolesSummary(person);
  return (
    <div className="person-added">
      <header className="person-head">
        <Avatar initials={person.initials} access={person.access} size="page" />
        <div className="person-head-text">
          <h1 className="hum-type-title-page person-name">
            {peopleCopy.isAdded(person.name)}
          </h1>
          <p className="person-email">
            {summary ? `${summary} · ${person.email}` : person.email}
          </p>
        </div>
        <AccessPill access={person.access} />
      </header>
      <section className="link-card">
        <h2 className="link-card-title">{peopleCopy.sendInvite(first)}</h2>
        <p className="link-card-body">{peopleCopy.sendInviteBody(first)}</p>
        <div className="link-card-copy">
          <LinkField url={url} />
          <CopyButton
            primary
            label={peopleCopy.copyInviteLink}
            onCopy={() => copyText(Promise.resolve(url))}
          />
        </div>
        <p className="link-card-help">{peopleCopy.inviteHelp}</p>
      </section>
      <div className="person-added-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onAddAnother}
        >
          {peopleCopy.addAnother}
        </button>
        <button type="button" className="text-button" onClick={onOpen}>
          {peopleCopy.openPage(first)}
        </button>
      </div>
    </div>
  );
}
