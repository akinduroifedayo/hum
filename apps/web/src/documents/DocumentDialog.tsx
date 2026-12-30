import {
  type DocumentDetail,
  type DocumentFile,
  documentFileLine,
  documentTextProblem,
  fileViewOf,
  MAX_DOCUMENT_NOTE,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { ButtonGroup } from "@/button-group.tsx";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { Switch } from "@/switch.tsx";
import { humFetch } from "../api-call.ts";
import type { DocumentsApi, DocumentsFailure } from "../documents-api.ts";
import { words } from "../documents-copy.ts";
import {
  contentPath,
  filledAction,
  showsNewestTag,
  showsSend,
} from "../documents-model.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { Icon } from "../shell/Icon.tsx";
import {
  type Approval,
  approvalRefusal,
  approveOffer,
  postApprovalOnce,
  replacementNote,
  showsKeepOnPhones,
  type ViewerReport,
  viewingAfter,
} from "../work-order-documents-model.ts";
import { AddDocument } from "./AddDocument.tsx";
import { ApprovalImage, ApprovalPdf, ImportedText } from "./ApprovalFile.tsx";

type Panel = "history" | "note" | "archive" | null;
type Destination = Panel | "close" | "upload";

const ZOOMS = [50, 75, 100, 125, 150, 200, 300] as const;

/**
 * A document page (149-17, 149-18, 149-22, 149-31, 149-33): the newest
 * version, or one picked from history, opened inside Hum, with the actions
 * the person's roles allow and nothing else.
 */
export function DocumentDialog({
  api,
  documentId,
  online,
  version,
  issuedVersionId = null,
  keep,
  approve,
  notify,
  onClose,
}: {
  api: DocumentsApi;
  documentId: string;
  /** Offline, replace, archive and Keep on phones are hidden. */
  online: boolean;
  /** The version to open first; the newest when absent. */
  version?: string;
  /** The version a work order was issued with, tagged in history. */
  issuedVersionId?: string | null;
  /** The list row's Keep on phones state, for the Planner's switch. */
  keep?: boolean;
  /**
   * The version Hum lets this person approve. Approve vN shows only beside
   * that version's rendered file; `onApprove` answers the problem to show,
   * or null once approved.
   */
  approve?: Approval & {
    onApprove: (digest: string) => Promise<DocumentsFailure | null>;
  };
  notify: (text: string, done?: boolean) => void;
  /** `changed`: the list behind should load again. */
  onClose: (changed: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState({ id: version ?? null, opening: 0 });
  const [kept, setKept] = useState(keep);
  const [panel, setPanel] = useState<Panel>(null);
  const archiveRef = useRef<HTMLButtonElement>(null);
  const shownPanel = useRef<Panel>(null);
  // Cancelling the archive confirmation gives focus back to Archive (#679).
  useEffect(() => {
    if (shownPanel.current === "archive" && panel === null)
      archiveRef.current?.focus();
    shownPanel.current = panel;
  }, [panel]);
  const [uploading, setUploading] = useState(false);
  const [viewing, report] = useReducer(viewingAfter, null);
  const [approving, setApproving] = useState(false);
  const posting = useRef(false);
  const [refusal, setRefusal] = useState<{
    versionId: string;
    text: string;
  } | null>(null);
  const changed = useRef(false);

  const load = useCallback(async () => {
    setFailed(false);
    const result = await api.detail(documentId);
    if (result.ok) setDetail(result.value);
    else setFailed(true);
  }, [api, documentId]);

  useModalDialog(ref);

  useEffect(() => {
    void load();
  }, [load]);

  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [leave, setLeave] = useState<{ to: Destination } | null>(null);
  const newest = detail?.versions[0] ?? null;
  const file =
    detail?.versions.find((v) => v.id === picked.id) ?? newest ?? null;
  const archived = detail?.archived_at != null;
  const powers = detail?.powers;
  const offer = approveOffer({
    approve: approve ?? null,
    onScreen: file,
    viewing,
    online,
    newest: newest?.number ?? null,
  });
  const reading = file !== null && approve?.versionId === file.id;
  const filled = filledAction({
    note: panel === "note" && file !== null && showsSend(online, sending),
    approve: offer.kind === "approve",
    download: file !== null && fileViewOf(file) === "download",
  });
  const refused = refusal?.versionId === file?.id ? refusal?.text : undefined;
  const approveShown = (shown: NonNullable<typeof approve>, digest: string) =>
    postApprovalOnce(posting, setApproving, async () => {
      setRefusal(null);
      const failure = await shown.onApprove(digest);
      if (!failure) return;
      const { text, invalidate } = approvalRefusal(failure);
      if (invalidate) report({ kind: "refused", versionId: shown.versionId });
      setRefusal({ versionId: shown.versionId, text });
    });
  const newestTag = detail
    ? showsNewestTag(detail.versions, issuedVersionId)
    : false;
  const update = (next: DocumentDetail) => {
    changed.current = true;
    setDetail(next);
  };

  const [moreOpen, setMoreOpen] = useState(false);
  const panelBody = useRef<HTMLElement>(null);
  const go = (next: Destination) => {
    setNote("");
    if (next === "close") return onClose(changed.current);
    if (next === "upload") {
      setPanel(null);
      setUploading(true);
      return;
    }
    if (next === "note" && file)
      setPicked((current) => ({ ...current, id: file.id }));
    setPanel(next);
  };
  const openPanel = (next: Destination) => {
    setMoreOpen(false);
    if (sending) return;
    if (panel === "note" && note.trim()) setLeave({ to: next });
    else go(next);
  };

  useEffect(() => {
    if (panel && window.matchMedia("(max-width: 767px)").matches) {
      panelBody.current?.scrollIntoView({ block: "nearest" });
    }
  }, [panel]);

  const documentActions = (
    <>
      {detail ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-expanded={panel === "history"}
          onClick={() => openPanel(panel === "history" ? null : "history")}
        >
          <Icon id="history" size={16} />
          {words.versionHistory}
        </button>
      ) : null}
      {powers?.note && !archived && newest ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-expanded={panel === "note"}
          onClick={() => openPanel(panel === "note" ? null : "note")}
        >
          <Icon id="flag" size={16} />
          {words.markNeedsUpdate}
        </button>
      ) : null}
      {online && powers?.edit && !archived ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => openPanel("upload")}
        >
          <Icon id="plus" size={16} />
          {words.uploadNewVersion}
        </button>
      ) : null}
    </>
  );

  return (
    <dialog
      ref={ref}
      className="doc-dialog doc-page"
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        // The Menu part closes More on Escape first; this covers any other
        // close request that reaches the dialog while More is open.
        if (moreOpen) setMoreOpen(false);
        else openPanel(panel ? null : "close");
      }}
    >
      <header className="doc-page-head">
        <div className="doc-page-title">
          <h2 id={titleId}>{detail?.title ?? words.documents}</h2>
          {file ? (
            <p className="doc-page-line">
              {documentFileLine(file)}
              <VersionWords
                list={[
                  newestTag && file.id === newest?.id && words.newest,
                  newest &&
                    file.id !== newest.id &&
                    file.id !== issuedVersionId &&
                    words.earlier,
                  file.id === issuedVersionId && words.issuedWithWorkOrder,
                  archived && words.archived,
                ]}
              />
            </p>
          ) : null}
        </div>
        <div className="doc-page-actions">
          {file ? (
            <a
              className="hum-btn hum-btn--secondary"
              href={contentPath(file.id, true)}
              download={file.file_name}
            >
              <Icon id="download" size={16} />
              {words.download}
            </a>
          ) : null}
          <div className="doc-actions-wide">{documentActions}</div>
          {detail ? (
            <DocumentMoreActions
              isOpen={moreOpen}
              onOpenChange={setMoreOpen}
              panel={panel}
              canNote={Boolean(powers?.note && !archived && newest)}
              canEdit={Boolean(online && powers?.edit && !archived)}
              onPanel={openPanel}
              onUpload={() => openPanel("upload")}
            />
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary doc-close"
            aria-label={words.close}
            onClick={() => openPanel("close")}
          >
            <Icon id="close" size={16} />
          </button>
        </div>
      </header>
      <div className="doc-page-body">
        <div className="doc-viewer-lane">
          {failed && !detail ? (
            <Retry text={words.viewerFailed} onRetry={() => void load()} />
          ) : file ? (
            <Viewer
              key={`${file.id}:${reading}:${picked.opening}`}
              file={file}
              reading={reading}
              report={report}
              downloadFilled={filled === "download"}
            />
          ) : (
            <div className="doc-viewer-skeleton" aria-busy="true">
              <span className="doc-sr">{words.viewerLoading}</span>
            </div>
          )}
        </div>
        {detail ? (
          <aside ref={panelBody} className="doc-side">
            {file &&
            !panel &&
            (powers?.edit ||
              detail.notes.length > 0 ||
              offer.kind !== "none") ? (
              <div className="doc-facts">
                <p className="doc-muted">
                  {detail.owner.name} <WordsBy by={detail.owner.name_by} />
                </p>
                <p className="doc-title">{file.file_name}</p>
                <p className="doc-muted">
                  {words.versionBy(
                    file,
                    new Date(file.verified_at).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    }),
                  )}
                </p>
              </div>
            ) : null}
            {archived ? (
              <p className="doc-side-note">
                <Icon id="archive" size={16} />
                {words.archivedNote}
              </p>
            ) : null}
            {offer.kind === "needs_pdf" ? (
              <p className="doc-side-note">
                <Icon id="info" size={16} />
                {words.approveNeedsPdf}
              </p>
            ) : null}
            {refused ? (
              <p className="doc-side-note is-problem" role="alert">
                <Icon id="alert" size={16} />
                {refused}
              </p>
            ) : null}
            {offer.kind === "approve" && approve ? (
              <ApproveVersion
                number={approve.number}
                newer={offer.newer}
                replaces={replacementNote(detail.versions, approve.versionId)}
                busy={approving}
                filled={filled === "approve"}
                onApprove={() => void approveShown(approve, offer.digest)}
              />
            ) : null}
            {kept !== undefined && showsKeepOnPhones(detail, online) ? (
              <KeepOnPhones
                keep={kept}
                onChange={async (next) => {
                  const result = await api.keepOnPhones(documentId, next);
                  if (!result.ok) return words.keepFailed;
                  changed.current = true;
                  setKept(result.value);
                  return null;
                }}
              />
            ) : null}
            {detail.notes.length > 0 ? <Notes detail={detail} /> : null}
            {panel === "history" ? (
              <History
                detail={detail}
                shown={file?.id ?? null}
                issued={issuedVersionId}
                onPick={(v) => {
                  setRefusal(null);
                  setPicked(({ opening }) => ({
                    id: v.id,
                    opening: opening + 1,
                  }));
                }}
              />
            ) : null}
            {panel === "note" && file ? (
              <NoteForm
                online={online}
                version={file.number}
                note={note}
                setNote={setNote}
                sending={sending}
                onSend={async () => {
                  setSending(true);
                  const result = await api.note(documentId, {
                    version_id: file.id,
                    note,
                  });
                  setSending(false);
                  if (!result.ok) {
                    const e = result.error;
                    return e.error === "invalid" && "problem" in e
                      ? words.problems[e.problem]("note")
                      : words.noteFailed;
                  }
                  update(result.value);
                  go(null);
                  notify(words.noteSent, true);
                  return null;
                }}
                onCancel={() => openPanel(null)}
              />
            ) : null}
            {online && powers?.edit && !archived ? (
              panel === "archive" ? (
                <ArchiveConfirm
                  title={detail.title}
                  onCancel={() => setPanel(null)}
                  onArchive={async () => {
                    const result = await api.archive(documentId);
                    if (!result.ok) return words.archiveFailed;
                    changed.current = true;
                    notify(words.archivedToast(detail.title), true);
                    onClose(true);
                    return null;
                  }}
                />
              ) : (
                <button
                  ref={archiveRef}
                  type="button"
                  className="doc-archive"
                  onClick={() => openPanel("archive")}
                >
                  <Icon id="archive" size={16} />
                  {words.archive}
                </button>
              )
            ) : null}
          </aside>
        ) : null}
      </div>
      {leave && file ? (
        <LeaveDialog
          intro={words.discardNote(file.number)}
          onStay={() => setLeave(null)}
          onLeave={() => {
            setLeave(null);
            go(leave.to);
          }}
        />
      ) : null}
      {uploading && detail ? (
        <AddDocument
          version={{ title: detail.title }}
          maxBytes={detail.max_file_bytes}
          online={online}
          ports={() => api.uploadTo({ kind: "version", documentId })}
          onClose={async (title) => {
            setUploading(false);
            if (!title) return;
            changed.current = true;
            setPicked(({ opening }) => ({ id: null, opening: opening + 1 }));
            const result = await api.detail(documentId);
            if (result.ok) {
              setDetail(result.value);
              const n = result.value.versions[0]?.number;
              if (n) notify(words.newVersionAdded(n), true);
            }
          }}
        />
      ) : null}
    </dialog>
  );
}

