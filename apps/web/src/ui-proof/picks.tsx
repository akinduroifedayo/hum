import { t } from "@hum/i18n/web-ui";
import { roleName, sampleSession } from "@hum/session";
import type { ReactElement } from "react";
import { auditCopy } from "../audit-copy.ts";
import { auditZoneLabel, exportsInBackground } from "../audit-model.ts";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Input } from "../ui/input.tsx";
import {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalStill,
} from "../ui/modal.tsx";
import { Radio, RadioGroup } from "../ui/radio.tsx";
import { Select, SelectItem } from "../ui/select.tsx";
import { Switch } from "../ui/switch.tsx";
import { workOrdersCopy } from "../work-orders-copy.ts";
import { Grounds, Pick, PickPair, Size, useStockLook } from "./frame.tsx";
import { AddPersonRebuild } from "./rebuilds/AddPersonRebuild.tsx";
import { ProofSection } from "./sections.tsx";
import { BoardSegments, counted, Segmented } from "./segments.tsx";
import {
  AddPersonScreen,
  AuditTrailScreen,
  ReportsScreen,
  ShippedViews,
  siteName,
  WorkOrdersScreen,
  WorkOrderTable,
} from "./wrappers.tsx";

/**
 * The seven stock-look pairs (#881, the design lead's targets, sections 4
 * and 7; boards 06 and 07). Each pick is one component drawn twice: Hum's
 * look on the left, the stock proposal on the right (`useStockLook`), first
 * bare on the page ground and a sheet, then inside the shipped screen that
 * wraps it. Nothing stock ships without Ife's yes for that part.
 */

const sites = sampleSession.sites;
const home = sites[0];
const signInSites = sites.map((s) => s.id);

/* ------------------------------------------------------------- P1 table */

const dana = t("web-ui.picks.danaReyes");
const ENTRIES = [
  // i18n-ignore: clock times and record codes, not words
  ["08:12", "WO-1048", dana, t("web-ui.picks.change1")],
  // i18n-ignore: clock times and record codes, not words
  ["08:05", "WO-1051", t("web-ui.picks.samKim"), t("web-ui.picks.change2")],
  // i18n-ignore: clock times and record codes, not words
  ["07:48", "P-210", t("web-ui.picks.priyaNair"), t("web-ui.picks.change3")],
  // i18n-ignore: clock times and record codes, not words
  ["07:31", "WO-1060", t("web-ui.picks.marcoVelez"), t("web-ui.picks.change4")],
  // i18n-ignore: clock times and record codes, not words
  ["07:02", "WO-1053", dana, t("web-ui.picks.change5")],
] as const;

const TOTAL = 1284;

function WhoFilter() {
  return (
    <Size as="field">
      <Select aria-label={t("web-ui.picks.who")} defaultSelectedKey="everyone">
        <SelectItem id="everyone">{t("web-ui.picks.everyone")}</SelectItem>
        <SelectItem id="dana">{dana}</SelectItem>
        <SelectItem id="sam">{t("web-ui.picks.samKim")}</SelectItem>
      </Select>
    </Size>
  );
}

function SearchField() {
  return (
    <Size as="field">
      <Input
        type="search"
        aria-label={t("web-ui.picks.searchEntries")}
        placeholder={t("web-ui.picks.searchEntries")}
        leadingIcon="search"
      />
    </Size>
  );
}

