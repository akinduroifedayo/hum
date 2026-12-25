import {
  COMPANY_ROLES,
  initials,
  type PersonWithLink,
  type RoleToggleNotice,
  rolesOfferedAt,
  roleToggleNotice,
  type Site,
  type TakenPerson,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  type FormEvent,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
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
  linkStep,
  openAddForm,
  requesterClearedBy,
  rolesSummary,
  shortDay,
  sitesLeft,
  started,
} from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { CopyButton, copyText, LinkField } from "./CopyLink.tsx";
import { AccessPill, Avatar } from "./PersonPage.tsx";
import { RolePicker, SitePicker } from "./RolePicker.tsx";
import { useMailOn } from "./useMailOn.ts";

export type AddOutcome = Extract<
  AddStatus,
  { kind: "added" } | { kind: "restored" } | { kind: "failed" }
>;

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
    <section className="form-panel taken-card" aria-live="polite">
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
                  <span className="role-site" aria-hidden="true">
                    {s.code}
                  </span>
                  <span className="role-words">
                    {s.roles.map((r) => (
                      <span key={r}>{r}</span>
                    ))}
                  </span>
                </li>
              ))}
              {person.company_role ? (
                <li>
                  {person.company_role} · {peopleCopy.everySite}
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
  signInSites,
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
  /** The view's `sign_in_sites`: where Requester is offered (#287). */
  signInSites: readonly string[];
  online: boolean;
  api: PeopleApi;
  onDone: (outcome: AddOutcome) => void;
  onOpen: (personId: string) => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  const [form, dispatch] = useReducer(addFormReducer, undefined, () =>
    openAddForm(site.id, signInSites),
  );
  const { values, status } = form;
  const editing = status.kind === "editing" ? status : null;
  const problem = editing?.problem ?? null;
  const note = editing?.note ?? null;
  const taken = editing?.taken ?? null;
  const busy = status.kind === "adding" || status.kind === "restoring";
  const mailOn = useMailOn(api, site.id);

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

  // Add stands at the foot of a long form and the note at its head.
  useEffect(() => {
    if (note)
      formRef.current
        ?.querySelector(".auth-note")
        ?.scrollIntoView({ block: "center" });
  }, [note]);

  const send = (event: Parameters<typeof addFormReducer>[1]) => {
    const next = addFormReducer(form, event);
    dispatch(event);
    const call = started(form, next);
    if (!call || sending.current) return;
    sending.current = true;
    if (call === "add")
      api.add(addRequest(next.values), site.id).then((result) => {
        sending.current = false;
        dispatch({ type: "answered", result });
      });
    else if (next.status.kind === "restoring")
      api.restore(next.status.person.id, site.id).then((result) => {
        sending.current = false;
        dispatch({ type: "restore_answered", result });
      });
  };

  // The one line under a site's roles saying what the last pick cleared
  // (#287); it goes at the next change, submit or cancel.
  const [cleared, setCleared] = useState<{
    indexes: readonly number[];
    notice: RoleToggleNotice;
  } | null>(null);
  const change = (event: Parameters<typeof addFormReducer>[1]) => {
    const notice =
      event.type === "role_toggled"
        ? roleToggleNotice(values.sites[event.index]?.roles ?? [], event.role)
        : null;
    // A company-level role takes Requester away at every site (#287).
    const companyCleared =
      event.type === "company_picked" ? requesterClearedBy(values) : [];
    setCleared(
      notice && event.type === "role_toggled"
        ? { indexes: [event.index], notice }
        : companyCleared.length > 0
          ? { indexes: companyCleared, notice: "requester_cleared" }
          : null,
    );
    dispatch(event);
  };
  const noticeAt = (index: number, siteId: string) =>
    !cleared?.indexes.includes(index)
      ? null
      : cleared.notice === "others_cleared"
        ? peopleCopy.othersCleared(siteName(siteId))
        : peopleCopy.requesterCleared;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setCleared(null);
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
      ? personProblemMessage(problem.field, problem.problem, {
          name: firstName(values.name),
        })
      : null;
  const holder = taken?.person ?? null;
  const restoring = holder?.access === "ended";
  const left = sitesLeft(sites, values);
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? "";
  const offeredAt = (siteId: string) =>
    rolesOfferedAt(signInSites, siteId, [], values.companyRole ?? null);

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
        <p className="hum-type-body add-intro">{peopleCopy.addIntro(mailOn)}</p>
      </header>
      {note === "no_connection" ? (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          title={peopleCopy.offlineTitle}
          body={peopleCopy.offlineChange}
        />
      ) : note === "server_error" ? (
        <SheetNote
          tone="neutral"
          title={authCopy.serverErrorTitle}
          body={authCopy.serverErrorBody}
        />
      ) : null}
      <div className={`add-fields${busy ? " is-busy" : ""}`}>
        <div className="form-panel add-pair">
          <Field label={peopleCopy.fullName} error={errorFor("name")}>
            {(control) => (
              <input
                {...control}
                className="hum-input auth-input"
                autoComplete="off"
                readOnly={busy}
                value={values.name}
                onChange={(e) =>
                  change({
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
                  change({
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
          <div className="form-panel add-places">
            {values.sites.map((row, index) => (
              <div key={row.site_id} className="add-site">
                <div className="add-site-picker-row">
                  <SitePicker
                    value={row.site_id}
                    sites={sites.filter(
                      (s) =>
                        s.id === row.site_id || left.some((l) => l.id === s.id),
                    )}
                    busy={busy}
                    onPick={(siteId) =>
                      change({ type: "site_picked", index, siteId })
                    }
                  />
                </div>
                <RolePicker
                  title={peopleCopy.rolesAt(siteName(row.site_id))}
                  aside={peopleCopy.siteRolesAside(offeredAt(row.site_id))}
                  pick="many"
                  name={`roles-${index}`}
                  roles={offeredAt(row.site_id)}
                  picked={row.roles}
                  notice={noticeAt(index, row.site_id)}
                  busy={busy}
                  onPick={(role) =>
                    change({ type: "role_toggled", index, role })
                  }
                  onRemove={
                    index === 0
                      ? undefined
                      : () => change({ type: "site_removed", index })
                  }
                />
              </div>
            ))}
            {values.companyRole !== undefined ? (
              <RolePicker
                title={peopleCopy.companyRole}
                aside={peopleCopy.appliesEverywhere}
                pick="one"
                name="company-role"
                roles={COMPANY_ROLES}
                picked={values.companyRole ? [values.companyRole] : []}
                busy={busy}
                onPick={(role) => change({ type: "company_picked", role })}
                onRemove={() => change({ type: "company_removed" })}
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
                  className="hum-btn hum-btn--secondary"
                  disabled={busy}
                  onClick={() =>
                    left[0] &&
                    change({ type: "site_added", siteId: left[0].id })
                  }
                >
                  <Icon id="plus" size={iconSize.compact} />
                  {peopleCopy.giveAnotherSite}
                </button>
              ) : null}
              {mayGiveCompanyRole && values.companyRole === undefined ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy}
                  onClick={() => change({ type: "company_opened" })}
                >
                  <Icon id="plus" size={iconSize.compact} />
                  {peopleCopy.giveCompanyRole}
                </button>
              ) : null}
            </div>
          </div>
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
        ) : holder ? null : (
          <span className="add-foot-help">
            {peopleCopy.addHelper(firstName(values.name), mailOn)}
          </span>
        )}
      </div>
    </form>
  );
}

/**
 * 51-03: the new person and their invite link to copy. With the site's mail
 * on (#413), Hum is emailing it: Done first, copying second.
 */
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
  const step = linkStep(link, answer.emailing, first);
  const copy = (
    <CopyButton
      primary={step.primary === "copy"}
      label={step.copy}
      onCopy={() => copyText(Promise.resolve(url))}
    />
  );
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
      {step.primary === "done" ? (
        <>
          <section className="link-card">
            <p className="link-card-body">{step.emailing}</p>
            <LinkField url={url} />
            <p className="link-card-help">{step.help}</p>
          </section>
          <div className="person-added-actions">
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              onClick={onOpen}
            >
              {peopleCopy.done}
            </button>
            {copy}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onAddAnother}
            >
              {peopleCopy.addAnother}
            </button>
          </div>
        </>
      ) : (
        <>
          <section className="link-card">
            <h2 className="link-card-title">{step.title}</h2>
            <p className="link-card-body">{step.body}</p>
            <div className="link-card-copy">
              <LinkField url={url} />
              {copy}
            </div>
            <p className="link-card-help">{step.help}</p>
          </section>
          <div className="person-added-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onAddAnother}
            >
              {peopleCopy.addAnother}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onOpen}
            >
              {peopleCopy.openPage(first)}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
