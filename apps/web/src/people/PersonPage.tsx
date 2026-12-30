import { t } from "@hum/i18n/web";
import {
  COMPANY_ROLES,
  dayWithYear,
  mayMakeRoleEdit,
  openRoleEdit,
  type PersonDetail,
  type PersonProblem,
  type PersonWithLink,
  permissionMatches,
  type Role,
  type RoleChangeAnswer,
  type RoleEdit,
  type RoleToggleNotice,
  requesterSites,
  roleEditChange,
  roleEditProblem,
  roleName,
  rolesOfferedAt,
  roleToggleNotice,
  type Site,
  signInLockedUntil,
  siteClock,
  siteRolesReady,
  siteToday,
  stopGrantOffered,
  toggleSiteRole,
} from "@hum/session";
import { iconSize, peopleStyle } from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { DateField } from "@/date-field.tsx";
import { Switch } from "@/switch.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { firstName } from "../device.ts";
import { linkUrl } from "../links.ts";
import { type PersonOff, personOffText } from "../off-since-restore-model.ts";
import type { PeopleApi, PeopleFailure, PeopleResult } from "../people-api.ts";
import {
  peopleCopy,
  personProblemMessage,
  refusedAction,
} from "../people-copy.ts";
import {
  abilities,
  editAtSite,
  endAccessIntro,
  type LinkStep,
  type ListAccess,
  linkStep,
  openPersonPage,
  type PersonAction,
  personPageReducer,
  rolesThatEnd,
  shortDay,
  showsLinkStep,
} from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import { CopyButton, copyText, LinkField } from "./CopyLink.tsx";
import { RolePicker, SitePicker } from "./RolePicker.tsx";
import { useMailOn } from "./useMailOn.ts";

export function Avatar({
  initials,
  access,
  size = "row",
}: {
  initials: string;
  access: ListAccess;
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

export function AccessPill({
  access,
  className,
}: {
  access: ListAccess;
  className?: string;
}) {
  const icon = {
    active: "check-circle",
    invited: "person-plus",
    not_invited: "person-plus",
    ended: "lock",
  } as const;
  return (
    <Badge icon={icon[access]} className={className}>
      {peopleCopy.accessStates[access]}
    </Badge>
  );
}

/** Whoever the #51 role editor changes: a person, or an outside agent (#571). */
export type RoleHolder = Pick<
  PersonDetail,
  "id" | "name" | "company_role" | "sites" | "addable_sites" | "sign_in_sites"
>;

export function RoleChips({
  roles,
  muted,
  inherited = null,
}: {
  roles: readonly Role[];
  muted: boolean;
  /** Their company role: named on every site row, never edited there. */
  inherited?: Role | null;
}) {
  return (
    <span className={`role-words${muted ? " is-muted" : ""}`}>
      {roles.map((r) => (
        <span key={r}>{roleName(r)}</span>
      ))}
      {inherited ? (
        <span className="is-inherited">
          {peopleCopy.inherited(roleName(inherited))}
        </span>
      ) : null}
    </span>
  );
}

export function ChangeButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary site-role-change"
      aria-label={label}
      onClick={onClick}
    >
      {peopleCopy.changeRoles}
    </button>
  );
}

/** A refused role edit's message, naming the person and their Requester sites. */
function roleProblemMessage(person: RoleHolder, problem: PersonProblem) {
  const [site, ...others] = requesterSites(person);
  return personProblemMessage("roles", problem, {
    name: firstName(person.name),
    site: site?.name,
    others: others.length,
  });
}

/**
 * Why Save roles is off (#287): one mounted status line whose text changes,
 * so it is announced (DESIGN *Requester and a company-level role*).
 */
function RoleRefusal({ text }: { text: string | null }) {
  return (
    <p className="role-refusal" role="status">
      {text ? (
        <>
          <Icon id="info" size={iconSize.small} />
          <span>{text}</span>
        </>
      ) : null}
    </p>
  );
}

