import type { Session } from "@hum/session";
import { useEffect, useId, useRef } from "react";
import { Icon } from "../shell/Icon.tsx";
import { sitesCopy } from "../sites-copy.ts";

/** After a sign-in with more than one site (DESIGN.md "Choose a site"): tapping a row opens it. */
export function ChooseSiteSheet({
  session,
  organisation,
  email,
  lastSite,
  message,
  onOpen,
  onSignOut,
}: {
  /** Any session for the person: only its sites and roles are read. */
  session: Session;
  organisation: string;
  email: string;
  lastSite: string | null;
  message: string | null;
  onOpen: (siteId: string) => void;
  onSignOut: () => void;
}) {
  const titleId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const { sites } = session;
  const last = sites.some((s) => s.id === lastSite) ? lastSite : null;

  useEffect(() => {
    const rows = listRef.current?.querySelectorAll<HTMLButtonElement>("button");
    (
      listRef.current?.querySelector<HTMLButtonElement>(".is-last") ?? rows?.[0]
    )?.focus();
  }, []);

  return (
    <>
      <section className="auth-sheet is-choose" aria-labelledby={titleId}>
        <header className="auth-head">
          <h1 id={titleId} className="hum-type-title-page">
            {sitesCopy.chooseTitle}
          </h1>
          <p className="hum-type-body auth-help">
            {sitesCopy.chooseBody(sites.length, organisation)}
          </p>
        </header>
        <ul ref={listRef} className="choose-list">
          {sites.map((site) => (
            <li key={site.id}>
              <button
                type="button"
                className={`choose-row${site.id === last ? " is-last" : ""}`}
                onClick={() => onOpen(site.id)}
              >
                <span className="site-tile" aria-hidden="true">
                  {site.code}
                </span>
                <span className="choose-text">
                  <span className="site-name">{site.name}</span>
                  <span className="choose-role">
                    {session.roleAt[site.code]}
                  </span>
                </span>
                {site.id === last ? (
                  <span className="choose-last">{sitesCopy.lastOpened}</span>
                ) : null}
                <Icon id="chevron-right" size={16} />
              </button>
            </li>
          ))}
        </ul>
        {message ? (
          <p className="hum-type-meta auth-note-line" role="alert">
            {message}
          </p>
        ) : null}
      </section>
      <p className="auth-foot">
        {sitesCopy.signedInAs(email)} ·{" "}
        <button type="button" className="auth-link" onClick={onSignOut}>
          {sitesCopy.signOut}
        </button>
      </p>
    </>
  );
}