/**
 * The document page's More actions (#870), below 768px where the header's
 * actions fold into one ⋯: the same actions as the wide header, in its
 * order, then Archive (the side column's action, hidden there).
 */
function DocumentMoreActions({
  isOpen,
  onOpenChange,
  panel,
  canNote,
  canEdit,
  onPanel,
  onUpload,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  panel: Panel;
  canNote: boolean;
  canEdit: boolean;
  onPanel: (next: Panel) => void;
  onUpload: () => void;
}) {
  return (
    <MenuTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <button
        type="button"
        className="hum-btn hum-btn--secondary doc-more"
        aria-label={words.moreActions}
      >
        <Icon id="more" size={16} />
      </button>
      <Menu placement="bottom end" aria-label={words.moreActions}>
        <MenuItem
          id="history"
          icon="history"
          onAction={() => onPanel(panel === "history" ? null : "history")}
        >
          {words.versionHistory}
        </MenuItem>
        {canNote ? (
          <MenuItem
            id="note"
            icon="flag"
            onAction={() => onPanel(panel === "note" ? null : "note")}
          >
            {words.markNeedsUpdate}
          </MenuItem>
        ) : null}
        {canEdit ? (
          <MenuItem id="upload" icon="plus" onAction={onUpload}>
            {words.uploadNewVersion}
          </MenuItem>
        ) : null}
        {canEdit ? (
          <MenuItem
            id="archive"
            icon="archive"
            onAction={() => onPanel("archive")}
          >
            {words.archive}
          </MenuItem>
        ) : null}
      </Menu>
    </MenuTrigger>
  );
}