/** The entries table, Hum's or the stock frame. `open` adds a row button (P4). */
function EntriesTable({ open = false }: { open?: boolean }) {
  const stock = useStockLook();
  const columns = auditCopy.columns;
  const table = (
    <table>
      <thead>
        <tr>
          <th scope="col">{columns.when}</th>
          <th scope="col">{columns.who}</th>
          <th scope="col">{columns.record}</th>
          <th scope="col">{columns.change}</th>
          {open ? (
            <th scope="col">
              <span className="proof-sr">{t("web-ui.picks.open")}</span>
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {ENTRIES.map(([when, record, who, change]) => (
          <tr key={`${when}${record}`}>
            <td className="is-mono">{when}</td>
            <td>{who}</td>
            <td className="is-mono">{record}</td>
            <td className="is-change">{change}</td>
            {open ? (
              <td className="is-action">
                <Size as="row">
                  <Button variant="secondary">{t("web-ui.picks.open")}</Button>
                </Size>
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
  const exportButton = (
    <Size as="secondary">
      <Button variant="secondary">{auditCopy.exportCsv}</Button>
    </Size>
  );
  if (stock)
    return (
      <div className="stock-p1">
        <div className="stock-p1-head">
          <p className="stock-p1-total">
            <span>{t("web-ui.picks.totalResults")}</span>
            <strong>
              {t("web-ui.picks.entries", {
                n: TOTAL.toLocaleString("en-US"),
              })}
            </strong>
          </p>
          <WhoFilter />
          <SearchField />
          {open ? exportButton : null}
        </div>
        {table}
        <div className="stock-p1-foot">
          <Size as="secondary">
            <Button variant="secondary">{t("web-ui.picks.previous")}</Button>
          </Size>
          <span className="stock-p1-pages">
            <span aria-current="page">1</span>
            <span>2</span>
            <span>3</span>
          </span>
          <Size as="secondary">
            <Button variant="secondary">{t("web-ui.picks.next")}</Button>
          </Size>
        </div>
      </div>
    );
  return (
    <div className="proof-p1">
      <div className="proof-p1-tools">
        <p className="hum-type-meta">
          {t("web-ui.picks.entries", { n: TOTAL.toLocaleString("en-US") })}
        </p>
        <WhoFilter />
        <SearchField />
        {open ? exportButton : null}
      </div>
      <div className="proof-p1-sheet">{table}</div>
    </div>
  );
}

function P1() {
  return (
    <Pick
      id="pick-p1"
      title={t("web-ui.picks.p1")}
      advice={t("web-ui.picks.p1Advice")}
      bare={
        <PickPair stacked hum={<EntriesTable />} stock={<EntriesTable />} />
      }
      wrapped={
        <PickPair
          stacked
          hum={
            <AuditTrailScreen>
              <EntriesTable />
            </AuditTrailScreen>
          }
          stock={
            <AuditTrailScreen>
              <EntriesTable />
            </AuditTrailScreen>
          }
        />
      }
    />
  );
}

/* ---------------------------------------------------- P2 tick box and co */

// i18n-ignore: role codes; the radios show them through roleName
const [SUPERVISOR, MANAGER, ADMIN] = [
  "Supervisor",
  "Manager",
  "Admin",
] as const;

function Controls() {
  const stock = useStockLook();
  return (
    <div className={`proof-p2${stock ? " stock-p2" : ""}`}>
      <Checkbox>{t("web-ui.picks.madeOffline")}</Checkbox>
      <Checkbox defaultSelected>{t("web-ui.picks.aiOnly")}</Checkbox>
      <Checkbox isIndeterminate>{t("web-ui.picks.allShifts")}</Checkbox>
      {stock ? (
        <p className="proof-note">{t("web-ui.picks.noErrorState")}</p>
      ) : (
        <Checkbox isInvalid errorMessage={t("web-ui.picks.checkReading")}>
          {t("web-ui.picks.checkedReading")}
        </Checkbox>
      )}
      <Checkbox isDisabled>{t("web-ui.picks.madeOffline")}</Checkbox>
      <RadioGroup label={t("web-ui.picks.approvedBy")} defaultValue="manager">
        <Radio value="supervisor">{roleName(SUPERVISOR)}</Radio>
        <Radio value="manager">{roleName(MANAGER)}</Radio>
        <Radio value="admin" isDisabled>
          {roleName(ADMIN)}
        </Radio>
      </RadioGroup>
      {stock ? null : (
        <RadioGroup
          label={t("web-ui.picks.approvedBy")}
          isInvalid
          errorMessage={t("web-ui.picks.pickApprover")}
        >
          <Radio value="supervisor">{roleName(SUPERVISOR)}</Radio>
          <Radio value="manager">{roleName(MANAGER)}</Radio>
        </RadioGroup>
      )}
      <Switch>{t("web-ui.picks.emailCopy")}</Switch>
      <Switch defaultSelected>{t("web-ui.picks.emailCopy")}</Switch>
      <Switch isDisabled>{t("web-ui.picks.emailCopy")}</Switch>
    </div>
  );
}

function AddPersonPick({ stock = false }: { stock?: boolean }) {
  if (!home) return null;
  return (
    <AddPersonScreen>
      <AddPersonRebuild
        site={home}
        sites={sites}
        signInSites={signInSites}
        companyOpen
        choiceClassName={stock ? "stock-p2" : undefined}
      />
    </AddPersonScreen>
  );
}

function P2() {
  return (
    <Pick
      id="pick-p2"
      title={t("web-ui.picks.p2")}
      advice={t("web-ui.picks.p2Advice")}
      bare={
        <PickPair
          hum={
            <Grounds>
              <Controls />
            </Grounds>
          }
          stock={
            <Grounds>
              <Controls />
            </Grounds>
          }
        />
      }
      wrapped={
        <PickPair
          stacked
          hum={<AddPersonPick />}
          stock={<AddPersonPick stock />}
        />
      }
    />
  );
}

/* -------------------------------------------------- P3 segmented control */

function Segments() {
  return (
    <div className="proof-segs">
      <BoardSegments showRequests={false} />
      <BoardSegments showRequests />
      <Segmented
        label={workOrdersCopy.views}
        items={[
          ["open", counted(workOrdersCopy.open, 1204)],
          ["closed", counted(workOrdersCopy.closedAndCancelled, 18930)],
        ]}
      />
      <Segmented
        label={t("web-ui.picks.range")}
        items={[
          ["day", t("web-ui.picks.day")],
          ["week", t("web-ui.picks.week")],
          ["month", t("web-ui.picks.month")],
          ["year", t("web-ui.picks.year")],
        ]}
        selected="week"
        disabled={["year"]}
      />
    </div>
  );
}

function P3() {
  const screen = (
    <WorkOrdersScreen
      switcher={<BoardSegments />}
      filter={<ShippedViews />}
      body={<WorkOrderTable />}
    />
  );
  return (
    <Pick
      id="pick-p3"
      title={t("web-ui.picks.p3")}
      advice={t("web-ui.picks.p3Advice")}
      bare={
        <PickPair
          hum={
            <Grounds>
              <Segments />
            </Grounds>
          }
          stock={
            <Grounds>
              <Segments />
            </Grounds>
          }
        />
      }
      wrapped={<PickPair stacked hum={screen} stock={screen} />}
    />
  );
}

/* ------------------------------------------------------ P4 control heights */

const STOCK_PX = { primary: 36, field: 36, secondary: 32, row: 24 } as const;

function Heights() {
  const stock = useStockLook();
  const cell = (as: keyof typeof STOCK_PX, part: ReactElement) => (
    <div className="proof-height">
      <Size as={as}>{part}</Size>
      <code>{t("web-ui.picks.px", { px: stock ? STOCK_PX[as] : 34 })}</code>
    </div>
  );
  return (
    <div className="proof-heights">
      {cell("primary", <Button>{workOrdersCopy.newWorkOrder}</Button>)}
      {cell(
        "secondary",
        <Button variant="secondary">{auditCopy.exportCsv}</Button>,
      )}
      {cell("field", <SearchField />)}
      {cell("field", <WhoFilter />)}
      {cell(
        "row",
        <Button variant="secondary">{t("web-ui.picks.open")}</Button>,
      )}
    </div>
  );
}

function P4() {
  const dense = (
    <AuditTrailScreen>
      <EntriesTable open />
    </AuditTrailScreen>
  );
  const roomy = home ? (
    <AddPersonScreen>
      <AddPersonRebuild site={home} sites={sites} signInSites={signInSites} />
    </AddPersonScreen>
  ) : null;
  return (
    <Pick
      id="pick-p4"
      title={t("web-ui.picks.p4")}
      advice={t("web-ui.picks.p4Advice")}
      bare={
        <PickPair
          hum={
            <Grounds>
              <Heights />
            </Grounds>
          }
          stock={
            <Grounds>
              <Heights />
            </Grounds>
          }
        />
      }
      wrapped={
        <>
          <PickPair stacked hum={dense} stock={dense} />
          <PickPair stacked hum={roomy} stock={roomy} />
        </>
      }
    />
  );
}

/* ------------------------------------------------------- P5 dialog layout */

const exportFilters = t("web-ui.picks.exportFilters");

/** Export audit trail, still: the shipped dialog's look, or the copied Modal's. */
function ExportStill({ count }: { count: number }) {
  const stock = useStockLook();
  const background = exportsInBackground(count);
  const zone = auditZoneLabel(home?.time_zone ?? "UTC");
  const summary = (
    <dl className="audit-export-summary">
      <div>
        <dt>{auditCopy.summarySite}</dt>
        <dd>{siteName}</dd>
      </div>
      <div>
        <dt>{auditCopy.summaryFilters}</dt>
        <dd>{exportFilters}</dd>
      </div>
      <div>
        <dt>{auditCopy.summaryEntries}</dt>
        <dd className="is-mono">{count.toLocaleString("en-US")}</dd>
      </div>
    </dl>
  );
  const body = background ? auditCopy.exportBodyLarge : auditCopy.exportBody;
  const action = background
    ? auditCopy.prepare(count)
    : auditCopy.exportNow(count);
  if (stock)
    return (
      <ModalStill>
        <ModalHeader
          title={auditCopy.exportTitle}
          description={body}
          closeLabel={t("web-ui.picks.close")}
        />
        <ModalBody>
          <div className="audit-export proof-still-body">
            {summary}
            <p className="audit-export-label">{auditCopy.rowHas}</p>
            <p className="audit-export-fields">{auditCopy.rowFields(true)}</p>
            <p className="audit-export-note">{auditCopy.timeZoneNote(zone)}</p>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary">{auditCopy.cancel}</Button>
          <Button>{action}</Button>
        </ModalFooter>
      </ModalStill>
    );
  return (
    <div className="audit-export proof-still">
      <h2 className="hum-type-title-section">{auditCopy.exportTitle}</h2>
      <p className="audit-export-body">{body}</p>
      {summary}
      <p className="audit-export-label">{auditCopy.rowHas}</p>
      <p className="audit-export-fields">{auditCopy.rowFields(true)}</p>
      <p className="audit-export-note">{auditCopy.timeZoneNote(zone)}</p>
      <div className="audit-export-actions">
        <button type="button" className="hum-btn hum-btn--secondary">
          {auditCopy.cancel}
        </button>
        <button type="button" className="hum-btn hum-btn--primary">
          {action}
        </button>
      </div>
    </div>
  );
}

const SHORT_EXPORT = TOTAL;
const LONG_EXPORT = 48210;

function P5() {
  const both = (
    <div className="proof-pair">
      <ExportStill count={SHORT_EXPORT} />
      <ExportStill count={LONG_EXPORT} />
    </div>
  );
  const over = (
    <AuditTrailScreen overlay={<ExportStill count={SHORT_EXPORT} />}>
      <EntriesTable />
    </AuditTrailScreen>
  );
  return (
    <Pick
      id="pick-p5"
      title={t("web-ui.picks.p5")}
      advice={t("web-ui.picks.p5Advice")}
      bare={<PickPair stacked hum={both} stock={both} />}
      wrapped={<PickPair stacked hum={over} stock={over} />}
    />
  );
}

/* ---------------------------------------------------------- P6 card padding */

const TEAMS_SHORT = [
  [t("web-ui.picks.teamMechanical"), 21],
  [t("web-ui.picks.teamElectrical"), 14],
  [t("web-ui.picks.teamHeating"), 9],
  [t("web-ui.picks.teamFabric"), 4],
] as const;
const TEAMS_LONG = [
  ...TEAMS_SHORT,
  [t("web-ui.picks.teamControls"), 3],
  [t("web-ui.picks.teamContractors"), 2],
] as const;

function TeamCard({
  teams,
}: {
  teams: readonly (readonly [string, number])[];
}) {
  const stock = useStockLook();
  const title = (
    <h3 className="hum-type-row-title">{t("web-ui.picks.byTeam")}</h3>
  );
  const rows = (
    <ul className="proof-card-rows">
      {teams.map(([team, n]) => (
        <li key={team}>
          <span>{team}</span>
          <span className="is-mono">{n}</span>
        </li>
      ))}
    </ul>
  );
  if (stock)
    return (
      <section className="stock-card">
        {title}
        <div className="stock-card-tile">{rows}</div>
      </section>
    );
  return (
    <section className="proof-card">
      {title}
      {rows}
    </section>
  );
}

function P6() {
  const cards = (
    <div className="proof-cards">
      <TeamCard teams={TEAMS_SHORT} />
      <TeamCard teams={TEAMS_LONG} />
    </div>
  );
  const screen = <ReportsScreen>{cards}</ReportsScreen>;
  return (
    <Pick
      id="pick-p6"
      title={t("web-ui.picks.p6")}
      advice={t("web-ui.picks.p6Advice")}
      bare={
        <PickPair
          hum={<Grounds>{cards}</Grounds>}
          stock={<Grounds>{cards}</Grounds>}
        />
      }
      wrapped={<PickPair stacked hum={screen} stock={screen} />}
    />
  );
}

/* ------------------------------------------------ P7 stat card second line */

interface Stat {
  label: string;
  value: string;
  /** The stock second line, in words, with no colour. */
  trend: string;
  empty?: boolean;
}

const STATS: readonly Stat[] = [
  {
    label: t("web-ui.picks.statOnTime"),
    value: t("web-ui.picks.statOnTimeValue"),
    trend: t("web-ui.picks.trendBetter"),
  },
  {
    label: t("web-ui.picks.statOpen"),
    value: t("web-ui.picks.statOpenValue"),
    trend: t("web-ui.picks.trendWorse"),
  },
  {
    label: t("web-ui.picks.statRepair"),
    value: t("web-ui.picks.statRepairValue"),
    trend: t("web-ui.picks.trendSame"),
  },
  {
    label: t("web-ui.picks.statFirstFix"),
    value: t("web-ui.picks.statNoData"),
    trend: t("web-ui.picks.trendNone"),
    empty: true,
  },
];

function StatCard({ stat }: { stat: Stat }) {
  const stock = useStockLook();
  return (
    <section className="proof-card">
      <h3 className="hum-type-meta">{stat.label}</h3>
      <p className={`proof-stat-value${stat.empty ? " is-empty" : ""}`}>
        {stat.value}
      </p>
      {stock ? <p className="stock-stat-line">{stat.trend}</p> : null}
    </section>
  );
}

function P7() {
  const cards = (
    <div className="proof-cards">
      {STATS.map((stat) => (
        <StatCard key={stat.label} stat={stat} />
      ))}
    </div>
  );
  const screen = <ReportsScreen>{cards}</ReportsScreen>;
  return (
    <Pick
      id="pick-p7"
      title={t("web-ui.picks.p7")}
      advice={t("web-ui.picks.p7Advice")}
      bare={
        <PickPair
          hum={<Grounds>{cards}</Grounds>}
          stock={<Grounds>{cards}</Grounds>}
        />
      }
      wrapped={<PickPair stacked hum={screen} stock={screen} />}
    />
  );
}

export function StockPairs() {
  return (
    <ProofSection
      id="proof-stock"
      title={t("web-ui.picks.stockPairs")}
      note={t("web-ui.picks.stockPairsNote")}
    >
      <P1 />
      <P2 />
      <P3 />
      <P4 />
      <P5 />
      <P6 />
      <P7 />
    </ProofSection>
  );
}
