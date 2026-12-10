import {
  type DocumentSummary,
  type WorkOrderDocuments as Documents,
  documentFileLine,
  type InstructionRow,
  type VersionRef,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import type { DocumentsApi } from "../documents-api.ts";
import { words } from "../documents-copy.ts";
import {
  documentIconOf,
  type ListEvent,
  type ListState,
  nextListState,
  pendingRead,
  shownList,
} from "../documents-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import {
  approvalOf,
  instructionRowView,
  sectionActions,
  useVersionRefusal,
} from "../work-order-documents-model.ts";
import { AddDocument } from "./AddDocument.tsx";
import { DocumentDialog } from "./DocumentDialog.tsx";
import { Chips, Group, ListError, SkeletonRows } from "./DocumentsSection.tsx";

function reducer(state: ListState<Documents>, event: ListEvent<Documents>) {
  return nextListState(state, event);
}

type Opened = {
  id: string;
  version?: string;
  issued?: string | null;
  keep?: boolean;
};

type Confirm = {
  rowId: string;
  seen: string;
  from: number;
  to: VersionRef;
  problem: string | null;
  busy: boolean;
};

/**
 * Instructions and documents on a work order (#173): its work instructions
 * first, then its asset's technical documents by source, with Use vN and
 * Add work instruction for the roles that have them, online only. An
 * approver opens the waiting version from its row; Approve vN is in the
 * open document, beside the rendered file.
 */