/** The #51 role picker, inline under the row it changes (51-02). */
export function RoleEditor({
  person,
  edit,
  busy,
  onEdit,
  onSave,
  onCancel,
}: {
  person: RoleHolder;
  edit: RoleEdit;
  busy: boolean;
  onEdit: (edit: RoleEdit) => void;
  onSave: (edit: RoleEdit) => void;
  onCancel: () => void;
}) {
  const stopsHelp = useId();
  // What the last pick cleared (#287); it goes at the next change or save.
  const [cleared, setCleared] = useState<RoleToggleNotice | null>(null);
  const saveEdit = (next: RoleEdit) => {
    setCleared(null);
    onSave(next);
  };
  // Requester at a site and a company-level role are never held together
  // (#287): the editor says so up front and doesn't save.
  const refused = roleEditProblem(person, roleEditChange(edit));
  // `off` says why Save roles can't be pressed; the refusal line above it
  // says so already when it is the reason.
  const actions = (off: string | null, canRemoveSiteRoles = false) => (
    <div className="role-editor-actions">
      <p className="role-editor-reason" role="status">
        {busy || refused ? "" : (off ?? "")}
      </p>
      {canRemoveSiteRoles ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary is-destructive-outline"
          disabled={busy}
          onClick={() =>
            edit.scope === "site" && saveEdit({ ...edit, roles: [] })
          }
        >
          {peopleCopy.removeSiteRoles}
        </button>
      ) : null}
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={busy}
        onClick={onCancel}
      >
        {peopleCopy.cancel}
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--primary"
        disabled={off !== null || refused !== null}
        aria-busy={busy}
        onClick={() => {
          if (!busy) saveEdit(edit);
        }}
      >
        {busy ? <span className="hum-spinner" aria-hidden="true" /> : null}
        {peopleCopy.saveRoles}
      </button>
    </div>
  );
  if (edit.scope === "company")
    return (
      <div className={`role-editor${busy ? " is-busy" : ""}`}>
        <RoleRefusal
          text={
            requesterSites(person).length > 0
              ? roleProblemMessage(person, "company_role_requester")
              : null
          }
        />
        <RolePicker
          title={peopleCopy.companyRole}
          aside={peopleCopy.companyRoleAside}
          pick="one"
          name={`company-role-${person.id}`}
          roles={COMPANY_ROLES}
          picked={edit.role ? [edit.role] : []}
          busy={busy}
          onPick={(role) => onEdit({ ...edit, role })}
          onRemove={
            edit.role ? () => onEdit({ ...edit, role: null }) : undefined
          }
        />
        {actions(edit.role === edit.from ? peopleCopy.nothingToSave : null)}
      </div>
    );
  const site =
    person.sites.find((s) => s.id === edit.site_id) ??
    person.addable_sites.find((s) => s.id === edit.site_id);
  if (!site) return null;
  const offered = rolesOfferedAt(
    person.sign_in_sites,
    site.id,
    edit.from,
    person.company_role,
  );
  // Requester isn't offered to someone with a company-level role; the note
  // says why while the editor is open, and a stale pick is refused too.
  const companyMember =
    person.company_role !== null &&
    person.sign_in_sites.includes(site.id) &&
    !offered.includes("Requester"); // i18n-ignore: a role key, not words
  return (
    <div className={`role-editor${busy ? " is-busy" : ""}`}>
      {edit.adding ? (
        <SitePicker
          value={edit.site_id}
          sites={person.addable_sites}
          busy={busy}
          onPick={(site_id) => {
            setCleared(null);
            onEdit(editAtSite(edit, site_id, person.sign_in_sites));
          }}
        />
      ) : null}
      <RolePicker
        title={peopleCopy.rolesAt(site.name)}
        aside={peopleCopy.siteRolesAside(offered)}
        pick="many"
        name={`roles-${person.id}-${site.id}`}
        roles={offered}
        picked={edit.roles}
        busy={busy}
        notice={
          cleared === "others_cleared"
            ? peopleCopy.othersCleared(site.name)
            : cleared === "requester_cleared"
              ? peopleCopy.requesterCleared
              : null
        }
        onPick={(role) => {
          setCleared(roleToggleNotice(edit.roles, role));
          onEdit({
            ...edit,
            roles: toggleSiteRole(edit.roles, role),
          });
        }}
      />
      {stopGrantOffered(edit.roles, person.company_role) ? (
        <div className="ai-row ai-switch-row">
          <span className="ai-row-text">
            <span className="ai-row-label">{t("web.stops.grant")}</span>
            <span className="ai-row-detail" id={stopsHelp}>
              {t("web.stops.grantHelp")}
            </span>
          </span>
          <div className="ai-lane">
            <Switch
              aria-label={t("web.stops.grant")}
              aria-describedby={stopsHelp}
              isSelected={edit.may_record_stops ?? false}
              isDisabled={busy}
              onChange={(may_record_stops) =>
                onEdit({ ...edit, may_record_stops })
              }
            />
          </div>
        </div>
      ) : null}
      {person.company_role && edit.from.length > 0 ? (
        <p className="person-note">{peopleCopy.companyRoleStillApplies}</p>
      ) : null}
      <RoleRefusal
        text={
          companyMember || refused === "requester_company_role"
            ? roleProblemMessage(person, "requester_company_role")
            : null
        }
      />
      {actions(
        siteRolesReady(person, edit)
          ? null
          : personProblemMessage("roles", "no_role"),
        edit.from.length > 0,
      )}
    </div>
  );
}

