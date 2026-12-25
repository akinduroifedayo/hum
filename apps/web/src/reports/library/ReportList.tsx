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
import { useCallback, useRef, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { ActionNotice, Confirm, Disclosure, Loaded } from "./pieces.tsx";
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
  onTemplates,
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
  onTemplates: () => void;
}) {
  return (
    <div className="rl-stack">
      <ReportDrafts
        siteId={siteId}
        online={online}
        onSignedOut={onSignedOut}
        onOpenDraft={onOpenDraft}
      />
      <FindReports
        library={library}
        onOpen={onOpen}
        onDetails={onDetails}
        onTemplates={onTemplates}
      />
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
  onTemplates,
}: {
  library: ReportLibrary;
  onOpen: (reportId: string) => void;
  onDetails: (reportId: string) => void;
  onTemplates: () => void;
}) {
  const [text, setText] = useState("");
  const [whose, setWhose] = useState<Whose>("all");
  const [favorite, setFavorite] = useState(false);
  const [tag, setTag] = useState("");
  const [folder, setFolder] = useState("");
  const search = useRef<HTMLInputElement>(null);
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
  const clear = () => {
    setText("");
    setWhose("all");
    setFavorite(false);
    setTag("");
    setFolder("");
    search.current?.focus();
  };
  if (all.length === 0)
    return (
      <div className="rl-none">
        <p className="rl-empty">{t("web.report-library.reports.empty")}</p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onTemplates}
        >
          {t("web.report-library.reports.templates")}
        </button>
      </div>
    );
  const rows = (list: readonly ReportLibraryItem[]) =>
    list.map((report) => (
      <ReportRow
        key={report.report_id}
        report={report}
        folders={folders}
        onOpen={() => onOpen(report.report_id)}
        onDetails={() => onDetails(report.report_id)}
      />
    ));
  return (
    <>
      <div className="rl-filters">
        <input
          ref={search}
          type="search"
          className="hum-input"
          aria-label={t("web.report-library.reports.search")}
          placeholder={t("web.report-library.reports.search")}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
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
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-pressed={favorite}
          onClick={() => setFavorite(!favorite)}
        >
          {t("web.report-library.reports.favorites")}
        </button>
        {tags.length > 0 ? (
          <Select
            className="hum-input"
            aria-label={t("web.report-library.reports.tag")}
            value={tag}
            onChange={(event) => setTag(event.target.value)}
          >
            <option value="">{t("web.report-library.reports.anyTag")}</option>
            {tags.map((each) => (
              <option key={each} value={each}>
                {each}
              </option>
            ))}
          </Select>
        ) : null}
        {folders.length > 0 ? (
          <Select
            className="hum-input"
            aria-label={t("web.report-library.folder.label")}
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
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
          </Select>
        ) : null}
        {narrowed ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={clear}
          >
            {t("web.report-library.reports.clear")}
          </button>
        ) : null}
      </div>
      <p className="sr-only" role="status">
        {narrowed
          ? t("web.report-library.reports.found", { count: found.length })
          : null}
      </p>
      <table className="hum-data-table rl-table">
        <ReportColumns />
        {recent.length > 0 ? (
          <>
            <tbody>
              <GroupRow text={t("web.report-library.reports.recent")} />
              {rows(recent)}
            </tbody>
            <tbody>
              <GroupRow text={t("web.report-library.reports.every")} />
              {rows(found)}
            </tbody>
          </>
        ) : (
          <tbody>
            {found.length === 0 ? (
              <tr>
                <td className="rl-wide">
                  {t("web.report-library.reports.noMatch")}
                </td>
              </tr>
            ) : (
              rows(found)
            )}
          </tbody>
        )}
      </table>
    </>
  );
}

function ReportColumns() {
  return (
    <thead>
      <tr>
        <th scope="col">{t("web.report-library.rename")}</th>
        <th scope="col" className="rl-col-owner">
          {t("web.report-library.reports.owner")}
        </th>
        <th scope="col" className="rl-col-folder">
          {t("web.report-library.folder.label")}
        </th>
        <th scope="col" className="rl-col-tags">
          {t("web.report-library.tags.label")}
        </th>
        <th scope="col" className="rl-col-more">
          <span className="sr-only">
            {t("web.report-library.reports.more")}
          </span>
        </th>
      </tr>
    </thead>
  );
}

function GroupRow({ text }: { text: string }) {
  return (
    <tr className="rl-group">
      <th scope="rowgroup" className="rl-wide">
        {text}
      </th>
    </tr>
  );
}

/** The table's header over still rows, at the height the reports take. */
export function ReportTableLoading() {
  return (
    <>
      <p className="sr-only" role="status" aria-busy="true">
        {t("web.report-library.loading")}
      </p>
      <table className="hum-data-table rl-table" aria-hidden="true">
        <ReportColumns />
        <tbody>
          {["70%", "55%", "80%", "62%", "48%"].map((width) => (
            <tr key={width}>
              <td>
                <span className="hum-skeleton" style={{ width }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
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
  const own = report.access === "owner";
  const inFolders = folders
    .filter(({ id }) => report.folder_ids.includes(id))
    .map(({ name }) => name);
  const tags = report.tags.join(", ");
  return (
    <tr>
      <th scope="row">
        <button type="button" className="rl-name" onClick={onOpen}>
          <span>{report.name}</span>
          {report.favorite ? (
            <span className="rl-favorite">
              <Icon id="star" size={14} />
              <span className="sr-only">
                {t("web.report-library.favorite")}
              </span>
            </span>
          ) : null}
        </button>
        <small className="rl-under-owner">
          {[
            own
              ? t("web.report-library.report.yoursShort")
              : t("web.report-library.report.from", {
                  name: report.owner.name,
                }),
            ...inFolders,
          ].join(" · ")}
        </small>
        {tags ? <small className="rl-under-tags">{tags}</small> : null}
      </th>
      <td className="rl-col-owner">
        {own ? t("web.report-library.reports.you") : report.owner.name}
      </td>
      <td className="rl-col-folder">{inFolders.join(", ")}</td>
      <td className="rl-col-tags">{tags}</td>
      <td className="rl-col-more">
        <button
          type="button"
          className="rl-icon"
          aria-label={t("web.report-library.manage", { name: report.name })}
          onClick={onDetails}
        >
          <Icon id="more" size={16} />
        </button>
      </td>
    </tr>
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
