import { t } from "@hum/i18n/web";
import { containsRecordText, roleShownAt, type Session } from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../shell/Icon.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { sitesCopy } from "../sites-copy.ts";

export function ChooseSiteSheet({
  session,
  organisation,
  email,
  lastSite,
  message,
  onOpen,
  onSignOut,
}: {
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
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = terms.length
    ? sites.filter((site) =>
        terms.every((term) =>
          containsRecordText(`${site.name} ${site.code}`.toLowerCase(), term),
        ),
      )
    : sites;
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
        {sites.length > 7 || query ? (
          <RecordSearch
            label={t("web.findSite")}
            query={query}
            onChange={setQuery}
            moveToResults={() => {
              const row = listRef.current?.querySelector("button");
              row?.focus();
              return !!row;
            }}
          />
        ) : null}
        {shown.length === 0 && query ? (
          <p role="status">{t("web.noSiteMatches")}</p>
        ) : null}
        <ul ref={listRef} className="choose-list">
          {shown.map((site) => (
            <li key={site.id}>
              <button
                type="button"
                className={`choose-row${site.id === last ? " is-last" : ""}`}
                onClick={() => onOpen(site.id)}
              >
                <span className="choose-code" aria-hidden="true">
                  {site.code}
                </span>
                <span className="choose-text">
                  <span className="choose-name">{site.name}</span>
                  <span className="choose-role">
                    {roleShownAt(session, site.code)}
                    {site.id === last ? ` · ${sitesCopy.lastOpened}` : null}
                  </span>
                </span>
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
