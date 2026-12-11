import { t } from "@hum/i18n/web-ui";
import { sampleSession } from "@hum/session";
import { type ReactNode, useEffect, useState } from "react";
import { ExportDialog } from "../audit/ExportDialog.tsx";
import type { ExportRun } from "../audit/useAuditExport.ts";
import { AddPerson } from "../people/AddPerson.tsx";
import type { PeopleApi } from "../people-api.ts";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { ModalFooter, ModalHeader, ModalStill } from "../ui/modal.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "../ui/segmented-control.tsx";
import {
  HoldDialog,
  LeaveDialog,
  ScheduleDrawer,
} from "./gallery/overlays.tsx";
import { AddPersonRebuild } from "./rebuilds/AddPersonRebuild.tsx";
import { ExportDialogRebuild } from "./rebuilds/ExportDialogRebuild.tsx";

/** One proof page section: a heading, a note, then its content. */
export function ProofSection({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="proof-section" aria-labelledby={id}>
      <h2 id={id} className="hum-type-title-section">
        {title}
      </h2>
      {note ? <p className="proof-note">{note}</p> : null}
      {children}
    </section>
  );
}

/** Today's screen on the left, the rebuild on the parts on the right. */
function Pair({ today, rebuilt }: { today: ReactNode; rebuilt: ReactNode }) {
  return (
    <div className="proof-pair">
      <div>
        <h3 className="hum-type-row-title">{t("web-ui.sections.today")}</h3>
        {today}
      </div>
      <div>
        <h3 className="hum-type-row-title">{t("web-ui.sections.rebuilt")}</h3>
        {rebuilt}
      </div>
    </div>
  );
}

const sites = sampleSession.sites;
const home = sites[0];
const signInSites = sites.map((s) => s.id);

// Add person only reads the mail service and sends an add or a restore; the
// proof answers the read and never answers a send, so the busy state stays.
const never = () => new Promise<never>(() => {});
const peopleApi: PeopleApi = {
  list: never,
  detail: never,
  add: never,
  issueLink: never,
  endAccess: never,
  unlock: never,
  restore: never,
  changeRoles: never,
  mailOn: () => Promise.resolve(false),
};

const exportProps = {
  siteName: home?.name ?? "",
  timeZone: home?.time_zone ?? "UTC",
  filters: t("web-ui.sections.exportFilters"),
  count: 1248,
  admin: true,
};

