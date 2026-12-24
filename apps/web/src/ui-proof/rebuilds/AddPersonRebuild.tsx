import { t } from "@hum/i18n/web-ui";
import {
  COMPANY_ROLES,
  ROLE_SUMMARIES,
  type Role,
  type RoleToggleNotice,
  roleName,
  rolesOfferedAt,
  roleToggleNotice,
  type Site,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useReducer,
  useState,
} from "react";
import { Field } from "../../auth/Field.tsx";
import { firstName } from "../../device.ts";
import { peopleCopy, personProblemMessage } from "../../people-copy.ts";
import {
  type AddEvent,
  addFormReducer,
  openAddForm,
  requesterClearedBy,
  sitesLeft,
} from "../../people-model.ts";
import { Button } from "../../ui/button.tsx";
import { Checkbox, CheckboxGroup } from "../../ui/checkbox.tsx";
import { Input } from "../../ui/input.tsx";
import { Radio, RadioGroup } from "../../ui/radio.tsx";
import { Select } from "../../ui/select.tsx";
import { Skeleton } from "../../ui/skeleton.tsx";
import { Switch } from "../../ui/switch.tsx";
import { Size } from "../frame.tsx";

/**
 * `Add person` rebuilt on the copied parts (#881), beside today's form on the
 * proof page. Same words, same form model (`addFormReducer`), same layout:
 * the shipped `add-*` classes from `people/AddPerson.tsx` and `RolePicker`
 * (title and intro, the site tile, roles in two columns with dividers, the
 * aside on the roles' head line), with copied parts in the field places.
 * The proof sends nothing: a valid form shows the busy button for two
 * seconds, then starts again.
 *
 * `loading` is the form waiting for the site and role lists: still bars in
 * the field places (DESIGN.md › Empty, Loading, Error and Offline; the
 * design lead's #881 targets, section 6, until board 03 draws it).
 * `companyOpen` opens the company role, so its radios show (P2).
 * `ticked` starts the first site with those roles ticked, and `withSwitch`
 * adds an `Email me a copy` switch, on, above the footer: the stock pairs
 * show every on-state in context (P2, P4).
 * `choiceClassName` goes on the tick box and radio groups (P2's stock look).
 */
export function AddPersonRebuild({
  loading = false,
  ...props
}: Props & { loading?: boolean }) {
  const [round, setRound] = useState(0);
  if (loading) return <AddPersonLoading />;
  return (
    <AddPersonForm key={round} {...props} onSent={() => setRound(round + 1)} />
  );
}

interface Props {
  site: Site;
  sites: readonly Site[];
  signInSites: readonly string[];
  companyOpen?: boolean;
  ticked?: readonly Role[];
  withSwitch?: boolean;
  choiceClassName?: string;
}

function AddHead({ id }: { id?: string }) {
  return (
    <header className="add-head">
      <h1 id={id} className="hum-type-title-page">
        {peopleCopy.addPerson}
      </h1>
      <p className="hum-type-body add-intro">{peopleCopy.addIntro(false)}</p>
    </header>
  );
}

/** A field's place: its label bar over a control-height bar. */
function FieldBars() {
  return (
    <div className="proof-field-bars">
      <Skeleton shape="text" style={{ width: 96, height: 12 }} />
      <Skeleton style={{ height: "var(--height-input)" }} />
    </div>
  );
}

function AddPersonLoading() {
  return (
    <div className="add-person" role="status" aria-busy="true">
      <span className="proof-sr">{t("web-ui.rebuild.loading")}</span>
      <AddHead />
      <div className="add-fields">
        <div className="add-pair">
          <FieldBars />
          <FieldBars />
        </div>
        <div className="add-site">
          <div className="add-site-picker-row">
            <FieldBars />
          </div>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} shape="text" style={{ width: 160, height: 12 }} />
          ))}
        </div>
      </div>
      <div className="add-foot">
        <Skeleton style={{ width: 104, height: "var(--height-btn-primary)" }} />
      </div>
    </div>
  );
}

/**
 * `RolePicker`'s layout around a copied group: the head line (title, and
 * the aside on the right), Requester's own row, the two-column grid with its
 * dividers, then the notice line. `group` gets the head's ids to name it.
 */
