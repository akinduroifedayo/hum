import {
  type DocumentOwnerKind,
  type DocumentSource,
  type DocumentSummary,
  documentFileLine,
  documentProvenance,
  technicalFileMatches,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import type { DocumentsApi, DocumentsResult } from "../documents-api.ts";
import { words } from "../documents-copy.ts";
import {
  contentPath,
  type DocumentsList,
  documentIconOf,
  groupTitle,
  type ListEvent,
  type ListState,
  nextListState,
  rowActionOf,
  shownList,
} from "../documents-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { type RowChip, technicalChips } from "../work-order-documents-model.ts";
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

/** Geometry-matched loading rows. */
export function SkeletonRows({ issued = false }: { issued?: boolean }) {
  const placeholder = (
    <>
      <span className="doc-icon" />
      <span className="doc-text">
        <span className="doc-title">
          <span className="doc-bar doc-bar--title" />
        </span>
        <span className="doc-meta hum-type-telemetry">
          <span className="doc-bar doc-bar--meta" />
        </span>
      </span>
    </>
  );
  return (
    <ul className="doc-rows" aria-busy="true" aria-label={words.loading}>
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <li
          key={`skeleton-${i}`}
          className={`doc-row doc-row--skeleton${issued ? " doc-row--stack doc-row--issued-skeleton" : ""}`}
          aria-hidden="true"
        >
          {issued ? (
            <div className="doc-row-main">
              {placeholder}
              <span className="doc-chips">
                <span className="doc-tag" />
              </span>
              <span className="doc-trail">
                <span className="doc-trail-button" />
              </span>
            </div>
          ) : (
            placeholder
          )}
        </li>
      ))}
    </ul>
  );
}