function TodayExport() {
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<ExportRun>({ kind: "idle" });
  useEffect(() => {
    if (run.kind !== "sending") return;
    const timer = setTimeout(() => {
      setRun({ kind: "idle" });
      setOpen(false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [run]);
  return (
    <>
      <div className="proof-row">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => setOpen(true)}
        >
          {t("web-ui.sections.openToday")}
        </button>
      </div>
      <ExportDialog
        open={open}
        {...exportProps}
        run={run}
        onExport={() => setRun({ kind: "sending" })}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export function SideBySide() {
  if (!home) return null;
  return (
    <ProofSection
      id="proof-side-by-side"
      title={t("web-ui.sections.sideBySide")}
      note={t("web-ui.sections.sideBySideNote")}
    >
      <h3 className="hum-type-row-title">{t("web-ui.sections.addPerson")}</h3>
      <Pair
        today={
          <AddPerson
            site={home}
            sites={sites}
            organisation={t("web-ui.sections.organisation")}
            mayGiveCompanyRole
            signInSites={signInSites}
            online
            api={peopleApi}
            onDone={() => {}}
            onOpen={() => {}}
            onCancel={() => {}}
          />
        }
        rebuilt={
          <AddPersonRebuild
            site={home}
            sites={sites}
            signInSites={signInSites}
          />
        }
      />
      <h3 className="hum-type-row-title">{t("web-ui.sections.exportAudit")}</h3>
      <Pair
        today={<TodayExport />}
        rebuilt={
          <div className="proof-row">
            <ExportDialogRebuild
              trigger={t("web-ui.sections.openRebuilt")}
              {...exportProps}
            />
          </div>
        }
      />
    </ProofSection>
  );
}

/** The #821 title block: ID or eyebrow, display title, facts line. */
function TitleBlock({ pillOnEyebrow }: { pillOnEyebrow: boolean }) {
  const [view, setView] = useState("details");
  const pill = (
    <Badge color="amber">{t("web-ui.sections.waitingForParts")}</Badge>
  );
  return (
    <header className="proof-title-block">
      <div className="proof-eyebrow">
        <span className="hum-type-telemetry">
          {t("web-ui.sections.workOrderId")}
        </span>
        {pillOnEyebrow ? pill : null}
      </div>
      <h3 className="hum-type-title-page">
        {t("web-ui.sections.workOrderTitle")}
      </h3>
      <div className="proof-eyebrow">
        {pillOnEyebrow ? null : pill}
        <span className="hum-type-meta">
          {t("web-ui.sections.workOrderFacts")}
        </span>
      </div>
      <SegmentedControl
        aria-label={t("web-ui.sections.view")}
        selectedKeys={[view]}
        onSelectionChange={(keys) => {
          const [next] = [...keys];
          if (next) setView(String(next));
        }}
      >
        <SegmentedControlItem id="details">
          {t("web-ui.sections.details")}
        </SegmentedControlItem>
        <SegmentedControlItem id="activity">
          {t("web-ui.sections.activity")}
        </SegmentedControlItem>
      </SegmentedControl>
    </header>
  );
}

export function RecordHeader() {
  return (
    <ProofSection
      id="proof-record-header"
      title={t("web-ui.sections.recordHeader")}
      note={t("web-ui.sections.recordHeaderNote")}
    >
      <div className="proof-pair">
        <div className="proof-stage">
          <span className="proof-note">
            {t("web-ui.sections.pillOnEyebrow")}
          </span>
          <TitleBlock pillOnEyebrow />
        </div>
        <div className="proof-stage">
          <span className="proof-note">{t("web-ui.sections.pillOnFacts")}</span>
          <TitleBlock pillOnEyebrow={false} />
        </div>
      </div>
    </ProofSection>
  );
}

/** A stock-look slot: empty until the design lead's board arrives. */
function Pending({ what }: { what: string }) {
  return (
    <div className="proof-stage proof-pending">
      <span className="hum-type-meta">{what}</span>
      <span className="proof-note">{t("web-ui.sections.boardsPending")}</span>
    </div>
  );
}

export function StockLooks() {
  const pairs: { what: string; hum: ReactNode }[] = [
    {
      what: t("web-ui.sections.stockControlHeight"),
      hum: (
        <div className="proof-row">
          <Button>{t("web-ui.gallery.save")}</Button>
          <Button variant="secondary">{t("web-ui.gallery.cancel")}</Button>
        </div>
      ),
    },
    {
      what: t("web-ui.sections.stockFooterBand"),
      hum: (
        <ModalStill>
          <ModalHeader
            title={t("web-ui.sections.exportAudit")}
            description={t("web-ui.sections.stockFooterBandBody")}
          />
          <ModalFooter>
            <Button variant="secondary">{t("web-ui.gallery.cancel")}</Button>
            <Button>{t("web-ui.sections.export")}</Button>
          </ModalFooter>
        </ModalStill>
      ),
    },
    {
      what: t("web-ui.sections.stockDrawnCheckbox"),
      hum: (
        <Checkbox defaultSelected>{t("web-ui.sections.allShifts")}</Checkbox>
      ),
    },
  ];
  return (
    <ProofSection
      id="proof-stock"
      title={t("web-ui.sections.stockLooks")}
      note={t("web-ui.sections.stockLooksNote")}
    >
      {pairs.map(({ what, hum }) => (
        <div key={what} className="proof-pair">
          <div>
            <h3 className="hum-type-row-title">
              {t("web-ui.sections.humLook", { what })}
            </h3>
            <div className="proof-stage">{hum}</div>
          </div>
          <div>
            <h3 className="hum-type-row-title">
              {t("web-ui.sections.stockLook", { what })}
            </h3>
            <Pending what={what} />
          </div>
        </div>
      ))}
    </ProofSection>
  );
}

export function DialogChecks() {
  return (
    <ProofSection
      id="proof-dialog-checks"
      title={t("web-ui.ProofPage.dialogChecks")}
      note={t("web-ui.ProofPage.dialogChecksNote")}
    >
      <ol className="proof-checks">
        <li>{t("web-ui.ProofPage.check654")}</li>
        <li>{t("web-ui.ProofPage.check656")}</li>
        <li>{t("web-ui.ProofPage.check679")}</li>
      </ol>
      <div className="proof-row" data-checks>
        <HoldDialog />
        <LeaveDialog />
        <ScheduleDrawer placement="end" />
        <ScheduleDrawer placement="bottom" />
      </div>
    </ProofSection>
  );
}
