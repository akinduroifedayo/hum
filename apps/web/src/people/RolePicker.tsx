import { ROLE_SUMMARIES, type Role, roleName, type Site } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useId } from "react";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import { Field } from "../auth/Field.tsx";
import { peopleCopy } from "../people-copy.ts";
import { Icon } from "../shell/Icon.tsx";

export function SitePicker({
  value,
  sites,
  onPick,
}: {
  value: string;
  sites: readonly Pick<Site, "id" | "code" | "name">[];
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

// i18n-ignore: a role key, not words
const REQUESTER: Role = "Requester";

export function RolePicker({
  title,
  aside,
  type,
  name,
  roles,
  picked,
  notice,
  onPick,
  onRemove,
}: {
  title: string;
  aside: string;
  type: "checkbox" | "radio";
  name: string;
  /** What this place offers: `rolesOfferedAt` for a site, `COMPANY_ROLES` for the company. */
  roles: readonly Role[];
  picked: readonly Role[];
  /** The one line saying what the last pick cleared (#287); polite, so it is read without moving focus. */
  notice?: string | null;
  onPick: (role: Role) => void;
  onRemove?: () => void;
}) {
  const headId = useId();
  const text = (role: Role) => (
    <span className="add-role-text">
      <span className="add-role-name">{roleName(role)}</span>
      <span className="add-role-summary">{ROLE_SUMMARIES[role]}</span>
    </span>
  );
  const choice = (role: Role) =>
    type === "checkbox" ? (
      <div key={role} className="add-role">
        <Checkbox value={role}>{text(role)}</Checkbox>
      </div>
    ) : (
      <label key={role} className="add-role">
        <input
          type="radio"
          name={name}
          checked={picked.includes(role)}
          onChange={() => onPick(role)}
        />
        {text(role)}
      </label>
    );
  // Requester stands alone at its site, so it gets its own row above the
  // member roles (DESIGN.md › Requester in the role picker).
  const solo = type === "checkbox" && roles.includes(REQUESTER);
  const rows = (
    <>
      {solo ? <div className="add-roles-solo">{choice(REQUESTER)}</div> : null}
      <div className="add-roles-grid">
        {roles.filter((role) => !solo || role !== REQUESTER).map(choice)}
      </div>
    </>
  );
  const head = (
    <>
      <span id={`${headId}-title`} className="add-roles-title">
        {title}
      </span>
      <span id={`${headId}-aside`} className="add-roles-aside">
        {aside}
      </span>
    </>
  );
  if (type === "checkbox")
    return (
      <div className="add-roles">
        <div className="add-roles-head">{head}</div>
        <CheckboxGroup
          className="add-roles-group"
          aria-labelledby={`${headId}-title`}
          aria-describedby={`${headId}-aside`}
          name={name}
          value={[...picked]}
          onChange={(next) => {
            const role =
              next.find((r) => !picked.includes(r as Role)) ??
              picked.find((r) => !next.includes(r));
            if (role) onPick(role as Role);
          }}
        >
          {rows}
        </CheckboxGroup>
        <p className="add-roles-notice" role="status">
          {notice ?? ""}
        </p>
        {onRemove ? (
          <button type="button" className="add-remove" onClick={onRemove}>
            {peopleCopy.remove}
          </button>
        ) : null}
      </div>
    );
  return (
    <fieldset className="add-roles">
      <legend className="add-roles-head">{head}</legend>
      {rows}
      {onRemove ? (
        <button type="button" className="add-remove" onClick={onRemove}>
          {peopleCopy.remove}
        </button>
      ) : null}
    </fieldset>
  );
}
