import {
  grant,
  permissionGroups,
  permissions,
  roleMatrixQualifier,
  roles,
  roleMatrixCopy as words,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useState } from "react";
import { peopleCopy } from "../people-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";

export function RolesMatrix() {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const groups = permissionGroups(query);
  return (
    <section className="people-role-matrix" aria-label={words.title}>
      <div className="person-section-head">
        <h1 className="hum-type-title-page">{words.title}</h1>
        <RecordSearch
          label={peopleCopy.findPermission}
          query={query}
          onChange={(value) => {
            setQuery(value);
            setCollapsed([]);
          }}
        />
      </div>
      <p>{words.description}</p>
      {groups.length === 0 ? (
        <p role="status">{peopleCopy.noMatches(query)}</p>
      ) : (
        <section className="people-role-matrix-scroll" aria-label={words.roles}>
          <table aria-label={words.title}>
            <thead>
              <tr>
                <th scope="col">{words.action}</th>
                {roles.map((role) => (
                  <th scope="col" key={role}>
                    {role}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map(({ name, actions }) => (
              <tbody key={name}>
                <tr>
                  <th scope="rowgroup" colSpan={roles.length + 1}>
                    <button
                      type="button"
                      aria-expanded={!collapsed.includes(name)}
                      onClick={() =>
                        setCollapsed((closed) =>
                          closed.includes(name)
                            ? closed.filter((item) => item !== name)
                            : [...closed, name],
                        )
                      }
                    >
                      <Icon
                        id={
                          collapsed.includes(name)
                            ? "chevron-right"
                            : "chevron-down"
                        }
                        size={iconSize.compact}
                      />
                      {name}
                      <span>{actions.length}</span>
                    </button>
                  </th>
                </tr>
                {!collapsed.includes(name) &&
                  actions.map((action) => {
                    const qualifier = roleMatrixQualifier(action);
                    return (
                      <tr key={action}>
                        <th scope="row">
                          {permissions[action].specLabel}
                          {qualifier ? <small>{qualifier}</small> : null}
                        </th>
                        {roles.map((role) => {
                          const value = grant(role, action);
                          return (
                            <td
                              key={role}
                              className={
                                value === true ? "is-allowed" : undefined
                              }
                            >
                              {value === "own" ? (
                                words.own
                              ) : (
                                <>
                                  <span
                                    className={`can-do-mark${value ? " is-may" : ""}`}
                                    aria-hidden="true"
                                  >
                                    {value ? (
                                      <Icon
                                        id="check"
                                        size={iconSize.compact}
                                      />
                                    ) : null}
                                  </span>
                                  <span className="sr-only">
                                    {value ? words.allowed : words.denied}
                                  </span>
                                </>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
              </tbody>
            ))}
          </table>
        </section>
      )}
    </section>
  );
}
