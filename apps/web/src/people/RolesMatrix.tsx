import {
  grant,
  permissions,
  roleMatrixGroups,
  roleMatrixQualifier,
  roles,
  roleMatrixCopy as words,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { Icon } from "../shell/Icon.tsx";

export function RolesMatrix() {
  return (
    <section className="people-role-matrix" aria-label={words.title}>
      <h1 className="hum-type-title-page">{words.title}</h1>
      <p>{words.description}</p>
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
          {roleMatrixGroups.map(({ name, actions }) => (
            <tbody key={name}>
              <tr>
                <th scope="rowgroup" colSpan={roles.length + 1}>
                  {name}
                </th>
              </tr>
              {actions.map((action) => {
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
                          className={value === true ? "is-allowed" : undefined}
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
                                  <Icon id="check" size={iconSize.compact} />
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
    </section>
  );
}