export function WorkOrderDocuments({
  api,
  workOrderId,
  code,
  online,
  locked,
  notify,
}: {
  api: DocumentsApi;
  workOrderId: string;
  code: string;
  online: boolean;
  /** Closed or Cancelled: no new instructions. */
  locked: boolean;
  notify: (text: string, done?: boolean) => void;
}) {
  const headingId = useId();
  const [state, dispatch] = useReducer(reducer, { kind: "loading" });
  const [open, setOpen] = useState<Opened | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [refused, setRefused] = useState<Record<string, string>>({});

  const read = useRef(pendingRead(online));
  useEffect(() => read.current.online(online), [online]);

  const refresh = useCallback(async () => {
    let result: Awaited<ReturnType<DocumentsApi["forWorkOrder"]>>;
    do {
      read.current.start();
      dispatch({ kind: "refresh" });
      result = await api.forWorkOrder(workOrderId);
    } while (!result.ok && read.current.failedReadAgain());
    dispatch(
      result.ok ? { kind: "loaded", value: result.value } : { kind: "failed" },
    );
  }, [api, workOrderId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const list = shownList(state);
  const actions = list ? sectionActions(list.powers, online, locked) : null;
  const technical =
    list?.groups.reduce((n, g) => n + g.documents.length, 0) ?? 0;

  const useVersion = async (c: Confirm) => {
    setConfirm({ ...c, busy: true, problem: null });
    const result = await api.useVersion(workOrderId, c.rowId, {
      version_id: c.to.version_id,
      seen: c.seen,
    });
    if (result.ok) {
      setConfirm(null);
      dispatch({ kind: "loaded", value: result.value });
      notify(words.usedToast(code, c.to.number), true);
      return;
    }
    const refusal = useVersionRefusal(result.error, code);
    if (refusal.where === "confirm")
      return setConfirm({ ...c, busy: false, problem: refusal.text });
    setConfirm(null);
    setRefused((was) => ({ ...was, [c.rowId]: refusal.text }));
    void refresh();
  };

  const approval = open ? approvalOf(state, open.id) : null;
  const approve = async (versionId: string, number: number, digest: string) => {
    const result = await api.approve(versionId, digest);
    if (!result.ok) {
      void refresh();
      return result.error;
    }
    dispatch({ kind: "loaded", value: result.value });
    notify(words.approvedToast(number), true);
    setOpen(null);
    return null;
  };

  const openInstruction = (row: InstructionRow, version?: VersionRef) =>
    setOpen({
      id: row.id,
      version: version?.version_id ?? row.open.id,
      issued: row.state.kind === "issued" ? row.state.issued.id : null,
    });

  const openTechnical = (row: DocumentSummary) =>
    setOpen({ id: row.id, keep: row.keep_on_phones });

  return (
    <section className="doc-section wo-docs" aria-labelledby={headingId}>
      <div className="doc-section-head">
        <h2 id={headingId} className="hum-type-title-section">
          {words.instructionsAndDocuments}
        </h2>
      </div>
      {actions?.offlineNote ? (
        <div className="wo-note" role="status">
          <Icon id="wifi-off" size={16} />
          <p>{words.offlineNote}</p>
        </div>
      ) : null}
      {state.kind === "loading" ? <SkeletonRows /> : null}
      {state.kind === "failed" && list === null ? (
        <SectionLoadFailed
          title={words.loadFailedTitle}
          body={statesCopy.serverBody}
          offlineBody={words.loadOfflineBody}
          offline={!online}
          onRetry={() => void refresh()}
        />
      ) : null}
      {state.kind === "failed" && list !== null ? (
        <ListError kept onRetry={() => void refresh()} />
      ) : null}
      {list ? (
        <>
          <div className="doc-group">
            <div className="doc-section-head">
              <h3 className="hum-type-meta doc-subhead">
                {words.instructionsCount(list.instructions.length)}
              </h3>
              {actions?.add ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary doc-add"
                  onClick={() => setAdding(true)}
                >
                  <Icon id="plus" size={16} />
                  {words.addInstruction}
                </button>
              ) : null}
            </div>
            {list.instructions.length === 0 ? (
              <p className="doc-empty">{words.emptyInstructions}</p>
            ) : (
              <ul className="doc-rows">
                {list.instructions.map((row) => (
                  <Instruction
                    key={row.id}
                    row={row}
                    online={online}
                    code={code}
                    refused={refused[row.id] ?? null}
                    confirm={confirm?.rowId === row.id ? confirm : null}
                    onOpen={(version) => openInstruction(row, version)}
                    onUse={(to, from, seen) =>
                      setConfirm({
                        rowId: row.id,
                        seen,
                        from,
                        to,
                        problem: null,
                        busy: false,
                      })
                    }
                    onConfirm={(c) => void useVersion(c)}
                    onCancel={(c) => {
                      setConfirm(null);
                      if (c.problem) void refresh();
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
          <div className="doc-group">
            <h3 className="hum-type-meta doc-subhead">
              {words.technicalCount(technical)}
            </h3>
            {technical === 0 ? (
              <p className="doc-empty">{words.empty}</p>
            ) : (
              list.groups.map((group) => (
                <Group
                  key={group.source}
                  group={group}
                  level="h4"
                  onOpen={openTechnical}
                />
              ))
            )}
          </div>
        </>
      ) : null}
      {open ? (
        <DocumentDialog
          api={api}
          documentId={open.id}
          online={online}
          {...(open.version ? { version: open.version } : {})}
          issuedVersionId={open.issued ?? null}
          {...(open.keep === undefined ? {} : { keep: open.keep })}
          {...(approval
            ? {
                approve: {
                  ...approval,
                  onApprove: (digest: string) =>
                    approve(approval.versionId, approval.number, digest),
                },
              }
            : {})}
          notify={notify}
          onClose={(changed) => {
            setOpen(null);
            if (changed) void refresh();
          }}
        />
      ) : null}
      {adding && list ? (
        <AddDocument
          instruction
          ports={(title, safety) =>
            api.uploadTo({
              kind: "new",
              owner: { kind: "work_order", id: workOrderId },
              title,
              safety,
            })
          }
          maxBytes={list.max_file_bytes}
          online={online}
          onClose={(title) => {
            setAdding(false);
            if (title) {
              notify(words.added(title), true);
              void refresh();
            }
          }}
        />
      ) : null}
    </section>
  );
}

function Instruction({
  row,
  online,
  code,
  refused,
  confirm,
  onOpen,
  onUse,
  onConfirm,
  onCancel,
}: {
  row: InstructionRow;
  online: boolean;
  code: string;
  refused: string | null;
  confirm: Confirm | null;
  onOpen: (version?: VersionRef) => void;
  onUse: (to: VersionRef, from: number, seen: string) => void;
  onConfirm: (c: Confirm) => void;
  onCancel: (c: Confirm) => void;
}) {
  const { muted, chips, waiting, summary } = instructionRowView(row, online);
  const toRead = waiting?.open ?? null;
  const use = summary?.use ?? null;
  const meta = documentFileLine(row.open);
  const issued = row.state.kind === "issued" ? row.state.issued : null;
  return (
    <li className={`doc-row doc-row--stack${muted ? " is-muted" : ""}`}>
      <button
        type="button"
        className="doc-row-main"
        data-document-row={row.id}
        aria-label={`${words.open(row.title)}, ${meta}`}
        onClick={() => onOpen()}
      >
        <span className="doc-icon">
          <Icon
            id={documentIconOf(row.open.file_name, row.open.mime_type)}
            size={18}
          />
        </span>
        <span className="doc-text">
          <span className="doc-title">{row.title}</span>
          <span className="doc-meta hum-type-telemetry">{meta}</span>
        </span>
        <span className="doc-chips">
          <Chips chips={chips} />
        </span>
        <span className="doc-trail" aria-hidden="true">
          <span className="doc-trail-button">{words.openShort}</span>
        </span>
      </button>
      {waiting ? (
        <div className="doc-subline">
          <Icon id="approval" size={14} />
          <span>{waiting.text}</span>
          {toRead ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary doc-subline-action"
              onClick={() => onOpen(toRead)}
            >
              {words.reviewVersion(toRead.number)}
            </button>
          ) : null}
          {waiting.needsPdf ? <span>{words.approveNeedsPdf}</span> : null}
        </div>
      ) : null}
      {issued && (use || refused) ? (
        <div className="doc-subline doc-version-summary">
          <Icon id="history" size={14} />
          <span className="hum-type-telemetry">
            {words.versionSummary(issued.number, use?.number ?? null)}
          </span>
          {use ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary doc-subline-action"
              onClick={() => onUse(use, issued.number, issued.id)}
            >
              {words.use(use.number)}
            </button>
          ) : null}
          {refused ? (
            <p className="doc-refused" role="alert">
              <Icon id="alert" size={14} />
              {refused}
            </p>
          ) : null}
        </div>
      ) : null}
      {confirm ? (
        <Modal
          width={480}
          title={words.useTitle(code, confirm.to.number)}
          intro={words.useBody(code, confirm.from, confirm.to.number)}
          busy={confirm.busy}
          onClose={() => onCancel(confirm)}
          onSubmit={(e) => {
            e.preventDefault();
            if (!confirm.busy && !confirm.problem && online) onConfirm(confirm);
          }}
          body={
            confirm.problem ? (
              <p className="hum-field-error" role="alert">
                {confirm.problem}
              </p>
            ) : null
          }
          note={null}
          actions={
            <>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={confirm.busy}
                onClick={() => onCancel(confirm)}
              >
                {confirm.problem
                  ? words.close
                  : words.keepVersion(confirm.from)}
              </button>
              {confirm.problem || !online ? null : (
                <button
                  type="submit"
                  className="hum-btn hum-btn--primary"
                  aria-busy={confirm.busy}
                  disabled={confirm.busy}
                >
                  {words.use(confirm.to.number)}
                </button>
              )}
            </>
          }
        />
      ) : null}
    </li>
  );
}
