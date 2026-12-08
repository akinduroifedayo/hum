import { ROLE_SUMMARIES, type Role, roleName, type Site } from "@hum/session";
import { iconSize } from "@hum/tokens";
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
  const choice = (role: Role) => (
    <label key={role} className="add-role">
      <input
        type={type}
        name={name}
        checked={picked.includes(role)}
        onChange={() => onPick(role)}
      />
      <span>
        <span className="add-role-name">{roleName(role)}</span>
        <span className="add-role-summary">{ROLE_SUMMARIES[role]}</span>
      </span>
    </label>
  );
  // Requester stands alone at its site, so it gets its own row above the
  // member roles (DESIGN.md › Requester in the role picker).
  const solo = type === "checkbox" && roles.includes(REQUESTER);
  return (
    <fieldset className="add-roles">
      <legend className="add-roles-head">
        <span className="add-roles-title">{title}</span>
        <span className="add-roles-aside">{aside}</span>
      </legend>
      {solo ? <div className="add-roles-solo">{choice(REQUESTER)}</div> : null}
      <div className="add-roles-grid">
        {roles.filter((role) => !solo || role !== REQUESTER).map(choice)}
      </div>
      {type === "checkbox" ? (
        <p className="add-roles-notice" aria-live="polite">
          {notice ?? ""}
        </p>
      ) : null}
      {onRemove ? (
        <button type="button" className="add-remove" onClick={onRemove}>
          {peopleCopy.remove}
        </button>
      ) : null}
    </fieldset>
  );
}