function RolesSection({
  person,
  online,
  editing,
  busy,
  onEdit,
  onSave,
  onCancel,
}: {
  person: PersonDetail;
  online: boolean;
  editing: RoleEdit | null;
  busy: boolean;
  onEdit: (edit: RoleEdit) => void;
  onSave: (edit: RoleEdit) => void;
  onCancel: () => void;
}) {
  const first = firstName(person.name);
  const ended = person.access === "ended";
  const aside = ended
    ? peopleCopy.restoredWithAccess
    : person.access === "invited"
      ? peopleCopy.getsAfterPassword(first)
      : peopleCopy.moreThanOne;
  const editor = editing ? (
    <RoleEditor
      person={person}
      edit={editing}
      busy={busy}
      onEdit={onEdit}
      onSave={onSave}
      onCancel={onCancel}
    />
  ) : null;
  const open = (edit: RoleEdit) => (online && !editing ? edit : null);
  const companyEdit = open(openRoleEdit(person, { scope: "company" }));
  const addEdit = person.addable_sites[0]
    ? open(
        openRoleEdit(person, {
          scope: "site",
          site_id: person.addable_sites[0].id,
        }),
      )
    : null;
  return (
    <>
      <section className="person-section">
        <div className="person-section-head">
          <h2 className="person-section-title">{peopleCopy.companyRole}</h2>
          <p className="person-section-aside">{peopleCopy.appliesEverywhere}</p>
        </div>
        <ul className="person-rows">
          <li className="site-role-row">
            <span className="role-site" aria-hidden="true">
              <Icon id="building" size={iconSize.small} />
            </span>
            <span className="site-role-name">
              {person.company_role
                ? roleName(person.company_role)
                : peopleCopy.noCompanyRole}
            </span>
            {companyEdit && mayMakeRoleEdit(person, companyEdit) ? (
              <ChangeButton
                label={peopleCopy.changeCompanyRole}
                onClick={() => onEdit(companyEdit)}
              />
            ) : null}
          </li>
        </ul>
        {editing?.scope === "company" ? editor : null}
      </section>
      <section className="person-section">
        <div className="person-section-head">
          <h2 className="person-section-title">
            {ended ? peopleCopy.rolesHad(first) : peopleCopy.rolesBySite}
          </h2>
          <p className="person-section-aside">{aside}</p>
        </div>
        <ul className="person-rows">
          {person.sites.map((s) => {
            const change = open(
              openRoleEdit(person, { scope: "site", site_id: s.id }),
            );
            return (
              <li key={s.id} className="site-role-row">
                <span className="role-site" aria-hidden="true">
                  {s.code}
                </span>
                <span className="site-role-name">{s.name}</span>
                <RoleChips
                  roles={s.roles}
                  muted={ended}
                  inherited={person.company_role}
                />
                {change && mayMakeRoleEdit(person, change) ? (
                  <ChangeButton
                    label={peopleCopy.changeRolesAt(s.name)}
                    onClick={() => onEdit(change)}
                  />
                ) : null}
                {editing?.scope === "site" &&
                !editing.adding &&
                editing.site_id === s.id
                  ? editor
                  : null}
              </li>
            );
          })}
        </ul>
        {editing?.scope === "site" && editing.adding ? editor : null}
        {addEdit && mayMakeRoleEdit(person, addEdit) ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary person-section-more"
            onClick={() => onEdit(addEdit)}
          >
            <Icon id="plus" size={iconSize.compact} />
            {peopleCopy.giveAnotherSite}
          </button>
        ) : null}
        {ended && person.may_act ? (
          <p className="person-note">
            {peopleCopy.changeAfterRestoring(first)}
          </p>
        ) : null}
        {!online && !ended && person.sites.some((s) => s.may_edit) ? (
          <p className="person-note">{peopleCopy.rolesOffline}</p>
        ) : null}
      </section>
    </>
  );
}

