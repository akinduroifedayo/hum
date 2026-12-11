import { t } from "@hum/i18n/web-ui";
import {
  COMPANY_ROLES,
  ROLE_SUMMARIES,
  type Role,
  roleName,
  rolesOfferedAt,
  type Site,
} from "@hum/session";
import { type FormEvent, useEffect, useReducer, useState } from "react";
import { firstName } from "../../device.ts";
import { peopleCopy, personProblemMessage } from "../../people-copy.ts";
import { addFormReducer, openAddForm, sitesLeft } from "../../people-model.ts";
import { Button } from "../../ui/button.tsx";
import { Checkbox, CheckboxGroup } from "../../ui/checkbox.tsx";
import { Input } from "../../ui/input.tsx";
import { Radio, RadioGroup } from "../../ui/radio.tsx";
import { Select, SelectItem } from "../../ui/select.tsx";
import { Skeleton } from "../../ui/skeleton.tsx";
import { Size } from "../frame.tsx";

/**
 * `Add person` rebuilt on the copied parts (#881), beside today's form on the
 * proof page. Same words, same form model (`addFormReducer`), same order:
 * name and email, roles at each site, a company role, then the footer. The
 * proof sends nothing: a valid form shows the busy button for two seconds,
 * then starts again empty.
 *
 * `loading` is the form waiting for the site and role lists: still bars in
 * the field places (DESIGN.md › Empty, Loading, Error and Offline; the
 * design lead's #881 targets, section 6, until board 03 draws it).
 * `companyOpen` opens the company role, so its radios show (P2).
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
  choiceClassName?: string;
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
    <div className="proof-form" role="status" aria-busy="true">
      <span className="proof-sr">{t("web-ui.rebuild.loading")}</span>
      <div className="proof-form-pair">
        <FieldBars />
        <FieldBars />
      </div>
      <div className="proof-form-site">
        <FieldBars />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} shape="text" style={{ width: 160, height: 12 }} />
        ))}
      </div>
      <div className="proof-form-foot">
        <Skeleton style={{ width: 104, height: "var(--height-btn-primary)" }} />
      </div>
    </div>
  );
}

function AddPersonForm({
  site,
  sites,
  signInSites,
  companyOpen = false,
  choiceClassName,
  onSent,
}: Props & { onSent: () => void }) {
  const [form, dispatch] = useReducer(addFormReducer, undefined, () => {
    const open = openAddForm(site.id, signInSites);
    return companyOpen
      ? addFormReducer(open, { type: "company_opened" })
      : open;
  });
  const { values, status } = form;
  const problem = status.kind === "editing" ? status.problem : null;
  const busy = status.kind === "adding";
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(onSent, 2000);
    return () => clearTimeout(timer);
  }, [busy, onSent]);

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
  const offeredAt = (siteId: string) =>
    rolesOfferedAt(signInSites, siteId, [], values.companyRole ?? null);
  const left = sitesLeft(sites, values);
  const nextSite = left[0];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    dispatch({ type: "submitted", online: true });
  };

  return (
    <form className="proof-form" onSubmit={submit} noValidate>
      <div className="proof-form-pair">
        <Size as="field">
          <Input
            label={peopleCopy.fullName}
            autoComplete="off"
            isReadOnly={busy}
            value={values.name}
            onChange={(value) =>
              dispatch({ type: "edited", field: "name", value })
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
              dispatch({ type: "edited", field: "email", value })
            }
            isInvalid={Boolean(errorFor("email"))}
            errorMessage={errorFor("email")}
          />
        </Size>
      </div>

      {values.sites.map((row, index) => (
        <div key={row.site_id} className="proof-form-site">
          <Size as="field">
            <Select
              label={t("web-ui.rebuild.site")}
              selectedKey={row.site_id}
              onSelectionChange={(key) =>
                dispatch({ type: "site_picked", index, siteId: String(key) })
              }
            >
              {sites
                .filter(
                  (s) =>
                    s.id === row.site_id || left.some((l) => l.id === s.id),
                )
                .map((s) => (
                  <SelectItem key={s.id} id={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
            </Select>
          </Size>
          <CheckboxGroup
            label={peopleCopy.rolesAt(siteName(row.site_id))}
            hint={peopleCopy.siteRolesAside(offeredAt(row.site_id))}
            value={[...row.roles]}
            onChange={(next) => {
              const role =
                next.find((r) => !row.roles.includes(r as Role)) ??
                row.roles.find((r) => !next.includes(r));
              if (role)
                dispatch({ type: "role_toggled", index, role: role as Role });
            }}
            className={choiceClassName}
            isInvalid={Boolean(rolesError) && index === 0}
            errorMessage={index === 0 ? rolesError : undefined}
          >
            {offeredAt(row.site_id).map((role) => (
              <Checkbox key={role} value={role} hint={ROLE_SUMMARIES[role]}>
                {roleName(role)}
              </Checkbox>
            ))}
          </CheckboxGroup>
          {index > 0 ? (
            <Button
              variant="ghost"
              size="small"
              onPress={() => dispatch({ type: "site_removed", index })}
            >
              {t("web-ui.rebuild.removeSite")}
            </Button>
          ) : null}
        </div>
      ))}

      {values.companyRole !== undefined ? (
        <RadioGroup
          label={peopleCopy.companyRole}
          hint={peopleCopy.appliesEverywhere}
          className={choiceClassName}
          value={values.companyRole}
          onChange={(role) =>
            dispatch({ type: "company_picked", role: role as Role })
          }
        >
          {COMPANY_ROLES.map((role) => (
            <Radio key={role} value={role}>
              {roleName(role)}
            </Radio>
          ))}
        </RadioGroup>
      ) : null}

      <div className="proof-row">
        {nextSite ? (
          <Button
            variant="ghost"
            leadingIcon="plus"
            onPress={() =>
              dispatch({ type: "site_added", siteId: nextSite.id })
            }
          >
            {peopleCopy.giveAnotherSite}
          </Button>
        ) : null}
        {values.companyRole === undefined ? (
          <Button
            variant="ghost"
            leadingIcon="plus"
            onPress={() => dispatch({ type: "company_opened" })}
          >
            {peopleCopy.giveCompanyRole}
          </Button>
        ) : null}
      </div>

      <div className="proof-form-foot">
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
        <span className="proof-note">
          {peopleCopy.addHelper(firstName(values.name), false)}
        </span>
      </div>
    </form>
  );
}
