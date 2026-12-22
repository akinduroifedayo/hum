import { t } from "@hum/i18n/web";
import {
  findReports,
  type ReportFolder,
  type ReportLibrary,
  type ReportLibraryItem,
  recentReports,
  type SavedReportDraft,
  type SitePerson,
} from "@hum/session";
import { useCallback, useId, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import {
  ActionNotice,
  Choice,
  Confirm,
  Disclosure,
  Loaded,
} from "./pieces.tsx";
import { ManageFolders } from "./ReportFolders.tsx";
import { allTags } from "./report-library-model.ts";
import { useLibraryAction } from "./useLibrary.ts";

const reports = createReportBuilderApi();
const RECENT = 3;

export function ReportList({
  siteId,
  online,
  onSignedOut,
  personId,
  people,
  library,
  onChanged,
  onOpen,
  onDetails,
  onOpenDraft,
}: {
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
  personId: string;
  people: readonly SitePerson[];
  library: ReportLibrary;
  onChanged: () => void;
  onOpen: (reportId: string) => void;
  onDetails: (reportId: string) => void;
  onOpenDraft: (draft: SavedReportDraft) => void;
}) {
  return (
    <div className="rl-stack">
      <ReportDrafts
        siteId={siteId}
        online={online}
        onSignedOut={onSignedOut}
        onOpenDraft={onOpenDraft}
      />
      <FindReports library={library} onOpen={onOpen} onDetails={onDetails} />
      <Disclosure title={t("web.report-library.folder.title")}>
        <ManageFolders
          siteId={siteId}
          online={online}
          onSignedOut={onSignedOut}
          onChanged={onChanged}
          folders={library.folders}
          people={people}
          personId={personId}
        />
      </Disclosure>
    </div>
  );
}

type Whose = "all" | "personal" | "shared";

export function FindReports({
  library: { reports: all, folders },
  onOpen,
  onDetails,
}: {
  library: ReportLibrary;
  onOpen: (reportId: string) => void;
  onDetails: (reportId: string) => void;
}) {
  const [text, setText] = useState("");
  const [whose, setWhose] = useState<Whose>("all");
  const [favorite, setFavorite] = useState(false);
  const [tag, setTag] = useState("");
  const [folder, setFolder] = useState("");
  const id = useId();
  const tags = allTags(all);
  const narrowed =
    text.trim() !== "" ||
    whose !== "all" ||
    favorite ||
    tag !== "" ||
    folder !== "";
  const found = findReports(all, {
    text,
    ...(whose !== "all" && { library: whose }),
    ...(favorite && { favorite: true as const }),
    ...(tag && { tag }),
    ...(folder && { folder_id: folder }),
  });
  const recent = narrowed ? [] : recentReports(all, RECENT);
  if (all.length === 0)
    return <p className="rl-empty">{t("web.report-library.reports.none")}</p>;
  const rows = (list: readonly ReportLibraryItem[]) => (
    <ul className="rl-list">
      {list.map((report) => (
        <ReportRow
          key={report.report_id}
          report={report}
          folders={folders}
          onOpen={() => onOpen(report.report_id)}
          onDetails={() => onDetails(report.report_id)}
        />
      ))}
    </ul>
  );
  return (
    <>
      <div className="rl-field">
        <label className="hum-label" htmlFor={id}>
          {t("web.report-library.reports.search")}
        </label>
        <input
          id={id}
          type="search"
          className="hum-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <SegmentedControl
        aria-label={t("web.report-library.reports.whose")}
        selectedKeys={[whose]}
        onSelectionChange={onChoice<Whose>(setWhose)}
      >
        <SegmentedControlItem id="all" fitLabel>
          {t("web.report-library.reports.all")}
        </SegmentedControlItem>
        <SegmentedControlItem id="personal" fitLabel>
          {t("web.report-library.reports.mine")}
        </SegmentedControlItem>
        <SegmentedControlItem id="shared" fitLabel>
          {t("web.report-library.reports.shared")}
        </SegmentedControlItem>
      </SegmentedControl>
      <div className="rl-inline">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-pressed={favorite}
          onClick={() => setFavorite(!favorite)}
        >
          {t("web.report-library.reports.favorites")}
        </button>
        {tags.length > 0 ? (
          <Choice
            label={t("web.report-library.reports.tag")}
            value={tag}
            onChange={setTag}
          >
            <option value="">{t("web.report-library.reports.anyTag")}</option>
            {tags.map((each) => (
              <option key={each} value={each}>
                {each}
              </option>
            ))}
          </Choice>
        ) : null}
        {folders.length > 0 ? (
          <Choice
            label={t("web.report-library.folder.label")}
            value={folder}
            onChange={setFolder}
          >
            <option value="">
              {t("web.report-library.reports.anyFolder")}
            </option>
            {folders.map((each) => (
              <option key={each.id} value={each.id}>
                {each.access === "owner"
                  ? each.name
                  : t("web.report-library.reports.folderFrom", {
                      folder: each.name,
                      name: each.owner.name,
                    })}
              </option>
            ))}
          </Choice>
        ) : null}
      </div>
      <p className="sr-only" role="status">
        {narrowed
          ? t("web.report-library.reports.found", { count: found.length })
          : null}
      </p>
      {recent.length > 0 ? (
        <>
          <h3>{t("web.report-library.reports.recent")}</h3>
          {rows(recent)}
          <h3>{t("web.report-library.reports.every")}</h3>
        </>
      ) : null}
      {found.length === 0 ? (
        <p className="rl-empty">{t("web.report-library.reports.noMatch")}</p>
      ) : (
        rows(found)
      )}
    </>
  );
}

function ReportRow({
  report,
  folders,
  onOpen,
  onDetails,
}: {
  report: ReportLibraryItem;
  folders: readonly ReportFolder[];
  onOpen: () => void;
  onDetails: () => void;
}) {
  const meta = [
    report.access === "owner"
      ? t("web.report-library.report.yoursShort")
      : t("web.report-library.report.from", { name: report.owner.name }),
    ...(report.favorite ? [t("web.report-library.favorite")] : []),
    ...folders
      .filter(({ id }) => report.folder_ids.includes(id))
      .map(({ name }) => name),
    ...report.tags,
  ].join(" · ");
  return (
    <li className="rl-row">
      <button type="button" className="rl-open" onClick={onOpen}>
        <span className="rl-row-text">
          <span className="hum-type-row-title">{report.name}</span>
          <small>{meta}</small>
        </span>
      </button>
      <button
        type="button"
        className="rl-icon"
        aria-label={t("web.report-library.manage", { name: report.name })}
        onClick={onDetails}
      >
        <Icon id="more" size={16} />
      </button>
    </li>
  );
}

function ReportDrafts({
  siteId,
  online,
  onSignedOut,
  onOpenDraft,
}: {
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
  onOpenDraft: (draft: SavedReportDraft) => void;
}) {
  const read = usePmRead(
    `drafts:${siteId}`,
    true,
    online,
    useCallback(() => reports.drafts(siteId), [siteId]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  return (
    <>
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.drafts.failed")}
      >
        {(drafts) =>
          drafts.length === 0 ? null : (
            <section className="rl-stack">
              <h3>{t("web.report-library.drafts.title")}</h3>
              <ul className="rl-list">
                {drafts.map((draft) => (
                  <li key={`${draft.id}:${draft.revision}`} className="rl-line">
                    <span className="hum-type-row-title">{draft.name}</span>
                    <div className="rl-actions">
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        onClick={() => onOpenDraft(draft)}
                      >
                        {t("web.report-library.drafts.open")}
                      </button>
                      <Confirm
                        label={t("web.report-library.drafts.discard")}
                        question={t("web.report-library.drafts.ask")}
                        confirm={t("web.report-library.drafts.discard")}
                        disabled={!online || action.busy}
                        onConfirm={() =>
                          void action.run(
                            () =>
                              reports.discardDraft(
                                siteId,
                                draft.id,
                                draft.revision,
                              ),
                            () => {
                              read.reload();
                              return t("web.report-library.drafts.discarded");
                            },
                          )
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )
        }
      </Loaded>
      <ActionNotice action={action} />
    </>
  );
}