function CanDo({
  person,
  site,
  compact = false,
}: {
  person: PersonDetail;
  site: Site;
  compact?: boolean;
}) {
  const held = person.sites.find((s) => s.id === site.id);
  const roles = held?.roles ?? [];
  const [query, setQuery] = useState("");
  const { may, mayNot } = abilities(
    roles,
    person.company_role,
    held?.may_record_stops,
  );
  const shown = (labels: string[]) =>
    labels.filter((label) => permissionMatches(query, label));
  const allowed = shown(may);
  const denied = shown(mayNot);
  return (
    <section className="person-section">
      <div className="person-section-head">
        {compact ? null : (
          <h2 className="person-section-title">
            {peopleCopy.canDoAt(firstName(person.name), site.name)}
          </h2>
        )}
        <RecordSearch
          label={peopleCopy.findPermission}
          query={query}
          onChange={setQuery}
        />
      </div>
      {!allowed.length && !denied.length ? (
        <p className="person-note" role="status">
          {peopleCopy.noMatches(query)}
        </p>
      ) : (
        <div className="can-do">
          <details open>
            <summary>
              {peopleCopy.may} <span>{allowed.length}</span>
              <Icon id="chevron-down" size={15} />
            </summary>
            <ul aria-label={peopleCopy.may}>
              {allowed.map((label) => (
                <li key={label}>
                  <span className="can-do-mark is-may" aria-hidden="true">
                    <Icon id="check" size={iconSize.compact} />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
          </details>
          <details open>
            <summary>
              {peopleCopy.mayNot} <span>{denied.length}</span>
              <Icon id="chevron-down" size={15} />
            </summary>
            <ul aria-label={peopleCopy.mayNot}>
              {denied.map((label) => (
                <li key={label} className="is-not">
                  <span className="can-do-mark" aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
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
  return (
    <Modal
      width={480}
      className="end-confirm"
      title={peopleCopy.endTitle(person.name)}
      intro={endAccessIntro(person)}
      busy={busy}
      onClose={onKeep}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onEnd();
      }}
      note={null}
      body={
        <div className="end-confirm-roles">
          <p>{peopleCopy.rolesThatEnd}</p>
          <ul>
            {rolesThatEnd(person).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            // biome-ignore lint/a11y/noAutofocus: the dialog opens on the safe choice
            autoFocus
            onClick={onKeep}
          >
            {peopleCopy.keepAccess}
          </button>
          <button
            type="submit"
            className="hum-btn is-destructive"
            aria-busy={busy}
          >
            {busy ? <span className="hum-spinner" aria-hidden="true" /> : null}
            {peopleCopy.endAccess}
          </button>
        </>
      }
    />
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
  onRolesChanged,
  off = null,
  offDay = null,
  onSettled,
}: {
  id: string;
  /** A link just issued for this person by the add form, shown once. */
  issued: PersonWithLink | null;
  api: PeopleApi;
  site: Site;
  online: boolean;
  compact: boolean;
  notify: (message: string) => void;
  onFailure: (failure: PeopleFailure, action?: string) => void;
  onChanged: (person: PersonDetail) => void;
  /** A role change stood; null when the person is now out of sight. */
  onRolesChanged: (person: PersonDetail | null) => void;
  /** What a restore dropped and nobody has given them again (#1487). */
  off?: PersonOff;
  offDay?: string | null;
  /** A new invite link, or an end to their access, leaves nothing to settle. */
  onSettled?: () => void;
}) {
  const [page, dispatch] = useReducer(personPageReducer, null, () =>
    openPersonPage(id, issued),
  );
  const mailOn = useMailOn(api, site.id);
  const [linkShown, setLinkShown] = useState(issued !== null);
  /** Whether the link's card takes the place of the button that made it. */
  const tookButton = useRef(false);
  const sending = useRef(false);
  const detailRequest = useRef(0);
  // A guest's restore needs an end date still ahead (#176).
  const [guestEndsOn, setGuestEndsOn] = useState("");
  const endDateId = useId();

  const load = useCallback(() => {
    const request = ++detailRequest.current;
    return api.detail(id).then((result) => {
      if (request !== detailRequest.current) return null;
      dispatch({ type: "loaded", result });
      if (result.ok) return result.value;
      onFailure(result.error);
      return null;
    });
  }, [api, id, onFailure]);

  useEffect(() => {
    if (!issued) load();
  }, [issued, load]);
  // Settled somewhere else, such as by the person: what this page read is from
  // before that, and mustn't call someone who set a password invited.
  const settledHere = useRef(false);
  const lastOff = useRef(off);
  const [rejoined, setRejoined] = useState(false);
  if (lastOff.current === "password" && off === null && !rejoined)
    setRejoined(true);
  useEffect(() => {
    const was = lastOff.current;
    lastOff.current = off;
    if (was && !off && !settledHere.current)
      void load().then(() => setRejoined(false));
  }, [off, load]);

  const settle = useCallback(() => {
    settledHere.current = true;
    onSettled?.();
  }, [onSettled]);
  const answered = useCallback(
    (
      result: PeopleResult<PersonDetail | PersonWithLink | RoleChangeAnswer>,
      action: PersonAction,
    ) => {
      sending.current = false;
      dispatch({ type: "answered", result });
      if (result.ok) {
        detailRequest.current++;
        const value = result.value;
        if (
          action === "end" ||
          (action === "link" &&
            "link" in value &&
            value.link?.kind === "invite")
        )
          settle();
        if (action === "roles" && "person" in value && !("link" in value)) {
          if (value.person)
            notify(peopleCopy.rolesChanged(firstName(value.person.name)));
          onRolesChanged(value.person);
        } else
          onChanged("person" in value ? (value.person as PersonDetail) : value);
      } else {
        const failure = result.error;
        if (
          failure.error === "roles_changed" ||
          (failure.error === "invalid" &&
            (failure.problem === "requester_no_sign_in" ||
              failure.problem === "requester_company_role" ||
              failure.problem === "company_role_requester"))
        ) {
          // Sign-in may have been turned off at the site, or their roles
          // changed elsewhere, since the page loaded: reloading brings what
          // it offers up to date (#287).
          notify(
            failure.error !== "invalid"
              ? peopleCopy.staleRoles
              : page.kind === "ready"
                ? roleProblemMessage(page.person, failure.problem)
                : personProblemMessage(failure.field, failure.problem),
          );
          void load().then((person) => {
            if (person) onChanged(person);
          });
          return;
        } else {
          onFailure(
            result.error,
            action === "roles" ? refusedAction.roles : undefined,
          );
        }
        if (result.error.error !== "no_connection") load();
      }
    },
    [load, notify, onChanged, onFailure, onRolesChanged, page, settle],
  );

  const run = (action: Exclude<PersonAction, "roles">) => {
    if (page.kind !== "ready" || sending.current) return null;
    const next = personPageReducer(page, { type: "started", action });
    if (next === page) return null;
    sending.current = true;
    dispatch({ type: "started", action });
    const call: Promise<PeopleResult<PersonDetail | PersonWithLink>> =
      action === "link"
        ? api.issueLink(id, site.id)
        : action === "end"
          ? api.endAccess(id)
          : action === "unlock"
            ? api.unlock(id)
            : api.restore(
                id,
                site.id,
                page.person.guest ? guestEndsOn : undefined,
              );
    return call.then((result) => {
      answered(result, action);
      return result;
    });
  };

  const saveRoles = (edit: RoleEdit) => {
    if (page.kind !== "ready" || sending.current) return;
    const next = personPageReducer(page, { type: "started", action: "roles" });
    if (next === page) return;
    const change = roleEditChange(edit);
    sending.current = true;
    dispatch({ type: "started", action: "roles" });
    api.changeRoles(id, change).then((result) => answered(result, "roles"));
  };

  const shownLock = page.kind === "ready" ? page.person.locked_until : null;
  useLockExpiry(shownLock);

  if (page.kind === "loading") return <PersonSkeleton />;
  if (page.kind === "failed") return null;

  const { person, link, emailing, busy } = page;
  const first = firstName(person.name);
  const now = new Date();
  const today = siteToday(now, site.time_zone);
  // The row's help says why Restore is off until then.
  const needsEndDate = Boolean(
    person.guest && (guestEndsOn === "" || guestEndsOn < today),
  );
  const mayAct = online && person.may_act;
  const locked = signInLockedUntil(person, now);
  const url = link ? linkUrl(window.location.origin, link) : null;
  const linkOff =
    off === "link" && offDay !== null ? personOffText("link", offDay) : null;
  const hadPassword = off === "password" || rejoined;
  const noPassword =
    off === "password" ? personOffText("password", offDay ?? "") : null;

  const copyNewLink = async () => {
    const call = run("link");
    if (!call) return false;
    // One made in place of a link a restore dropped shows here, and stays.
    if (off === "link") {
      tookButton.current = true;
      void call.then(({ ok }) => setLinkShown(ok));
    }
    const copied = await copyText(
      call.then((result) =>
        result.ok && "person" in result.value
          ? linkUrl(window.location.origin, result.value.link)
          : Promise.reject(new Error("no link")),
      ),
    );
    const result = await call;
    setLinkShown(
      result.ok &&
        "person" in result.value &&
        (off === "link" || showsLinkStep(copied, result.value.emailing)),
    );
    return copied;
  };

  return (
    <div className="person-page">
      <header className="person-head">
        <Avatar
          initials={person.initials}
          access={hadPassword ? "active" : person.access}
          size="page"
        />
        <div className="person-head-text">
          <h1 className="hum-type-title-page person-name">{person.name}</h1>
          <p className="person-email">{person.email}</p>
        </div>
        {person.guest ? (
          <Badge className="person-head-pill">{peopleCopy.guestBadge}</Badge>
        ) : null}
        {noPassword ? (
          <Badge icon="lock" className="person-head-pill">
            {noPassword}
          </Badge>
        ) : (
          <AccessPill
            access={rejoined ? "active" : person.access}
            className="person-head-pill"
          />
        )}

        <SectionMenu scope=".person-page" headings="h2.person-section-title" />
      </header>

      {person.guest ? (
        <section className="person-section">
          <p className="person-note">
            {peopleCopy.guestAt(person.guest.site.name)}
          </p>
          {person.access !== "ended" ? (
            <p className="person-note">
              {peopleCopy.guestEndsOn(dayWithYear(person.guest.ends_on))}
            </p>
          ) : null}
          <p className="person-note">{peopleCopy.guestNoRoles}</p>
        </section>
      ) : null}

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
        <LinkCard
          step={linkStep(link, emailing, first)}
          url={url}
          takeFocus={tookButton.current}
          onDone={() => setLinkShown(false)}
        />
      ) : null}

      {linkOff && !linkShown ? (
        <section className="invite-card">
          <Icon id="clock" />
          <div>
            <h2 className="invite-card-title">{linkOff}</h2>
            {mayAct ? (
              <>
                <p className="invite-card-body">
                  {peopleCopy.inviteExpiredBody(first)}
                </p>
                <div className="invite-card-actions">
                  <CopyButton
                    primary
                    busy={busy === "link"}
                    label={t("web.offSinceRestore.makeLink")}
                    onCopy={copyNewLink}
                  />
                  <span className="invite-card-help">
                    {peopleCopy.newInviteHelp}
                  </span>
                </div>
              </>
            ) : null}
          </div>
        </section>
      ) : person.access === "invited" &&
        !hadPassword &&
        person.link &&
        mayAct &&
        !linkShown ? (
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
              {person.guest
                ? peopleCopy.guestEndedTitle(shortDay(person.ended.at, now))
                : peopleCopy.accessEndedOn(shortDay(person.ended.at, now))}
            </h2>
            <p className="ended-card-body">
              {person.guest?.ended_reason
                ? peopleCopy.guestEndedReason[person.guest.ended_reason]
                : person.ended.by_name
                  ? peopleCopy.endedBy(person.ended.by_name, first)
                  : peopleCopy.endedStays(first)}
            </p>
          </div>
        </section>
      ) : null}

      {person.guest ? null : (
        <RolesSection
          person={person}
          online={online}
          editing={page.editing}
          busy={busy === "roles"}
          onEdit={(edit) =>
            dispatch({
              type: page.editing ? "edit_changed" : "edit_opened",
              edit,
            })
          }
          onSave={saveRoles}
          onCancel={() => dispatch({ type: "edit_closed" })}
        />
      )}

      {person.access === "active" && !person.guest ? (
        compact ? (
          <details className="permission-lookup">
            <summary>
              <span>
                {peopleCopy.canDoAt(firstName(person.name), site.name)}
              </span>
              <Icon id="chevron-down" size={iconSize.small} />
            </summary>
            <CanDo person={person} site={site} compact />
          </details>
        ) : (
          <CanDo person={person} site={site} />
        )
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
              {person.access === "active" || hadPassword ? (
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
                  help={
                    person.guest
                      ? peopleCopy.guestNewEndDateHelp
                      : peopleCopy.restoreHelp(first, mailOn)
                  }
                >
                  {person.guest ? (
                    <div className="person-guest-date">
                      <label className="hum-label" htmlFor={endDateId}>
                        {peopleCopy.guestNewEndDate}
                      </label>
                      <DateField
                        id={endDateId}
                        min={today}
                        today={today}
                        disabled={busy === "restore"}
                        value={guestEndsOn}
                        onChange={(e) => setGuestEndsOn(e.target.value)}
                      />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="hum-btn hum-btn--primary"
                    disabled={needsEndDate}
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
                    person.access === "invited" && !hadPassword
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
        <span className="hum-skeleton is-avatar" />
        <div className="person-head-text">
          <span
            className="hum-skeleton"
            style={peopleStyle.web.skeleton.title}
          />
          <span
            className="hum-skeleton"
            style={peopleStyle.web.skeleton.subtitle}
          />
        </div>
      </div>
      <div className="person-section">
        <span
          className="hum-skeleton"
          style={peopleStyle.web.skeleton.section}
        />
        <div className="person-rows">
          {peopleStyle.web.skeleton.roles.map((w) => (
            <div key={w} className="site-role-row">
              <span className="hum-skeleton is-tile" />
              <span className="hum-skeleton" style={{ width: w }} />
            </div>
          ))}
        </div>
      </div>
      <div className="person-section">
        {peopleStyle.web.skeleton.actions.map((w) => (
          <span key={w} className="hum-skeleton" style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}

/**
 * A link made on the person page. Mail off: copy it and send it yourself.
 * Mail on (#413): Hum is emailing it, so Done comes first and copying is the
 * secondary.
 */
function LinkCard({
  step,
  url,
  takeFocus,
  onDone,
}: {
  step: LinkStep;
  url: string;
  takeFocus: boolean;
  onDone: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (takeFocus) card.current?.querySelector<HTMLElement>("button")?.focus();
  }, [takeFocus]);
  const copy = (
    <CopyButton
      primary={step.primary === "copy"}
      label={step.copy}
      onCopy={() => copyText(Promise.resolve(url))}
    />
  );
  if (step.primary === "copy")
    return (
      <section ref={card} className="link-card">
        <h2 className="link-card-title">{step.title}</h2>
        <p className="link-card-body">{step.body}</p>
        <div className="link-card-copy">
          <LinkField url={url} />
          {copy}
        </div>
        <p className="link-card-help">{step.help}</p>
      </section>
    );
  return (
    <section ref={card} className="link-card">
      <p className="link-card-body">{step.emailing}</p>
      <LinkField url={url} />
      <p className="link-card-help">{step.help}</p>
      <div className="link-card-actions">
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          onClick={onDone}
        >
          {peopleCopy.done}
        </button>
        {copy}
      </div>
    </section>
  );
}
