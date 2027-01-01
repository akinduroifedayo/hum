import {
  type CriticalityLevel,
  PM_COVERAGE_TABS,
  type PmCoverageAnswer,
  type PmCoverageMachine,
  pmColumnText,
  pmCoverageRows,
  pmCoverageTabCounts,
  pmCoverageTabText,
  pmCoverageWhyText,
  pmCoveredText,
  pmExceptionByText,
  pmExceptionText,
  pmGapReason,
  pmGapText,
  pmLevelText,
  pmNotCountedText,
  pmPageText,
} from "@hum/session";
import { useRef } from "react";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import { type PmPage, pmFirstRows, pmGapIcons } from "../pm-page-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { useShowAll, useTabInView } from "./pm-focus.ts";
import { usePmJump } from "./usePmJump.ts";

export type PmExceptionAct = {
  kind: "write" | "withdraw";
  machine: PmCoverageMachine;
};

export function PmMachinesNow({
  shown,
  page,
  setPage,
  turn,
  narrow,
  onOpen,
  onExcept,
}: {
  /** Coverage inside Assets and Locations. */
  shown: PmCoverageAnswer;
  page: PmPage;
  setPage: (next: (was: PmPage) => PmPage) => void;
  turn: number;
  narrow: boolean;
  onOpen: (machine: PmCoverageMachine) => void;
  onExcept: (act: PmExceptionAct) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const { tab, all } = page.machines;
  useTabInView(ref, tab);
  const marked = usePmJump(ref, turn);
  const counts = pmCoverageTabCounts(shown);
  const rows = pmCoverageRows(shown, { tab, query: page.query });
  const first = pmFirstRows(rows, all);
  const showAll = useShowAll(ref, first.length);
  const notCounted = pmNotCountedText(shown);
  const row = (machine: PmCoverageMachine) => ({
    machine,
    shown,
    marked,
    onOpen,
    onExcept,
  });
  return (
    <section className="pmp-panel" data-machines ref={ref}>
      <Tabs
        className="pmp-tabs"
        selectedKey={tab}
        onSelectionChange={(key) =>
          setPage((was) => ({
            ...was,
            machines: { tab: key as typeof tab, all: false },
          }))
        }
      >
        <header className="pmp-panel-head">
          <h2>{pmPageText.machinesTitle()}</h2>
          <TabList
            aria-label={pmPageText.machinesTitle()}
            className="pmp-tab-list"
          >
            {PM_COVERAGE_TABS.map((of) => (
              <Tab key={of} id={of} count={counts[of]}>
                {pmCoverageTabText(of)}
              </Tab>
            ))}
          </TabList>
          {notCounted ? <p className="pmp-quiet">{notCounted}</p> : null}
        </header>
        <TabPanel id={tab} className="pmp-tab-panel">
          {rows.length === 0 ? (
            <p className="pmp-none">
              {page.query.trim()
                ? pmPageText.noMatch(page.query)
                : pmPageText.noneHere()}
            </p>
          ) : narrow ? (
            <ul className="pmp-rows">
              {first.map((m) => (
                <MachineItem key={m.asset.id} {...row(m)} />
              ))}
            </ul>
          ) : (
            <div className="pmp-table-scroll">
              <table
                className="pmp-table is-machines"
                aria-label={pmPageText.machinesTitle()}
              >
                <thead>
                  <tr>
                    <th scope="col">{pmColumnText.machine()}</th>
                    <th scope="col">{pmColumnText.code()}</th>
                    <th scope="col">{pmColumnText.criticality()}</th>
                    <th scope="col">{pmColumnText.location()}</th>
                    <th scope="col">{pmCoverageWhyText(tab)}</th>
                    <td />
                  </tr>
                </thead>
                <tbody>
                  {first.map((m) => (
                    <MachineRow key={m.asset.id} {...row(m)} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {first.length < rows.length ? (
            <footer className="pmp-rest">
              <p>{pmPageText.shownOf(first.length, rows.length)}</p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  showAll();
                  setPage((was) => ({ ...was, machines: { tab, all: true } }));
                }}
              >
                {pmPageText.showAllMachines(rows.length)}
              </button>
            </footer>
          ) : null}
        </TabPanel>
      </Tabs>
    </section>
  );
}

interface RowProps {
  machine: PmCoverageMachine;
  shown: PmCoverageAnswer;
  marked: boolean;
  onOpen: (machine: PmCoverageMachine) => void;
  onExcept: (act: PmExceptionAct) => void;
}

function Level({ level }: { level: CriticalityLevel | null }) {
  return (
    <span className={`pmp-level is-${level ?? "none"}`}>
      {level ?? pmLevelText(null)}
    </span>
  );
}

/** Why it has no PM, why it needs none, or what looks after it. */
function Why({ machine, shown }: Pick<RowProps, "machine" | "shown">) {
  const { cover, exception } = machine;
  if (cover === "gap")
    return (
      <span className="pmp-why">
        <Icon
          id={pmGapIcons[pmGapReason(machine).reason]}
          size={14}
          stroke={1.9}
        />
        <span>{pmGapText(machine)}</span>
      </span>
    );
  return (
    <span className="pmp-why">
      <Icon id={cover === "covered" ? "check" : "doc"} size={14} stroke={1.9} />
      <span>
        {cover === "covered" ? pmCoveredText(machine) : exception?.reason}
        {exception ? (
          <small>
            {cover === "covered" ? `${pmExceptionText.onFile()} · ` : ""}
            {pmExceptionByText(exception, shown.as_of)}
          </small>
        ) : null}
      </span>
    </span>
  );
}

function Actions({
  machine,
  shown,
  onExcept,
}: Pick<RowProps, "machine" | "shown" | "onExcept">) {
  if (!shown.may_except) return null;
  const { asset, exception, cover } = machine;
  const act = (kind: PmExceptionAct["kind"], label: string, name: string) => (
    <button
      type="button"
      className="pmp-act"
      data-act={kind}
      aria-label={name}
      onClick={() => onExcept({ kind, machine })}
    >
      {label}
    </button>
  );
  if (exception)
    return (
      <>
        {cover === "covered"
          ? null
          : act(
              "write",
              pmExceptionText.edit(),
              pmExceptionText.editFor(asset.name),
            )}
        {act(
          "withdraw",
          pmExceptionText.withdraw(),
          pmExceptionText.withdrawFor(asset.name),
        )}
      </>
    );
  return cover === "gap"
    ? act(
        "write",
        pmExceptionText.document(),
        pmExceptionText.documentFor(asset.name),
      )
    : null;
}

function OpenMachine({
  machine,
  onOpen,
}: Pick<RowProps, "machine" | "onOpen">) {
  return (
    <button
      type="button"
      className="pmp-open"
      aria-description={pmPageText.openMachine(machine.asset.name)}
      onClick={() => onOpen(machine)}
    >
      {machine.asset.name}
    </button>
  );
}

function MachineRow({ machine, shown, marked, onOpen, onExcept }: RowProps) {
  const { asset, criticality } = machine;
  return (
    <tr data-row data-record={asset.id} className={marked ? "is-marked" : ""}>
      <th scope="row">
        <OpenMachine machine={machine} onOpen={onOpen} />
      </th>
      <td className="pmp-code">{asset.code}</td>
      <td>
        <Level level={criticality} />
      </td>
      <td className="pmp-quiet">
        {asset.location?.name ?? pmPageText.noLocation()}
      </td>
      <td>
        <Why machine={machine} shown={shown} />
      </td>
      <td>
        <span className="pmp-row-end">
          <Actions machine={machine} shown={shown} onExcept={onExcept} />
          <Icon id="chevron-right" size={14} />
        </span>
      </td>
    </tr>
  );
}

function MachineItem({ machine, shown, marked, onOpen, onExcept }: RowProps) {
  const { asset, criticality } = machine;
  return (
    <li
      data-row
      data-record={asset.id}
      className={`pmp-row${marked ? " is-marked" : ""}`}
    >
      <div className="pmp-row-main">
        <OpenMachine machine={machine} onOpen={onOpen} />
        <span className="pmp-row-meta">
          <span className="pmp-code">{asset.code}</span>
          <span className={`pmp-level is-${criticality ?? "none"}`}>
            {pmLevelText(criticality)}
          </span>
          <span>{asset.location?.name ?? pmPageText.noLocation()}</span>
        </span>
        <Why machine={machine} shown={shown} />
      </div>
      <Icon id="chevron-right" size={14} />
      <div className="pmp-row-acts">
        <Actions machine={machine} shown={shown} onExcept={onExcept} />
      </div>
    </li>
  );
}