function RolesBlock({
  title,
  aside,
  notice,
  group,
}: {
  title: string;
  aside: string;
  notice?: string | null;
  group: (ids: {
    "aria-labelledby": string;
    "aria-describedby": string;
  }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="add-roles">
      <div className="add-roles-head">
        <span id={`${id}-title`} className="add-roles-title">
          {title}
        </span>
        <span id={`${id}-aside`} className="add-roles-aside">
          {aside}
        </span>
      </div>
      {group({
        "aria-labelledby": `${id}-title`,
        "aria-describedby": `${id}-aside`,
      })}
      {notice === undefined ? null : (
        <p className="add-roles-notice" role="status">
          {notice ?? ""}
        </p>
      )}
    </div>
  );
}

/** A role's row: bold name over its summary, as `RolePicker` writes it. */
function RoleText({ role }: { role: Role }) {
  return (
    <span className="proof-role">
      <span className="hum-choice-name">{roleName(role)}</span>
      <span className="add-role-summary">{ROLE_SUMMARIES[role]}</span>
    </span>
  );
}

// i18n-ignore: a role key, not words
const REQUESTER: Role = "Requester";

function AddPersonForm({
  site,
  sites,
  signInSites,
  companyOpen = false,
  ticked = [],
  withSwitch = false,
  choiceClassName,
  onSent,
}: Props & { onSent: () => void }) {
  const titleId = useId();
  const [form, dispatch] = useReducer(addFormReducer, undefined, () => {
    let open = openAddForm(site.id, signInSites);
    if (companyOpen) open = addFormReducer(open, { type: "company_opened" });
    for (const role of ticked)
      open = addFormReducer(open, { type: "role_toggled", index: 0, role });
    return open;
  });
  const { values, status } = form;
  const problem = status.kind === "editing" ? status.problem : null;
  const busy = status.kind === "adding";
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(onSent, 2000);
    return () => clearTimeout(timer);
  }, [busy, onSent]);

  // The one line under a site's roles saying what the last pick cleared,
  // as today's form keeps it (#287).
  const [cleared, setCleared] = useState<{
    indexes: readonly number[];
    notice: RoleToggleNotice;
  } | null>(null);
  const change = (event: AddEvent) => {
    const notice =
      event.type === "role_toggled"
        ? roleToggleNotice(values.sites[event.index]?.roles ?? [], event.role)
        : null;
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

  const errorFor = (field: "name" | "email") =>
    problem?.field === field
      ? personProblemMessage(problem.field, problem.problem)
      : undefined;
  const rolesError =
    problem && (problem.field === "roles" || problem.field === "sites")
      ? personProblemMessage(problem.field, problem.problem, {
          name: firstName(values.name),
        })
      : undefined;
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? "";
  const noticeAt = (index: number, siteId: string) =>
    !cleared?.indexes.includes(index)
      ? null
      : cleared.notice === "others_cleared"
        ? peopleCopy.othersCleared(siteName(siteId))
        : peopleCopy.requesterCleared;
  const offeredAt = (siteId: string) =>
    rolesOfferedAt(signInSites, siteId, [], values.companyRole ?? null);
  const left = sitesLeft(sites, values);
  const nextSite = left[0];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setCleared(null);
    dispatch({ type: "submitted", online: true });
  };

  return (
    <form
      className="add-person"
      aria-labelledby={titleId}
      onSubmit={submit}
      noValidate
    >
      <AddHead id={titleId} />
      <div className={`add-fields${busy ? " is-busy" : ""}`}>
        <div className="add-pair">
          <Size as="field">
            <Input
              label={peopleCopy.fullName}
              autoComplete="off"
              isReadOnly={busy}
              value={values.name}
              onChange={(value) =>
                change({ type: "edited", field: "name", value })
              }
              isInvalid={Boolean(errorFor("name"))}
              errorMessage={errorFor("name")}
            />
          </Size>
          <Size as="field">
            <Input
              label={peopleCopy.email}
              type="email"
              autoComplete="off"
              isReadOnly={busy}
              value={values.email}
              onChange={(value) =>
                change({ type: "edited", field: "email", value })
              }
              isInvalid={Boolean(errorFor("email"))}
              errorMessage={errorFor("email")}
            />
          </Size>
        </div>

        {values.sites.map((row, index) => {
          const offered = offeredAt(row.site_id);
          const solo = offered.includes(REQUESTER);
          const tile = sites.find((s) => s.id === row.site_id);
          return (
            <div key={row.site_id} className="add-site">
              <div className="add-site-picker-row">
                <Size as="field">
                  <Field label={peopleCopy.site}>
                    {(control) => (
                      <div className="auth-input-wrap add-site-picker">
                        <Select
                          {...control}
                          className="proof-site-value"
                          value={row.site_id}
                          onChange={(event) =>
                            change({
                              type: "site_picked",
                              index,
                              siteId: event.target.value,
                            })
                          }
                        >
                          {sites
                            .filter(
                              (s) =>
                                s.id === row.site_id ||
                                left.some((l) => l.id === s.id),
                            )
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                        </Select>
                        <span className="site-tile is-strong" aria-hidden>
                          {tile?.code}
                        </span>
                      </div>
                    )}
                  </Field>
                </Size>
              </div>
              <RolesBlock
                title={peopleCopy.rolesAt(siteName(row.site_id))}
                aside={peopleCopy.siteRolesAside(offered)}
                notice={noticeAt(index, row.site_id)}
                group={(ids) => (
                  <CheckboxGroup
                    {...ids}
                    value={[...row.roles]}
                    onChange={(next) => {
                      const role =
                        next.find((r) => !row.roles.includes(r as Role)) ??
                        row.roles.find((r) => !next.includes(r));
                      if (role)
                        change({
                          type: "role_toggled",
                          index,
                          role: role as Role,
                        });
                    }}
                    className={choiceClassName}
                    isInvalid={Boolean(rolesError) && index === 0}
                    errorMessage={index === 0 ? rolesError : undefined}
                  >
                    <div className="hum-choices is-pair">
                      {solo ? (
                        <div className="add-role is-wide">
                          <Checkbox value={REQUESTER}>
                            <RoleText role={REQUESTER} />
                          </Checkbox>
                        </div>
                      ) : null}
                      {offered
                        .filter((role) => !solo || role !== REQUESTER)
                        .map((role) => (
                          <div key={role} className="add-role">
                            <Checkbox value={role}>
                              <RoleText role={role} />
                            </Checkbox>
                          </div>
                        ))}
                    </div>
                  </CheckboxGroup>
                )}
              />
              {index > 0 ? (
                <Button
                  variant="ghost"
                  size="small"
                  onPress={() => change({ type: "site_removed", index })}
                >
                  {peopleCopy.remove}
                </Button>
              ) : null}
            </div>
          );
        })}

        {values.companyRole !== undefined ? (
          <RolesBlock
            title={peopleCopy.companyRole}
            aside={peopleCopy.appliesEverywhere}
            group={(ids) => (
              <RadioGroup
                {...ids}
                className={choiceClassName}
                value={values.companyRole}
                onChange={(role) =>
                  change({ type: "company_picked", role: role as Role })
                }
              >
                <div className="hum-choices is-pair">
                  {COMPANY_ROLES.map((role) => (
                    <div key={role} className="add-role">
                      <Radio value={role}>
                        <RoleText role={role} />
                      </Radio>
                    </div>
                  ))}
                </div>
              </RadioGroup>
            )}
          />
        ) : null}

        {withSwitch ? (
          <Switch defaultSelected>{t("web-ui.picks.emailCopy")}</Switch>
        ) : null}

        <div className="add-more proof-add-more">
          {nextSite ? (
            <Button
              size="small"
              variant="ghost"
              leadingIcon="plus"
              onPress={() =>
                change({ type: "site_added", siteId: nextSite.id })
              }
            >
              {peopleCopy.giveAnotherSite}
            </Button>
          ) : null}
          {values.companyRole === undefined ? (
            <Button
              size="small"
              variant="ghost"
              leadingIcon="plus"
              onPress={() => change({ type: "company_opened" })}
            >
              {peopleCopy.giveCompanyRole}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="add-foot">
        <Size as="primary">
          <Button
            type="submit"
            isPending={busy}
            pendingLabel={peopleCopy.adding}
          >
            {peopleCopy.addPerson}
          </Button>
        </Size>
        <Size as="secondary">
          <Button variant="secondary" isDisabled={busy}>
            {peopleCopy.cancel}
          </Button>
        </Size>
        <span className="add-foot-help">
          {peopleCopy.addHelper(firstName(values.name), false)}
        </span>
      </div>
    </form>
  );
}
