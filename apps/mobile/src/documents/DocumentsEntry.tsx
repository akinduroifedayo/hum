import { t } from "@hum/i18n/mobile";
import {
  type DocumentDetail,
  type DocumentOwner,
  type DocumentSummary,
  documentFileLine,
  documentPowersIn,
  documentViewOf,
  mayHere,
  type Session,
  spokenText,
  type TechnicalOwnerKind,
  technicalFileMatches,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Section } from "../asset-types/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { SkeletonBars } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { PageTitle, ScreenBar, useArrivalFocus } from "../sites/ui";
import { documentsApi } from "./api.ts";
import { DocumentNoteForm, UploadDocumentForm } from "./DocumentForms";
import { DocumentViewer } from "./DocumentViewer";
import {
  documentCopy as copy,
  documentEditActions,
  documentList,
  fileIcon,
  groupTitles,
  summaryToOfflineDetail,
  type TechnicalDocumentSource,
  technicalDocumentDetail,
  technicalRowAvailability,
} from "./model.ts";
import {
  cacheDocumentDetail,
  cachedDocumentDetail,
  cachedOwnerDocuments,
  cacheOwnerDocuments,
  clearCachedDocumentDetail,
  clearCachedOwnerDocuments,
  discardOfflineDocumentNote,
  noteStateLabel,
  offlineNoteCopy,
  replayOfflineDocumentNotes,
  useOfflineDocumentNotes,
} from "./offline-notes.ts";
import {
  localFileFor,
  retryPhoneCopies,
  usePhoneCopy,
} from "./phone-copies.ts";
import {
  DocumentMeta,
  DocumentProblem,
  DocumentRow,
  DocumentSearch,
  documentStyles,
} from "./ui";
import { workOrderDocumentsCopy } from "./work-order-documents.ts";

type DocumentsContext = {
  api: ReturnType<typeof documentsApi>;
  online: boolean;
  session: Session;
};

const Access = createContext<DocumentsContext | null>(null);

export function DocumentsAccess({
  server,
  token,
  online,
  session,
  children,
}: {
  server: string;
  token: string;
  online: boolean;
  session: Session;
  children: React.ReactNode;
}) {
  const api = useMemo(() => documentsApi(server, token), [server, token]);
  useEffect(() => {
    if (online) replayOfflineDocumentNotes();
  }, [online]);
  return (
    <Access.Provider value={{ api, online, session }}>
      {children}
    </Access.Provider>
  );
}

export function useDocumentsApi() {
  return useContext(Access)?.api;
}

export function useDocumentsAccess() {
  return useContext(Access);
}

export function DocumentsEntry({
  owner,
}: {
  owner: DocumentOwner<TechnicalOwnerKind>;
}) {
  const access = useContext(Access);
  if (!access) return null;
  const open =
    owner.kind === "asset_type"
      ? documentPowersIn(access.session, owner.kind).open
      : mayHere(access.session, "readSiteRecords");
  return open ? (
    <RecordDocuments
      key={`${access.session.currentSiteCode}:${owner.kind}:${owner.id}`}
      owner={owner}
      access={access}
    />
  ) : null;
}

type List = ReturnType<typeof documentList>;
type Route =
  | { kind: "list" }
  | { kind: "add" }
  | { kind: "document"; id: string; version?: string }
  | { kind: "history"; id: string }
  | { kind: "replace"; id: string }
  | {
      kind: "note";
      id: string;
      version: string;
      initialNote?: string;
      replacingNoteId?: string;
    };

function TechnicalDocumentRow({
  row,
  source,
  online,
  showNeedsUpdate,
  onPress,
}: {
  row: DocumentSummary;
  source: TechnicalDocumentSource;
  online: boolean;
  showNeedsUpdate: boolean;
  onPress: () => void;
}) {
  const phoneCopy = usePhoneCopy(row.newest.id);
  const availability = technicalRowAvailability(phoneCopy, online);
  const canDownload =
    (online || phoneCopy.kind === "on_phone") &&
    documentViewOf(row.newest.mime_type) === "download";
  return (
    <DocumentRow
      grouped
      title={row.title}
      detail={technicalDocumentDetail(row, source)}
      availability={availability}
      icon={fileIcon(row.newest)}
      trailing={canDownload ? copy.download : undefined}
      badge={showNeedsUpdate ? copy.needsUpdate : undefined}
      onPress={onPress}
    />
  );
}

