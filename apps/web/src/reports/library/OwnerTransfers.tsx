import { t } from "@hum/i18n/web";
import type { ReportAwaitingOwner, SitePerson } from "@hum/session";
import { useCallback } from "react";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportOwnershipApi } from "../../report-ownership-api.ts";
import { ActionNotice, AddPerson, Loaded } from "./pieces.tsx";
import { peopleToChoose } from "./report-library-model.ts";
import { useLibraryAction } from "./useLibrary.ts";

const ownership = createReportOwnershipApi();

/** Reports whose owner has left the site, for an Admin to give someone else. */
export function OwnerTransfers({
  siteId,
  online,
  onSignedOut,
  onChanged,
  people,
}: {
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
  onChanged: () => void;
  people: readonly SitePerson[];
}) {
  const read = usePmRead(
    `awaiting:${siteId}`,
    true,
    online,
    useCallback(() => ownership.awaiting(siteId), [siteId]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  return (
    <div className="rl-stack">
      <p className="rl-help">{t("web.report-library.owners.help")}</p>
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.owners.failed")}
      >
        {(waiting) => (
          <AwaitingOwners
            waiting={waiting}
            people={people}
            busy={action.busy}
            disabled={!online || action.busy}
            onGive={(report, person, clear) =>
              void action.run(
                () => ownership.transfer(siteId, report, person),
                ({ owner }) => {
                  clear();
                  read.reload();
                  onChanged();
                  return t("web.report-library.owners.given", {
                    name: owner.name,
                  });
                },
                (error) => {
                  if (error === "owner_active" || error === "not_found")
                    read.reload();
                },
              )
            }
          />
        )}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}

export function AwaitingOwners({
  waiting,
  people,
  busy,
  disabled,
  onGive,
}: {
  waiting: readonly ReportAwaitingOwner[];
  people: readonly SitePerson[];
  busy: boolean;
  disabled: boolean;
  onGive: (report: string, person: string, clear: () => void) => void;
}) {
  if (waiting.length === 0)
    return <p className="rl-empty">{t("web.report-library.owners.none")}</p>;
  return (
    <ul className="rl-list">
      {waiting.map(({ report_id, name, owner }) => (
        <li key={report_id} className="rl-dependent">
          <span className="rl-row-text">
            <span className="hum-type-row-title">{name}</span>
            <small>
              {t("web.report-library.owners.was", { name: owner.name })}
            </small>
          </span>
          <AddPerson
            label={t("web.report-library.owners.newFor", { name })}
            submit={t("web.report-library.owners.give")}
            people={peopleToChoose(people, [owner.person_id])}
            busy={busy}
            disabled={disabled}
            onAdd={(person, clear) => onGive(report_id, person, clear)}
          />
        </li>
      ))}
    </ul>
  );
}