/** What the version on screen or in a row is, as words after its own line. */
function VersionWords({
  list,
}: {
  list: readonly (string | false | null | undefined)[];
}) {
  return list
    .filter((word) => typeof word === "string")
    .map((word) => (
      <span key={word}>
        {" · "}
        <span className="doc-version-word">{word}</span>
      </span>
    ));
}

function Retry({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="doc-viewer-error" role="status">
      <Icon id="alert" size={24} />
      <p>{text}</p>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={onRetry}
      >
        {words.tryAgain}
      </button>
    </div>
  );
}

type Zoom = number | "fit";

/**
 * PDFs use the browser's own viewer (page, fit and zoom); images get Fit and
 * zoom here. A file opened by the person who may approve it (`reading`) goes
 * through `ApprovalFile` instead: the browser's PDF viewer can't tell Hum
 * whether it showed the file or its own error page, and an image cut short
 * still loads. A PM's imported safety text always goes through it. `report`
 * hears when this version opens, is drawn on screen,
 * or fails; the browser's PDF viewer never says drawn. `downloadFilled` is
 * false while the document has another filled button (`filledAction`).
 */
export function Viewer({
  file,
  reading,
  report,
  downloadFilled = true,
}: {
  file: DocumentFile;
  reading: boolean;
  report: (report: ViewerReport) => void;
  downloadFilled?: boolean;
}) {
  const view = fileViewOf(file);
  const framed = view === "pdf" && !reading;
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pdfReady, setPdfReady] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const src = retryCount
    ? `${contentPath(file.id)}?try=${retryCount}`
    : contentPath(file.id);
  const drawn = useCallback(
    (digest: string) => {
      setLoaded(true);
      report({ kind: "rendered", versionId: file.id, digest });
    },
    [file.id, report],
  );
  const fail = useCallback(() => {
    setFailed(true);
    report({ kind: "failed", versionId: file.id });
  }, [file.id, report]);
  useLayoutEffect(() => {
    report({ kind: "opening", versionId: file.id });
  }, [file.id, report]);
  const retry = () => {
    report({ kind: "opening", versionId: file.id });
    setFailed(false);
    setLoaded(false);
    setPdfReady(false);
    setRetryCount((n) => n + 1);
  };

  useEffect(() => {
    if (!framed) return;
    const request = new AbortController();
    void humFetch(src, {
      method: "HEAD",
      headers: { range: "bytes=0-0" },
      signal: request.signal,
    })
      .then((response) => {
        if (
          response.ok &&
          response.headers.get("content-type") === "application/pdf"
        )
          setPdfReady(true);
        else fail();
      })
      .catch(() => {
        if (!request.signal.aborted) fail();
      });
    return () => request.abort();
  }, [src, framed, fail]);

  if (view === "download")
    return (
      <div className="doc-download-only">
        <Icon id="doc" size={24} />
        <p className="doc-title">{file.file_name}</p>
        <p className="doc-muted">{words.downloadOnly}</p>
        <a
          className={downloadFilled ? "hum-btn" : "hum-btn hum-btn--secondary"}
          href={contentPath(file.id, true)}
          download={file.file_name}
        >
          <Icon id="download" size={16} />
          {words.download}
        </a>
      </div>
    );

  if (framed)
    return (
      <div className="doc-viewer">
        {failed ? <Retry text={words.viewerFailed} onRetry={retry} /> : null}
        {loaded || failed ? null : (
          <div className="doc-viewer-skeleton" aria-hidden="true" />
        )}
        {pdfReady && !failed ? (
          <iframe
            className="doc-pdf"
            title={file.file_name}
            src={`${src}#view=FitH&navpanes=0`}
            onLoad={() => setLoaded(true)}
            onError={fail}
          />
        ) : null}
      </div>
    );

  const index =
    zoom === "fit" ? -1 : ZOOMS.indexOf(zoom as (typeof ZOOMS)[number]);
  const step = (by: 1 | -1) => {
    const from = index === -1 ? ZOOMS.indexOf(100) : index;
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, from + by))];
    if (next) setZoom(next);
  };
  return (
    <div className="doc-viewer">
      <div className="doc-zoom" role="toolbar" aria-label={file.file_name}>
        <ButtonGroup role="presentation">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-pressed={zoom === "fit"}
            onClick={() => setZoom("fit")}
          >
            {words.fit}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={words.zoomOut}
            onClick={() => step(-1)}
          >
            −
          </button>
          <span className="doc-zoom-level" aria-live="polite">
            {words.zoomLevel(zoom === "fit" ? 100 : zoom)}
          </span>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={words.zoomIn}
            onClick={() => step(1)}
          >
            +
          </button>
        </ButtonGroup>
      </div>
      <div
        className={view === "image" ? "doc-image-frame" : "doc-pages-frame"}
        // A Tab stop, to read long text to its end from the keyboard.
        {...(view === "text" && {
          role: "region",
          "aria-label": file.file_name,
          tabIndex: 0,
        })}
      >
        {failed ? (
          <Retry text={words.viewerFailed} onRetry={retry} />
        ) : (
          <>
            {loaded ? null : (
              <div className="doc-viewer-skeleton" aria-hidden="true" />
            )}
            {view === "text" ? (
              <ImportedText
                key={retryCount}
                file={file}
                src={src}
                zoom={zoom}
                onDrawn={drawn}
                onFailed={fail}
              />
            ) : view === "pdf" ? (
              <ApprovalPdf
                key={retryCount}
                file={file}
                src={src}
                zoom={zoom}
                onDrawn={drawn}
                onFailed={fail}
              />
            ) : reading ? (
              <ApprovalImage
                key={retryCount}
                file={file}
                src={src}
                zoom={zoom}
                onDrawn={drawn}
                onFailed={fail}
              />
            ) : (
              <img
                className={
                  zoom === "fit" ? "doc-image doc-image--fit" : "doc-image"
                }
                style={zoom === "fit" ? undefined : { width: `${zoom}%` }}
                src={src}
                alt={file.file_name}
                onLoad={() => setLoaded(true)}
                onError={fail}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Notes({ detail }: { detail: DocumentDetail }) {
  return (
    <section className="doc-open-notes" aria-label={words.needsUpdate}>
      <p className="doc-note-head">
        <Icon id="alert" size={16} />
        <span className="doc-needs-update">{words.needsUpdate}</span>
        <span>{words.notesTitle(detail.notes.length)}</span>
      </p>
      <ul className="doc-notes">
        {detail.notes.map((n) => (
          <li key={n.id}>
            <p className="doc-note-text">{n.note}</p>
            <p className="doc-muted">
              {words.noteAgainst(n.version_number, n.created_by_name)}
            </p>
          </li>
        ))}
      </ul>
      <p className="doc-muted">{words.notesSettle}</p>
    </section>
  );
}

function History({
  detail,
  shown,
  issued,
  onPick,
}: {
  detail: DocumentDetail;
  shown: string | null;
  issued: string | null;
  onPick: (file: DocumentFile) => void;
}) {
  const headingId = useId();
  return (
    <section className="doc-history" aria-labelledby={headingId}>
      <h3 id={headingId}>{words.versionHistory}</h3>
      <ul>
        {detail.versions.map((v, i) => (
          <li key={v.id}>
            <button
              type="button"
              className="doc-version-row"
              aria-current={v.id === shown ? "true" : undefined}
              aria-label={words.openVersion(v.number)}
              onClick={() => onPick(v)}
            >
              <span className="doc-version">{words.version(v.number)}</span>
              <span className="doc-text">
                <span className="doc-title">{v.file_name}</span>
                <span className="doc-muted">
                  {words.versionBy(
                    v,
                    new Date(v.verified_at).toLocaleDateString(),
                  )}
                  <VersionWords
                    list={[
                      i === 0 &&
                        showsNewestTag(detail.versions, issued) &&
                        words.newest,
                      v.id === issued && words.issuedWithWorkOrder,
                    ]}
                  />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoteForm({
  version,
  note,
  setNote,
  sending,
  online,
  onSend,
  onCancel,
}: {
  version: number;
  note: string;
  setNote: (value: string) => void;
  sending: boolean;
  online: boolean;
  /** Answers the problem to show, or null once sent. */
  onSend: () => Promise<string | null>;
  onCancel: () => void;
}) {
  const fieldId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="doc-note-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const local = documentTextProblem(note, MAX_DOCUMENT_NOTE);
        if (local) return setProblem(words.problems[local]("note"));
        if (!sending && online) setProblem(await onSend());
      }}
    >
      <label htmlFor={fieldId} className="hum-label">
        {words.noteLabel} · {words.version(version)}
      </label>
      <textarea
        id={fieldId}
        className="hum-input doc-textarea"
        value={note}
        disabled={sending}
        rows={4}
        // biome-ignore lint/a11y/noAutofocus: the person just asked to write a note
        autoFocus
        aria-invalid={problem !== null}
        aria-describedby={
          problem ? `${fieldId}-error ${fieldId}-help` : `${fieldId}-help`
        }
        onChange={(e) => {
          setNote(e.target.value);
          setProblem(null);
        }}
      />
      {problem ? (
        <p id={`${fieldId}-error`} className="hum-field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <p id={`${fieldId}-help`} className="doc-help">
        {words.noteHelp}
      </p>
      {showsSend(online, sending) ? null : (
        <p className="doc-help doc-offline" role="status">
          <Icon id="wifi-off" size={16} />
          {words.noteNoConnection}
        </p>
      )}
      <div className="doc-dialog-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onCancel}
          disabled={sending}
        >
          {words.cancel}
        </button>
        {showsSend(online, sending) ? (
          <button
            type="submit"
            className="hum-btn"
            aria-busy={sending}
            disabled={sending}
          >
            {sending ? (
              <span className="hum-spinner" aria-hidden="true" />
            ) : null}
            {words.sendNote}
          </button>
        ) : null}
      </div>
    </form>
  );
}

function ArchiveConfirm({
  title,
  onArchive,
  onCancel,
}: {
  title: string;
  onArchive: () => Promise<string | null>;
  onCancel: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();
  useEffect(() => cancelRef.current?.focus(), []);
  // Inside the document dialog no dialog opens over another (DESIGN.md
  // Dialogs (web), exception 1): this confirmation keeps a dialog's parts.
  return (
    <section
      className="doc-archive-confirm"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        if (!busy) onCancel();
      }}
    >
      <p id={titleId} className="hum-type-title-section">
        {words.archiveTitle}
      </p>
      <p id={bodyId} className="doc-muted">
        {words.archiveBody(title)}
      </p>
      {problem ? (
        <p className="hum-field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="doc-dialog-actions">
        <button
          ref={cancelRef}
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {words.cancel}
        </button>
        <button
          type="button"
          className="hum-btn is-destructive"
          aria-busy={busy}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setProblem(await onArchive());
            setBusy(false);
          }}
        >
          {words.archive}
        </button>
      </div>
    </section>
  );
}

function ApproveVersion({
  number,
  newer,
  replaces,
  busy,
  filled,
  onApprove,
}: {
  number: number;
  newer: number | null;
  replaces: string | null;
  busy: boolean;
  /** False while the note form holds the one filled button. */
  filled: boolean;
  onApprove: () => void;
}) {
  return (
    <section className="doc-approve" aria-label={words.approve(number)}>
      <p className="doc-approve-title">
        <Icon id="clock" size={16} />
        {words.waitingForApproval(number)}
      </p>
      <p className="doc-muted">{words.approveBody(number)}</p>
      {newer !== null ? (
        <p className="doc-muted">{words.approveNewer(newer, number)}</p>
      ) : null}
      {replaces !== null ? <p className="doc-muted">{replaces}</p> : null}
      <div className="doc-dialog-actions">
        <button
          type="button"
          className={filled ? "hum-btn" : "hum-btn hum-btn--secondary"}
          disabled={busy}
          aria-busy={busy}
          onClick={onApprove}
        >
          <Icon id="approval" size={16} />
          {words.approve(number)}
        </button>
      </div>
    </section>
  );
}

function KeepOnPhones({
  keep,
  onChange,
}: {
  keep: boolean;
  onChange: (keep: boolean) => Promise<string | null>;
}) {
  const helpId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="doc-keep">
      <Switch
        labelPlacement="start"
        aria-describedby={problem ? `${helpId}-error ${helpId}` : helpId}
        isBusy={busy}
        isSelected={keep}
        isDisabled={busy}
        onChange={async (on) => {
          setBusy(true);
          setProblem(await onChange(on));
          setBusy(false);
        }}
      >
        <span className="doc-title">{words.keepOnPhones}</span>
      </Switch>
      {problem ? (
        <p id={`${helpId}-error`} className="hum-field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <p id={helpId} className="doc-muted">
        {words.keepHelp}
      </p>
    </div>
  );
}