/** A failed load or refresh; a failed refresh keeps the last list. */
export function ListError({
  kept,
  onRetry,
}: {
  kept: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="doc-error" role="status">
      <Icon id="alert" size={16} />
      <span>{kept ? words.refreshFailed : words.loadFailed}</span>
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

/** Status chips; one without an icon is a neutral word chip. */
export function Chips({ chips }: { chips: readonly RowChip[] }) {
  return chips.map((chip) =>
    chip.attention ? (
      <Badge key={chip.label} color="amber" icon={chip.icon ?? undefined}>
        {chip.label}
      </Badge>
    ) : (
      <span key={chip.label} className="doc-tag">
        {chip.icon ? <Icon id={chip.icon} size={14} /> : null}
        {chip.label}
      </span>
    ),
  );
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
  online,
  notify,
}: {
  api: DocumentsApi;
  owner: { kind: DocumentOwnerKind; id: string };
  heading: string;
  load: () => Promise<DocumentsResult<DocumentsList>>;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
}) {
  const headingId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const [state, dispatch] = useReducer(reducer, { kind: "loading" });
  const [open, setOpen] = useState<DocumentSummary | null>(null);
  const [adding, setAdding] = useState(false);
  const request = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useCallback(async () => {
    const current = ++request.current;
    dispatch({ kind: "refresh" });
    const result = await loadRef.current();
    if (current !== request.current) return;
    if (
      !result.ok &&
      (result.error.error === "not_allowed" ||
        result.error.error === "not_found" ||
        (result.error.error === "server_error" &&
          [401, 403, 404].includes(result.error.status)))
    ) {
      setOpen(null);
      setAdding(false);
      dispatch({ kind: "denied" });
      return;
    }
    dispatch(
      result.ok ? { kind: "loaded", value: result.value } : { kind: "failed" },
    );
  }, []);

  useEffect(() => {
    void owner.id;
    void refresh();
    const timer =
      owner.kind === "part"
        ? window.setInterval(() => {
            if (!document.hidden && navigator.onLine) void refresh();
          }, 5000)
        : undefined;
    return () => {
      ++request.current;
      window.clearInterval(timer);
    };
  }, [owner.kind, owner.id, refresh]);

  const list = shownList(state);
  const count = list?.count ?? 0;

  return (
    <section
      ref={sectionRef}
      className="doc-section"
      aria-labelledby={headingId}
    >
      <div className="doc-section-head">
        <h2 id={headingId} className="hum-type-title-section">
          {heading}
          {list ? <span className="at-count">{count}</span> : null}
        </h2>
        {online && list?.powers.edit ? (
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
      {state.kind === "loading" ? <SkeletonRows /> : null}
      {state.kind === "failed" ? (
        <ListError kept={list !== null} onRetry={() => void refresh()} />
      ) : null}
      {list && count === 0 ? <p className="doc-empty">{words.empty}</p> : null}
      {list && count > 0 ? (
        <DocumentGroups groups={list.groups} onOpen={setOpen} />
      ) : null}
      {open ? (
        <DocumentDialog
          api={api}
          documentId={open.id}
          online={online}
          keep={open.keep_on_phones}
          notify={notify}
          onClose={(changed) => {
            const closedId = open.id;
            setOpen(null);
            if (changed) void refresh();
            requestAnimationFrame(() => {
              sectionRef.current
                ?.querySelector<HTMLElement>(
                  `[data-document-row="${CSS.escape(closedId)}"]`,
                )
                ?.focus();
            });
          }}
        />
      ) : null}
      {adding && list ? (
        <AddDocument
          ports={(title) => api.uploadTo({ kind: "new", owner, title })}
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

export function DocumentGroups({
  groups,
  level,
  onOpen,
}: {
  groups: DocumentsList["groups"];
  level?: "h3" | "h4";
  onOpen: (row: DocumentSummary) => void;
}) {
  const [query, setQuery] = useState("");
  const total = groups.reduce((n, g) => n + g.documents.length, 0);
  const visible = query.trim()
    ? groups
        .map((group) => ({
          ...group,
          documents: group.documents.filter((row) =>
            technicalFileMatches(query, row.title, row.owner, row.newest),
          ),
        }))
        .filter((group) => group.documents.length)
    : groups;
  const count = visible.reduce((n, g) => n + g.documents.length, 0);
  return (
    <>
      {total >= 4 || query ? (
        <div className="doc-search">
          <RecordSearch
            label={words.findFile}
            query={query}
            onChange={setQuery}
          />
          <span role="status">
            {count ? `${count} / ${total}` : words.noFiles}
          </span>
        </div>
      ) : null}
      {visible.map((group) => (
        <Group
          key={group.source ?? "own"}
          group={group}
          level={level}
          onOpen={onOpen}
        />
      ))}
    </>
  );
}

function Group({
  group,
  level: Heading = "h3",
  onOpen,
}: {
  group: DocumentsList["groups"][number];
  level?: "h3" | "h4";
  onOpen: (row: DocumentSummary) => void;
}) {
  const headingId = useId();
  return (
    <div className="doc-group">
      {group.source ? (
        <Heading id={headingId} className="doc-group-title hum-type-meta">
          {groupTitle({ source: group.source, documents: group.documents })}
          <span className="hum-type-telemetry">
            {" "}
            · {group.documents.length}
          </span>
        </Heading>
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
            onOpen={() => onOpen(row)}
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
  const chips = technicalChips(row);
  const file = source
    ? documentProvenance(row, source)
    : row.owner.kind === "part"
      ? words.partFile(row.owner.name, documentFileLine(row.newest))
      : documentFileLine(row.newest);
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
        <span className="doc-meta hum-type-telemetry">{file}</span>
      </span>
      <span className="doc-chips">
        <Chips chips={chips} />
      </span>
    </>
  );
  return (
    <li className="doc-row">
      <button
        type="button"
        className="doc-row-main"
        data-document-row={row.id}
        onClick={onOpen}
      >
        {body}
        {action === "open" ? (
          <span className="doc-trail">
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
