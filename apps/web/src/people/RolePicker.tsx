import { ROLE_SUMMARIES, type Role, roleName, type Site } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useId } from "react";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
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
  pick,
  name,
  roles,
  picked,
  notice,
  onPick,
  onRemove,
}: {
  title: string;
  aside: string;
  /** Tick boxes for a site's roles, or one radio choice for the company role. */
  pick: "many" | "one";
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
  const choice = (role: Role) => (
    <div key={role} className="add-role">
      {pick === "many" ? (
        <Checkbox value={role}>{text(role)}</Checkbox>
      ) : (
        <Radio value={role}>{text(role)}</Radio>
      )}
    </div>
  );
  // Requester stands alone at its site, so it gets its own row above the
  // member roles (DESIGN.md › Requester in the role picker).
  const solo = pick === "many" && roles.includes(REQUESTER);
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
  const remove = onRemove ? (
    <button type="button" className="add-remove" onClick={onRemove}>
      {peopleCopy.remove}
    </button>
  ) : null;
  if (pick === "many")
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
        {remove}
      </div>
    );
  // The company role: one pick, named by the title and its aside together,
  // as its legend named it.
  return (
    <div className="add-roles">
      <div className="add-roles-head">{head}</div>
      <RadioGroup
        className="add-roles-group"
        aria-labelledby={`${headId}-title ${headId}-aside`}
        name={name}
        value={picked[0] ?? null}
        onChange={(role) => onPick(role as Role)}
      >
        {rows}
      </RadioGroup>
      {remove}
    </div>
  );
}
