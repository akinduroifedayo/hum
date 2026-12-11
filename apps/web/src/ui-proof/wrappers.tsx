import { t } from "@hum/i18n/web-ui";
import { sampleSession, type WorkOrderStatus } from "@hum/session";
import type { ReactNode } from "react";
import { auditCopy } from "../audit-copy.ts";
import { peopleCopy } from "../people-copy.ts";
import { EmptyView, LoadFailed } from "../shell/States.tsx";
import { modules, copy as shellCopy } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { Button } from "../ui/button.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { workOrdersCopy } from "../work-orders-copy.ts";
import { HumLook, ScreenFrame, useScreenLayout } from "./frame.tsx";
import { Segmented } from "./segments.tsx";

/**
 * Shipped screens' own shells with sample data (#881, the design lead's
 * targets, section 7), each with a slot for the part being judged. The
 * classes are the shipped screens' own, read from `AuditTrailPage`,
 * `PeoplePage` and `AddPerson`, `WorkOrdersPage` (list and record); nothing
 * here is reached from a shipped screen.
 */

export const siteName = sampleSession.sites[0]?.name ?? "";

/** Manage › Audit trail (`audit/AuditTrailPage.tsx`), no rail. */
export function AuditTrailScreen({
  head,
  overlay,
  children,
}: {
  head?: ReactNode;
  overlay?: ReactNode;
  children: ReactNode;
}) {
  const { wide } = useScreenLayout();
  return (
    <ScreenFrame label={auditCopy.auditTrail} module="" noRail>
      {wide ? (
        <aside
          className="shell-tray settings-tray"
          aria-label={auditCopy.manage}
        >
          <div className="settings-head">
            <h2 className="hum-type-title-section">{auditCopy.manage}</h2>
          </div>
          <nav className="settings-nav">
            <span className="settings-item is-current">
              {auditCopy.auditTrail}
            </span>
          </nav>
        </aside>
      ) : null}
      <main className="shell-sheet audit-sheet">
        <header className="sheet-head">
          <nav aria-label={auditCopy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              <li>{auditCopy.manage}</li>
              <li aria-current="page">{auditCopy.auditTrail}</li>
            </ol>
          </nav>
          {head}
        </header>
        <div className="audit-body">
          <h1 className="hum-type-title-page">{auditCopy.auditTrail}</h1>
          <p className="hum-type-meta audit-subtitle">
            <span>{auditCopy.subtitle(siteName)}</span>
          </p>
          {children}
        </div>
      </main>
      {overlay ? <div className="proof-overlay">{overlay}</div> : null}
    </ScreenFrame>
  );
}

/**
 * People & roles › Add person (`people/PeoplePage.tsx`), no rail. The form
 * brings its own `add-person` block, title and intro, as today's does.
 */
export function AddPersonScreen({ children }: { children: ReactNode }) {
  const { wide } = useScreenLayout();
  return (
    <ScreenFrame label={peopleCopy.addPerson} module="" noRail>
      {wide ? (
        <aside
          className="shell-tray settings-tray people-tray"
          aria-label={peopleCopy.peopleAndRoles}
        >
          <div className="settings-head">
            <h2 className="hum-type-title-section">
              {peopleCopy.peopleAndRoles}
            </h2>
          </div>
        </aside>
      ) : null}
      <main className="shell-sheet sites-sheet people-sheet">
        <header className="sheet-head">
          <nav aria-label={peopleCopy.peopleAndRoles}>
            <ol className="sheet-crumbs is-chevron">
              <li>{peopleCopy.peopleAndRoles}</li>
              <li aria-current="page">{peopleCopy.addPerson}</li>
            </ol>
          </nav>
        </header>
        <div className="people-body">{children}</div>
      </main>
    </ScreenFrame>
  );
}

interface SampleOrder {
  code: string;
  title: string;
  place: string;
  status: WorkOrderStatus;
  priority: string;
  type: string;
  when: string;
  lead: string;
}

const ORDERS: readonly SampleOrder[] = [
  {
    code: "WO-1048",
    title: t("web-ui.picks.wo1048"),
    place: t("web-ui.picks.wo1048Place"),
    status: "scheduled",
    priority: t("web-ui.picks.high"),
    type: t("web-ui.picks.corrective"),
    when: t("web-ui.picks.tueDay"),
    lead: t("web-ui.picks.danaReyes"),
  },
  {
    code: "WO-1051",
    title: t("web-ui.picks.wo1051"),
    place: t("web-ui.picks.wo1051Place"),
    status: "in_progress",
    priority: t("web-ui.picks.medium"),
    type: t("web-ui.picks.preventive"),
    when: t("web-ui.picks.monNight"),
    lead: t("web-ui.picks.samKim"),
  },
  {
    code: "WO-1053",
    title: t("web-ui.picks.wo1053"),
    place: t("web-ui.picks.wo1053Place"),
    status: "on_hold",
    priority: t("web-ui.picks.high"),
    type: t("web-ui.picks.corrective"),
    when: t("web-ui.picks.wedDay"),
    lead: t("web-ui.picks.priyaNair"),
  },
  {
    code: "WO-1060",
    title: t("web-ui.picks.wo1060"),
    place: t("web-ui.picks.wo1060Place"),
    status: "planned",
    priority: t("web-ui.picks.low"),
    type: t("web-ui.picks.inspection"),
    when: t("web-ui.picks.thuDay"),
    lead: t("web-ui.picks.marcoVelez"),
  },
];

/** The list's table (`table.wo-table`) with four sample rows. */
export function WorkOrderTable() {
  const columns = workOrdersCopy.columns;
  return (
    <div className="wo-table-wrap wash-card">
      <table className="wo-table">
        <thead>
          <tr>
            <th>{columns.id}</th>
            <th>{columns.workOrder}</th>
            <th>{columns.status}</th>
            <th>{columns.priority}</th>
            <th>{columns.type}</th>
            <th>{columns.dayAndShift}</th>
            <th>{columns.lead}</th>
          </tr>
        </thead>
        <tbody>
          {ORDERS.map((o) => (
            <tr key={o.code}>
              <td>
                <span className="hum-tag-id">{o.code}</span>
              </td>
              <td>
                <button type="button" className="wo-row-open">
                  <span className="wo-row-title">{o.title}</span>
                  <span className="wo-row-meta">{o.place}</span>
                </button>
              </td>
              <td>
                <StatusPill status={o.status} />
              </td>
              <td className="wo-row-priority">{o.priority}</td>
              <td className="wo-row-type">{o.type}</td>
              <td className="wo-row-type">{o.when}</td>
              <td className="wo-row-type">{o.lead}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The list while it loads, as shipped: still bars in the card. */
export function WorkOrderTableLoading() {
  return (
    <div className="wo-table-skeleton wash-card" role="status" aria-busy="true">
      <span className="sr-only">{workOrdersCopy.loading}</span>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span key={i} className="hum-skeleton" />
      ))}
    </div>
  );
}

/** The list with nothing closed or cancelled yet, as shipped. */
export function WorkOrderTableEmpty() {
  return (
    <EmptyView
      className="wo-empty"
      art={{ icon: "check-circle" }}
      title={workOrdersCopy.emptyClosedTitle}
      body={workOrdersCopy.emptyClosedBody}
    />
  );
}

/** The list's load failure, with DESIGN.md's words. */
export function WorkOrderTableFailed() {
  return (
    <LoadFailed
      className="wo-empty is-centred"
      title={workOrdersCopy.loadFailedTitle}
      body={statesCopy.serverBody}
      onRetry={() => {}}
    />
  );
}

/** The shipped `Open | Closed and cancelled` tray (`Views`), as built. */
export function ShippedViews({
  open = ORDERS.length,
  closed = 0,
}: {
  open?: number;
  closed?: number;
}) {
  return (
    <fieldset className="hum-segmented wo-views">
      <legend className="sr-only">{workOrdersCopy.views}</legend>
      <button type="button" aria-pressed>
        {workOrdersCopy.open}
        <span className="wo-view-count">{open}</span>
      </button>
      <button type="button" aria-pressed={false}>
        {workOrdersCopy.closedAndCancelled}
        <span className="wo-view-count">{closed}</span>
      </button>
    </fieldset>
  );
}

/**
 * Work orders, the list (`WorkOrderList`): head, view switcher, tools,
 * then the table, its loading bars or its failure.
 */
export function WorkOrdersScreen({
  switcher,
  filter,
  body,
}: {
  switcher: ReactNode;
  filter: ReactNode;
  body: ReactNode;
}) {
  return (
    <ScreenFrame label={workOrdersCopy.workOrders} module="work-orders">
      <main className="shell-sheet wo-list-sheet is-washed">
        <header className="wo-list-head">
          <div>
            <h1 className="hum-type-title-page">{workOrdersCopy.workOrders}</h1>
            <p className="wo-list-count">
              {workOrdersCopy.openCount(ORDERS.length)}
            </p>
          </div>
          <Button leadingIcon="plus">{workOrdersCopy.newWorkOrder}</Button>
        </header>
        <div className="proof-board">{switcher}</div>
        <div className="wo-list-tools wash-ground">
          {filter}
          <label className="tray-filter wo-search">
            <span className="sr-only">{workOrdersCopy.searchLabel}</span>
            <input
              className="hum-input"
              type="search"
              placeholder={workOrdersCopy.search}
            />
          </label>
        </div>
        {body}
      </main>
    </ScreenFrame>
  );
}

/** Work orders › one work order (`WorkOrderSheet`), tray, sheet and rail. */
export function WorkOrderScreen({
  titleBlock,
  rail,
}: {
  titleBlock: ReactNode;
  rail: ReactNode;
}) {
  const { wide } = useScreenLayout();
  return (
    <ScreenFrame label={workOrdersCopy.workOrders} module="work-orders">
      {wide ? (
        <aside
          className="shell-tray wo-tray"
          aria-label={t("web-ui.picks.queue")}
        >
          <div className="settings-head">
            <h2 className="hum-type-title-section">
              {t("web-ui.picks.queue")}
            </h2>
          </div>
        </aside>
      ) : null}
      <main className="shell-sheet wo-sheet">
        <header className="sheet-head wo-head">
          <nav className="at-crumbs-nav" aria-label={workOrdersCopy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron at-crumbs wo-crumbs">
              <li>
                <span className="at-crumb">{workOrdersCopy.workOrders}</span>
              </li>
              <li aria-current="page">
                <span className="at-crumb">
                  {t("web-ui.picks.wo1048Place")}
                </span>
              </li>
            </ol>
          </nav>
        </header>
        <div className="wo-body">
          <article className="wo-page">{titleBlock}</article>
        </div>
      </main>
      {wide ? (
        <aside className="shell-rail wo-rail">
          <div className="wo-rail-inner">
            <div className="rail-head">{rail}</div>
          </div>
        </aside>
      ) : null}
    </ScreenFrame>
  );
}

const reports = modules.find((m) => m.id === "reports")?.label ?? "";

/**
 * Reports has no shipped page yet (its dock tile is unbuilt), so this
 * stand-in says so in its head and follows section B of the Reports
 * hierarchy picture (`pass2-visual-review/reports-option-a-hierarchy-
 * current-vs-proposed.png`): the title, the period line, the range and
 * Export, then the rows the caller lays out (lead, number strip, trends,
 * breakdowns). It borrows `wo-list-sheet` for the shipped dock-and-sheet
 * grid. The head is Hum's look on both sides of a pair.
 */
export function ReportsScreen({ children }: { children: ReactNode }) {
  return (
    <ScreenFrame label={reports} module="reports">
      <main className="shell-sheet wo-list-sheet is-washed">
        <header className="sheet-head">
          <nav aria-label={shellCopy.modulesNav}>
            <ol className="sheet-crumbs is-chevron">
              <li aria-current="page">{reports}</li>
            </ol>
          </nav>
          <p className="hum-type-meta proof-stand-in">
            {t("web-ui.reports.standIn")}
          </p>
        </header>
        <div className="proof-reports">
          <HumLook>
            <div className="proof-reports-head">
              <div>
                <h1 className="hum-type-title-page">{reports}</h1>
                <p className="hum-type-meta">
                  {t("web-ui.reports.period", { site: siteName })}
                </p>
              </div>
              <div className="proof-reports-tools">
                <Segmented
                  label={t("web-ui.picks.range")}
                  items={[
                    ["7d", t("web-ui.reports.days7")],
                    ["30d", t("web-ui.reports.days30")],
                    ["12w", t("web-ui.reports.weeks12")],
                    ["quarter", t("web-ui.reports.quarter")],
                  ]}
                  selected="12w"
                />
                <Button variant="secondary">
                  {t("web-ui.reports.export")}
                </Button>
              </div>
            </div>
          </HumLook>
          {children}
        </div>
      </main>
    </ScreenFrame>
  );
}

/** A Reports card the pair isn't judging: its title in an empty card. */
export function ReportsStandIn({ title }: { title: string }) {
  return (
    <section className="proof-card proof-stand-in-card">
      <h3 className="hum-type-row-title">{title}</h3>
    </section>
  );
}
