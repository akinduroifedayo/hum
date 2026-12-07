import {
  type DocumentOwnerKind,
  type DocumentSource,
  type DocumentSummary,
  documentFileLine,
  documentProvenance,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import type { DocumentsApi, DocumentsResult } from "../documents-api.ts";
import { words } from "../documents-copy.ts";
import {
  contentPath,
  type DocumentsList,
  documentIconOf,
  type ListEvent,
  type ListState,
  needsUpdate,
  nextListState,
  rowActionOf,
  shownList,
} from "../documents-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { AddDocument } from "./AddDocument.tsx";
import { DocumentDialog } from "./DocumentDialog.tsx";

export type { DocumentsList };

const SKELETON_ROWS = 3;

function reducer(
  state: ListState<DocumentsList>,
  event: ListEvent<DocumentsList>,
) {
  return nextListState(state, event);
}

/**
 * A `Documents · N` or `Technical documents · N` section (149-09, 149-10,
 * 149-11): rows by source, each opening inside Hum or downloading, with
 * the add action only for editors (Foundation rule 14).
 */
export function DocumentsSection({
  api,
  owner,
  heading,
  load,
  notify,
}: {
  api: DocumentsApi;
  owner: { kind: DocumentOwnerKind; id: string };
  heading: (count: number) => string;
  load: () => Promise<DocumentsResult<DocumentsList>>;
  notify: (text: string, done?: boolean) => void;
}) {
  const headingId = useId();
  const [state, dispatch] = useReducer(reducer, { kind: "loading" });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useCallback(async () => {
    dispatch({ kind: "refresh" });
    const result = await loadRef.current();
    dispatch(
      result.ok ? { kind: "loaded", value: result.value } : { kind: "failed" },
    );
  }, []);

  useEffect(() => {
    void owner.kind;
    void owner.id;
    void refresh();
  }, [owner.kind, owner.id, refresh]);

  const list = shownList(state);
  const count = list?.count ?? 0;

  return (
    <section className="doc-section" aria-labelledby={headingId}>
      <div className="doc-section-head">
        <h2 id={headingId} className="hum-type-title-section">
          {list ? heading(count) : heading(0).replace(/ · 0$/, "")}
        </h2>
        {list?.powers.edit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary doc-add"
            onClick={() => setAdding(true)}
          >
            <Icon id="plus" size={16} />
            {words.add}
          </button>
        ) : null}
      </div>
      {state.kind === "loading" ? (
        <ul className="doc-rows" aria-busy="true" aria-label={words.loading}>
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <li
              key={`skeleton-${i}`}
              className="doc-row doc-row--skeleton"
              aria-hidden="true"
            >
              <span className="doc-icon" />
              <span className="doc-text">
                <span className="doc-bar doc-bar--title" />
                <span className="doc-bar doc-bar--meta" />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {state.kind === "failed" ? (
        <div className="doc-error" role="status">
          <Icon id="alert" size={16} />
          <span>{list ? words.refreshFailed : words.loadFailed}</span>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => void refresh()}
          >
            {words.tryAgain}
          </button>
        </div>
      ) : null}
      {list && count === 0 ? <p className="doc-empty">{words.empty}</p> : null}
      {list?.groups.map((group) => (
        <Group key={group.source ?? "own"} group={group} onOpen={setOpen} />
      ))}
      {open ? (
        <DocumentDialog
          api={api}
          documentId={open}
          notify={notify}
          onClose={(changed) => {
            setOpen(null);
            if (changed) void refresh();
          }}
        />
      ) : null}
      {adding && list ? (
        <AddDocument
          ports={(title) => api.uploadTo({ kind: "new", owner, title })}
          maxBytes={list.max_file_bytes}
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

function Group({
  group,
  onOpen,
}: {
  group: DocumentsList["groups"][number];
  onOpen: (id: string) => void;
}) {
  const headingId = useId();
  return (
    <div className="doc-group">
      {group.source ? (
        <h3 id={headingId} className="doc-group-title hum-type-meta">
          {words.sources[group.source]}
          <span className="hum-type-telemetry">
            {" "}
            · {group.documents.length}
          </span>
        </h3>
      ) : null}
      <ul
        className="doc-rows"
        aria-labelledby={group.source ? headingId : undefined}
      >
        {group.documents.map((row) => (
          <Row
            key={row.id}
            row={row}
            source={group.source}
            onOpen={() => onOpen(row.id)}
          />
        ))}
      </ul>
    </div>
  );
}

function Row({
  row,
  source,
  onOpen,
}: {
  row: DocumentSummary;
  source: DocumentSource | null;
  onOpen: () => void;
}) {
  const action = rowActionOf(row);
  const file = source
    ? documentProvenance(row, source)
    : documentFileLine(row.newest);
  const meta = `${file} · ${words.onlineOnly}`;
  const body = (
    <>
      <span className="doc-icon">
        <Icon
          id={documentIconOf(row.newest.file_name, row.newest.mime_type)}
          size={18}
        />
      </span>
      <span className="doc-text">
        <span className="doc-title">{row.title}</span>
        <span className="doc-meta hum-type-telemetry">{meta}</span>
      </span>
      {needsUpdate(row) ? (
        <span className="doc-badge">
          <Icon id="warning" size={14} />
          {words.needsUpdate}
        </span>
      ) : null}
    </>
  );
  return (
    <li className="doc-row">
      <button
        type="button"
        className="doc-row-main"
        data-document-row={row.id}
        aria-label={`${words.open(row.title)}, ${meta}`}
        onClick={onOpen}
      >
        {body}
        {action === "open" ? (
          <span className="doc-trail" aria-hidden="true">
            <span className="doc-trail-button">{words.openShort}</span>
          </span>
        ) : null}
      </button>
      {action === "download" ? (
        <a
          className="hum-btn hum-btn--secondary doc-download"
          href={contentPath(row.newest.id, true)}
          download={row.newest.file_name}
          aria-label={words.downloadTitle(row.title)}
        >
          <Icon id="download" size={16} />
          <span>{words.download}</span>
        </a>
      ) : null}
    </li>
  );
}
