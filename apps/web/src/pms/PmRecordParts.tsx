import { t } from "@hum/i18n/web";
import type { ReactNode, Ref } from "react";

/** A PM's or a route's head: its title, one line of facts and today's actions (DESIGN.md, Record pages). */
export function PmRecordHead({
  title,
  headingRef,
  facts,
  children,
}: {
  title: string;
  headingRef: Ref<HTMLHeadingElement>;
  /** Each fact by name; one with nothing to say is left out. */
  facts: readonly (readonly [name: string, fact: ReactNode])[];
  children: ReactNode;
}) {
  return (
    <header className="pm-nameplate">
      <div className="pm-nameplate-text">
        <h1 className="pm-title" tabIndex={-1} ref={headingRef}>
          {title}
        </h1>
        <ul className="pm-facts">
          {facts.map(([name, fact]) =>
            fact ? <li key={name}>{fact}</li> : null,
          )}
        </ul>
      </div>
      {children}
    </header>
  );
}

/** `Next due`, `Open work order` and `Last outcome` in one panel. */
export function PmFigures({ children }: { children: ReactNode }) {
  return (
    <section className="pm-readout" aria-labelledby="pm-due">
      <h2 id="pm-due" className="sr-only">
        {t("web.pms.dueGroup")}
      </h2>
      {children}
    </section>
  );
}

export function PmFigure({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="pm-readout-cell">
      <p className="pm-eyebrow">{label}</p>
      {children}
    </div>
  );
}

/** The open order's window has closed: the word goes before the date. */
export function LateOpen() {
  return (
    <p className="pm-meta is-late">{t("web.pm-compliance.status.lateOpen")}</p>
  );
}