/**
 * The bar of both Documents flows on a pushed screen (#717): Back to the
 * screen underneath and the sync pill. No title, which stays in the content,
 * and no More: neither flow has overflow actions.
 */
export function DocumentsBar({
  back,
}: {
  back: { label: string; disabled?: boolean; onPress: () => void };
}) {
  return <ScreenBar kind="screen" title={null} back={back} />;
}

function RecordDocuments({
  owner,
  access: { api, online, session },
}: {
  owner: DocumentOwner<TechnicalOwnerKind>;
  access: DocumentsContext;
}) {
  const { colors, reduceMotion } = useShell();
  const [discardFailed, setDiscardFailed] = useState(false);
  const siteCode = session.currentSiteCode;
  const [list, setList] = useState<List | null>(() => {
    const cached = cachedOwnerDocuments(siteCode, owner.kind, owner.id);
    return cached ? documentList(cached) : null;
  });
  const [listError, setListError] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [keepError, setKeepError] = useState(false);
  const [keepBusy, setKeepBusy] = useState(false);
  // The record and visit whose load last failed: only that record's visit
  // shows it, so A's error never shows on B's first commit (#754).
  const [failedFor, setFailedFor] = useState<{
    id: string;
    visit: Route | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  // The route visit whose document load last settled, tagged when the load
  // started (#754).
  const [settledFor, setSettledFor] = useState<Route | null>(null);
  const listRequest = useRef(0);
  const documentRequest = useRef(0);
  const listScroll = useRef(0);
  const route = routes.at(-1);
  const routeNow = useRef(route);
  routeNow.current = route;
  const documentId = route && "id" in route ? route.id : null;
  const localNotes = useOfflineDocumentNotes(documentId ?? "", siteCode);
  const cachedDetail = useMemo(() => {
    if (!documentId) return null;
    const saved = cachedDocumentDetail(siteCode, documentId);
    if (!list) return null;
    const summary = list.groups
      .flatMap((group) => group.documents)
      .find((item) => item.id === documentId);
    if (!summary?.newest.id) return null;
    if (saved && saved.versions[0]?.id === summary.newest.id)
      return { ...saved, powers: list.powers };
    return summaryToOfflineDetail(summary, list.powers, list.max_file_bytes);
  }, [documentId, list, siteCode]);
  const current = !online
    ? cachedDetail
    : document?.id === documentId
      ? document
      : null;
  const documentError =
    failedFor !== null &&
    failedFor.id === documentId &&
    (failedFor.visit === route || route?.kind !== "document");
  const localPowers = documentPowersIn(session, owner.kind);
  const openedPowers = documentPowersIn(
    session,
    current?.owner.kind ?? owner.kind,
  );
  const file =
    current && route && "version" in route && route.version
      ? current.versions.find((item) => item.id === route.version)
      : current?.versions[0];
  const canEdit =
    !!current &&
    !current.archived_at &&
    current.powers.edit &&
    (current.owner.kind === "part" || openedPowers.edit);
  const actions = documentEditActions(
    online,
    (owner.kind === "part" || localPowers.edit) && list?.powers.edit === true,
    canEdit,
  );
  const canNote =
    !!current &&
    !current.archived_at &&
    current.powers.note &&
    (current.owner.kind === "part" || openedPowers.note);
  const canKeepOnPhones =
    online &&
    !!current &&
    !current.archived_at &&
    current.powers.keep_on_phones &&
    (current.owner.kind === "part" || openedPowers.keep_on_phones);
  const back = () => {
    if (!busy) setRoutes((old) => old.slice(0, -1));
  };
  const push = (next: Route) => setRoutes((old) => [...old, next]);
  // TalkBack's focus on the title once per route visit (#754): at once when
  // the heading is final, or once this visit's own load settles. The list
  // waits for its first answer; a record waits for its own.
  const arrival = useArrivalFocus(
    route,
    online &&
      ((route?.kind === "document" && current === null) ||
        (route?.kind === "list" && list === null && !listError)),
    settledFor,
  );

  const refresh = useCallback(async () => {
    if (!online) {
      const cached = cachedOwnerDocuments(siteCode, owner.kind, owner.id);
      if (cached) setList(documentList(cached));
      // No connection is an outcome too: a list visit waiting on a load the
      // drop cut off settles on its offline heading.
      const top = routeNow.current;
      if (top?.kind === "list") setSettledFor(top);
      return;
    }
    const sequence = ++listRequest.current;
    setLoading(true);
    setListError(false);
    const answer =
      owner.kind === "asset"
        ? await api.asset(owner.id)
        : await api.owner(owner.kind, owner.id);
    if (sequence !== listRequest.current) return;
    if (answer.kind === "ok") {
      const top = routeNow.current;
      if (owner.kind === "part" && top && "documents" in answer.value) {
        if (
          ("id" in top &&
            !answer.value.documents.some((row) => row.id === top.id)) ||
          ((top.kind === "add" || top.kind === "replace") &&
            !answer.value.powers.edit) ||
          (top.kind === "note" && !answer.value.powers.note)
        ) {
          documentRequest.current++;
          setRoutes([]);
          setDocument(null);
          if ("id" in top) clearCachedDocumentDetail(siteCode, top.id);
        } else if (top.kind !== "add") {
          const powers = answer.value.powers;
          setDocument((prev) =>
            prev
              ? { ...prev, powers, notes: powers.edit ? prev.notes : [] }
              : null,
          );
        }
      }
      setList(documentList(answer.value));
      cacheOwnerDocuments(siteCode, owner.kind, owner.id, answer.value);
    } else if (
      answer.kind === "refused" &&
      (answer.error.error === "not_found" ||
        answer.error.error === "not_allowed")
    ) {
      documentRequest.current++;
      setRoutes([]);
      setList(null);
      setDocument(null);
      clearCachedOwnerDocuments(siteCode, owner.kind, owner.id);
      setListError(true);
    } else setListError(true);
    setLoading(false);
    // The list is the owner's, not a visit's: it settles the list visit on
    // top as it lands, never a document's own load.
    const top = routeNow.current;
    if (top?.kind === "list") setSettledFor(top);
  }, [api, online, owner.id, owner.kind, siteCode]);

  const load = useCallback(
    async (id: string) => {
      // The visit this load is for: the route on top as it starts.
      const visit = routeNow.current ?? null;
      setKeepError(false);
      if (!online) {
        const saved = cachedDocumentDetail(siteCode, id);
        if (saved) setDocument(saved);
        setSettledFor(visit);
        return;
      }
      const sequence = ++documentRequest.current;
      setFailedFor(null);
      const answer = await api.detail(id);
      if (sequence !== documentRequest.current) return;
      if (answer.kind === "ok") {
        setDocument(answer.value);
        cacheDocumentDetail(siteCode, answer.value);
      } else {
        if (
          answer.kind === "refused" &&
          (answer.error.error === "not_found" ||
            answer.error.error === "not_allowed")
        ) {
          setDocument((prev) => (prev?.id === id ? null : prev));
          clearCachedDocumentDetail(siteCode, id);
          if (owner.kind === "part") {
            setList(null);
            setRoutes([]);
            clearCachedOwnerDocuments(siteCode, owner.kind, owner.id);
            void refresh();
          }
        }
        setFailedFor({ id, visit });
      }
      setSettledFor(visit);
    },
    [api, online, siteCode, owner.kind, owner.id, refresh],
  );

  useEffect(() => {
    void refresh();
    const timer =
      online && owner.kind === "part"
        ? setInterval(() => void refresh(), 5000)
        : null;
    return () => {
      if (timer !== null) clearInterval(timer);
      listRequest.current++;
    };
  }, [refresh]);

  useEffect(() => {
    if (documentId) void load(documentId);
    return () => {
      documentRequest.current++;
    };
  }, [documentId, load]);

  async function toggleKeepOnPhones(id: string, next: boolean) {
    if (!online || keepBusy) return;
    setKeepBusy(true);
    setKeepError(false);
    const answer = await api.keepOnPhones(id, next);
    setKeepBusy(false);
    if (answer.kind === "ok") {
      setDocument((prev) =>
        prev && prev.id === id
          ? { ...prev, keep_on_phones: answer.value.keep_on_phones }
          : prev,
      );
      void refresh();
      retryPhoneCopies();
    } else {
      setKeepError(true);
    }
  }

  function saved(id: string) {
    setBusy(false);
    if (route?.kind === "add")
      setRoutes(
        owner.kind === "part"
          ? [{ kind: "document", id }]
          : [{ kind: "list" }, { kind: "document", id }],
      );
    else setRoutes((old) => [...old.slice(0, -2), { kind: "document", id }]);
    void refresh();
    void load(id);
  }

  function archive(id: string) {
    Alert.alert(
      t("mobile.documents.DocumentsEntry.RecordDocuments.archive"),
      t("mobile.documents.DocumentsEntry.RecordDocuments.archive.2"),
      [
        {
          text: t(
            "mobile.documents.DocumentsEntry.RecordDocuments.archive.text",
          ),
          style: "cancel",
        },
        {
          text: copy.archive,
          style: "destructive",
          onPress: async () => {
            if (!online) return;
            setBusy(true);
            const result = await api.archive(id);
            setBusy(false);
            if (result.kind === "ok") {
              setRoutes(owner.kind === "part" ? [] : [{ kind: "list" }]);
              clearCachedDocumentDetail(siteCode, id);
              setDocument(null);
              void refresh();
            } else {
              Alert.alert(
                t(
                  "mobile.documents.DocumentsEntry.RecordDocuments.archive.onPress",
                ),
                t(
                  "mobile.documents.DocumentsEntry.RecordDocuments.archive.onPress.2",
                ),
              );
            }
          },
        },
      ],
    );
  }

  function titleOf(at: Route | undefined) {
    switch (at?.kind) {
      case "add":
        return copy.add;
      case "replace":
        return copy.replace;
      case "history":
        return copy.history;
      case "note":
        return copy.needsUpdate;
      case "document":
        return (
          current?.title ??
          // The visit's state title once its load settled without a record,
          // or offline with nothing loaded; the fallback while it waits.
          (at !== route || (arrival.pending && online)
            ? copy.technical
            : copy.loadFailed)
        );
      default:
        // The list's state title once its visit ends with nothing loaded:
        // offline, or its load failed (#754, #722).
        return at === route && !list && (!online || listError)
          ? copy.listFailed
          : owner.kind === "asset"
            ? copy.documents
            : copy.technical;
    }
  }

  function content(inline = false) {
    if (inline || route?.kind === "list") {
      const groups = list?.groups
        .map((group) => ({
          ...group,
          documents: group.documents.filter((doc) =>
            technicalFileMatches(query, doc.title, doc.owner, doc.newest),
          ),
        }))
        .filter((group) => group.documents.length);
      return (
        <>
          {!inline ? (
            <HumText type="body" color={colors.textSecondary}>
              {owner.name}
            </HumText>
          ) : null}
          {!online ? (
            <DocumentProblem
              text={
                list ? offlineNoteCopy.cachedOfflineBanner : copy.connection
              }
              offline
            />
          ) : null}
          {online && listError ? (
            <DocumentProblem
              text={
                list
                  ? t(
                      "mobile.documents.DocumentsEntry.RecordDocuments.content.text",
                    )
                  : t(
                      "mobile.documents.DocumentsEntry.RecordDocuments.content.text.2",
                    )
              }
              retry={refresh}
            />
          ) : null}
          {online && !list && !listError ? (
            <View
              accessibilityLabel={spokenText(
                t(
                  "mobile.documents.DocumentsEntry.RecordDocuments.content.accessibilityLabel",
                ),
              )}
              accessibilityRole="progressbar"
            >
              {[0, 1, 2].map((key) => (
                <View
                  key={key}
                  style={[
                    styles.skeleton,
                    { backgroundColor: colors.skeleton },
                  ]}
                />
              ))}
            </View>
          ) : null}
          {list && list.count === 0 ? (
            <HumText type="title-section" color={colors.textPrimary}>
              {copy.empty}
            </HumText>
          ) : null}
          {list && list.count > 0 ? (
            <DocumentSearch
              query={query}
              setQuery={setQuery}
              total={list.count}
              empty={!groups?.length}
            />
          ) : null}
          {list &&
            groups?.map((group) => (
              <Section
                key={group.source}
                title={
                  inline
                    ? undefined
                    : owner.kind === "asset" && group.source !== "part"
                      ? groupTitles[group.source]
                      : copy.technical
                }
                count={group.documents.length}
              >
                {group.documents.map((row) => (
                  <TechnicalDocumentRow
                    key={row.id}
                    row={row}
                    source={group.source}
                    online={online}
                    showNeedsUpdate={
                      (row.open_notes ?? 0) > 0 &&
                      (row.owner.kind === "part"
                        ? list.powers.edit
                        : documentPowersIn(session, row.owner.kind).edit)
                    }
                    onPress={() => push({ kind: "document", id: row.id })}
                  />
                ))}
              </Section>
            ))}
          {actions.add ? (
            <ActionButton
              label={copy.add}
              onPress={() => push({ kind: "add" })}
            />
          ) : null}
        </>
      );
    }
    if (
      route?.kind === "add" &&
      list &&
      (owner.kind === "part" || localPowers.edit) &&
      list.powers.edit
    )
      return (
        <UploadDocumentForm
          api={api}
          target={{ kind: "new", owner }}
          maxBytes={list.max_file_bytes}
          online={online}
          onBusy={setBusy}
          onSaved={saved}
        />
      );
    if (!current || !file) {
      return !online ? (
        <DocumentProblem text={copy.connection} offline />
      ) : documentError ? (
        <DocumentProblem
          text={t(
            "mobile.documents.DocumentsEntry.RecordDocuments.content.text.3",
          )}
          retry={documentId ? () => load(documentId) : undefined}
        />
      ) : (
        <SkeletonBars
          shape="document"
          label={t(
            "mobile.documents.DocumentsEntry.RecordDocuments.content.accessibilityLabel.2",
          )}
        />
      );
    }
    if (route?.kind === "history") {
      return (
        <>
          <HumText type="body" color={colors.textSecondary}>
            {current.title}
          </HumText>
          <Section>
            {current.versions.map((version, index) => (
              <DocumentRow
                key={version.id}
                grouped
                title={t(
                  "mobile.documents.DocumentsEntry.RecordDocuments.content.title",
                  { number: version.number },
                )}
                detail={`${version.file_name} · ${version.created_by_name}`}
                trailing={
                  index === 0
                    ? t(
                        "mobile.documents.DocumentsEntry.RecordDocuments.content.trailing",
                      )
                    : undefined
                }
                icon={fileIcon(version)}
                onPress={() =>
                  push({
                    kind: "document",
                    id: current.id,
                    version: version.id,
                  })
                }
              />
            ))}
          </Section>
        </>
      );
    }
    if (route?.kind === "replace" && canEdit)
      return (
        <UploadDocumentForm
          api={api}
          target={{ kind: "version", documentId: current.id }}
          maxBytes={current.max_file_bytes}
          online={online}
          onBusy={setBusy}
          onSaved={saved}
        />
      );
    if (route?.kind === "note" && canNote)
      return (
        <>
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.documents.DocumentsEntry.RecordDocuments.content", {
              title: current.title,
              number: file.number,
            })}
          </HumText>
          <DocumentNoteForm
            api={api}
            document={current}
            file={file}
            online={online}
            siteCode={siteCode}
            authorName={session.person.name}
            initialNote={route.initialNote}
            replacingNoteId={route.replacingNoteId}
            onBusy={setBusy}
            onBack={back}
            onSaved={(answer) => {
              setDocument(answer);
              cacheDocumentDetail(siteCode, answer);
              // The route goes back under the alert: TalkBack's focus stays
              // in the alert (#754).
              arrival.skip();
              setRoutes((old) => old.slice(0, -1));
              void refresh();
              Alert.alert(
                t(
                  "mobile.documents.DocumentsEntry.RecordDocuments.content.onSaved",
                ),
              );
            }}
            onQueued={() => {
              arrival.skip();
              setRoutes((old) => old.slice(0, -1));
              Alert.alert(offlineNoteCopy.savedAlert);
            }}
          />
        </>
      );
    return (
      <>
        <DocumentMeta type="telemetry" color={colors.textSecondary}>
          {documentFileLine(file)}
          {current.versions[0]?.id !== file.id
            ? ` · ${t("mobile.documents.earlier")}`
            : null}
        </DocumentMeta>
        <HumText type="body" color={colors.textSecondary}>
          {file.file_name} · {file.created_by_name}
        </HumText>
        {current.archived_at ? (
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.documents.DocumentsEntry.RecordDocuments.content.2")}
          </HumText>
        ) : null}
        {documentError ? (
          <DocumentProblem
            text={t(
              "mobile.documents.DocumentsEntry.RecordDocuments.content.text.4",
            )}
            retry={() => load(current.id)}
          />
        ) : null}
        <DocumentViewer
          key={file.id}
          api={api}
          online={online}
          file={file}
          local={localFileFor(file.id)}
        />
        <View style={documentStyles.actions}>
          <ActionButton
            tone="secondary"
            size="list"
            label={copy.history}
            onPress={() => push({ kind: "history", id: current.id })}
          />
          {canNote ? (
            <ActionButton
              tone="secondary"
              size="list"
              label={copy.needsUpdate}
              onPress={() =>
                push({ kind: "note", id: current.id, version: file.id })
              }
            />
          ) : null}
        </View>
        {canKeepOnPhones ? (
          <View style={documentStyles.stack}>
            <View style={documentStyles.switchRow}>
              <HumText
                type="body-large"
                color={colors.textPrimary}
                style={documentStyles.fill}
              >
                {workOrderDocumentsCopy.keepOnPhones}
              </HumText>
              <Switch
                accessibilityLabel={spokenText(
                  workOrderDocumentsCopy.keepOnPhones,
                )}
                value={current.keep_on_phones === true}
                disabled={keepBusy || busy}
                onValueChange={(next) =>
                  void toggleKeepOnPhones(current.id, next)
                }
                {...switchLook(colors)}
              />
            </View>
            {keepError ? (
              <DocumentProblem text={offlineNoteCopy.keepOnPhonesError} />
            ) : null}
          </View>
        ) : null}
        {localNotes.length > 0 ? (
          <View style={documentStyles.stack}>
            {discardFailed ? (
              <DocumentProblem text={t("mobile.documents.noteStorageFailed")} />
            ) : null}
            {localNotes.map((item) =>
              item.state === "needs_review" ? (
                <View
                  key={item.noteId}
                  style={[
                    styles.refusedCard,
                    { backgroundColor: colors.redlineBg },
                  ]}
                >
                  <HumText type="title-section" color={colors.redlineText}>
                    {offlineNoteCopy.needsReview}
                  </HumText>
                  {item.refusal ? (
                    <HumText type="body" color={colors.redlineText}>
                      {item.refusal.reason}
                    </HumText>
                  ) : null}
                  <HumText type="meta" mono color={colors.textSecondary}>
                    {t("mobile.documents.fitVersion", {
                      version: item.versionNumber,
                    })}
                  </HumText>
                  <HumText type="body" color={colors.textPrimary}>
                    {item.note}
                  </HumText>
                  <View style={documentStyles.actions}>
                    <ActionButton
                      tone="secondary"
                      size="list"
                      label={offlineNoteCopy.editRetry}
                      onPress={() =>
                        push({
                          kind: "note",
                          id: current.id,
                          version: item.versionId,
                          initialNote: item.note,
                          replacingNoteId: item.noteId,
                        })
                      }
                    />
                    <ActionButton
                      tone="danger"
                      size="list"
                      label={offlineNoteCopy.discard}
                      onPress={() =>
                        void discardOfflineDocumentNote(item.noteId).catch(() =>
                          setDiscardFailed(true),
                        )
                      }
                    />
                  </View>
                </View>
              ) : (
                <View key={item.noteId} style={documentStyles.stack}>
                  <HumText type="meta" mono color={colors.amberText}>
                    {t("mobile.documents.pendingVersion", {
                      heading: offlineNoteCopy.pendingHeading,
                      state: noteStateLabel(item.state),
                      version: item.versionNumber,
                    })}
                  </HumText>
                  <HumText type="body" color={colors.textPrimary}>
                    {item.note}
                  </HumText>
                </View>
              ),
            )}
          </View>
        ) : null}
        {canEdit ? (
          <>
            {current.notes.length ? (
              <View style={documentStyles.stack}>
                <HumText type="title-section" color={colors.amberText}>
                  {copy.needsUpdate}
                </HumText>
                {current.notes.map((note) => (
                  <View key={note.id} style={documentStyles.stack}>
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {t(
                        "mobile.documents.DocumentsEntry.RecordDocuments.content.3",
                        {
                          created_by_name: note.created_by_name,
                          version_number: note.version_number,
                        },
                      )}
                    </HumText>
                    <HumText type="body" color={colors.textPrimary}>
                      {note.note}
                    </HumText>
                  </View>
                ))}
              </View>
            ) : null}
            {actions.edit ? (
              <View style={documentStyles.actions}>
                <ActionButton
                  tone="secondary"
                  size="list"
                  label={copy.replace}
                  onPress={() => push({ kind: "replace", id: current.id })}
                />
                <ActionButton
                  tone="danger"
                  size="list"
                  label={copy.archive}
                  onPress={() => archive(current.id)}
                  disabled={busy}
                />
              </View>
            ) : null}
          </>
        ) : null}
      </>
    );
  }

  const label = owner.kind === "asset" ? copy.documents : copy.technical;
  const count = list?.count;
  return (
    <>
      {owner.kind === "part" ? (
        content(true)
      ) : (
        <DocumentRow
          inset
          icon="file"
          title={label}
          detail={
            count === undefined
              ? !online
                ? copy.connection
                : undefined
              : `${count} ${count === 1 ? t("mobile.documents.DocumentsEntry.RecordDocuments.detail") : t("mobile.documents.DocumentsEntry.RecordDocuments.detail.2")}`
          }
          onPress={() => {
            listScroll.current = 0;
            setRoutes([{ kind: "list" }]);
            void refresh();
          }}
        />
      )}
      {route ? (
        <Modal
          visible
          animationType={reduceMotion ? "none" : "slide"}
          onRequestClose={back}
          presentationStyle="fullScreen"
        >
          <SafeAreaView
            edges={["bottom", "left", "right"]}
            style={[styles.screen, { backgroundColor: colors.canvas }]}
          >
            {/* The pushed-screen standard (#672 #673): back to the screen
                underneath. The title stays in the content on both
                platforms; the bar holds Back and the sync pill (#717). */}
            <DocumentsBar
              back={{
                label: routes.length > 1 ? titleOf(routes.at(-2)) : owner.name,
                disabled: busy,
                onPress: back,
              }}
            />
            <ScrollView
              key={`${route.kind}:${documentId ?? ""}:${file?.id ?? ""}`}
              contentContainerStyle={documentStyles.content}
              contentOffset={
                route.kind === "list"
                  ? { x: 0, y: listScroll.current }
                  : undefined
              }
              onScroll={
                route.kind === "list"
                  ? (event) => {
                      listScroll.current = event.nativeEvent.contentOffset.y;
                    }
                  : undefined
              }
              keyboardShouldPersistTaps="handled"
              refreshControl={
                route.kind === "list" && online ? (
                  <RefreshControl
                    refreshing={loading && list !== null}
                    onRefresh={refresh}
                  />
                ) : undefined
              }
            >
              <PageTitle maxScale={2} ref={arrival.title}>
                {titleOf(route)}
              </PageTitle>
              {content()}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  skeleton: { height: 50, marginBottom: spacing.unit, borderRadius: radius.md },
  refusedCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
  },
});
