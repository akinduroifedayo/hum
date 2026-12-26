import { t } from "@hum/i18n/web-ui";
import { sampleSession } from "@hum/session";
import { type ReactNode, useEffect, useState } from "react";
import { ExportDialog } from "../audit/ExportDialog.tsx";
import type { ExportRun } from "../audit/useAuditExport.ts";
import { AddPerson } from "../people/AddPerson.tsx";
import type { PeopleApi } from "../people-api.ts";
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
  saveImportedEmail: never,
  inviteImported: never,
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
      {open ? (
        <ExportDialog
          {...exportProps}
          run={run}
          onExport={() => setRun({ kind: "sending" })}
          onClose={() => setOpen(false)}
        />
      ) : null}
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
      <h4 className="hum-type-row-title">{t("web-ui.sections.loading")}</h4>
      <p className="proof-note">{t("web-ui.sections.loadingNote")}</p>
      <div className="proof-stage">
        <AddPersonRebuild
          loading
          site={home}
          sites={sites}
          signInSites={signInSites}
        />
      </div>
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
      <p className="proof-note">{t("web-ui.sections.exportEmptyLoading")}</p>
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
      <p className="proof-note">{t("web-ui.ProofPage.drawerNote")}</p>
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
