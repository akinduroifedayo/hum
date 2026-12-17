import { t } from "@hum/i18n/mobile";
import {
  type DocumentDetail,
  type DocumentOwner,
  documentFileLine,
  documentPowersIn,
  documentProvenance,
  documentViewOf,
  mayHere,
  type Session,
  spokenText,
  type TechnicalOwnerKind,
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
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Section } from "../asset-types/ui";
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
} from "./model.ts";
import {
  DocumentAction,
  DocumentMeta,
  DocumentProblem,
  DocumentRow,
  documentStyles,
} from "./ui";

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
  owner: DocumentOwner<Exclude<TechnicalOwnerKind, "part">>;
}) {
  const access = useContext(Access);
  if (!access) return null;
  const open =
    owner.kind === "asset_type"
      ? documentPowersIn(access.session, owner.kind).open
      : mayHere(access.session, "readSiteRecords");
  return open ? (
    <RecordDocuments
      key={`${owner.kind}:${owner.id}`}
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
  | { kind: "note"; id: string; version: string };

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
  owner: DocumentOwner<Exclude<TechnicalOwnerKind, "part">>;
  access: DocumentsContext;
}) {
  const { colors, reduceMotion } = useShell();
  const [list, setList] = useState<List | null>(null);
  const [listError, setListError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [document, setDocument] = useState<DocumentDetail | null>(null);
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
  const current = document?.id === documentId ? document : null;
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
    openedPowers.edit;
  const actions = documentEditActions(
    online,
    localPowers.edit && list?.powers.edit === true,
    canEdit,
  );
  const canNote =
    !!current &&
    !current.archived_at &&
    current.powers.note &&
    openedPowers.note;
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
    if (answer.kind === "ok") setList(documentList(answer.value));
    else if (answer.kind === "refused" && answer.error.error === "not_found") {
      setList(null);
      setListError(true);
    } else setListError(true);
    setLoading(false);
    // The list is the owner's, not a visit's: it settles the list visit on
    // top as it lands, never a document's own load.
    const top = routeNow.current;
    if (top?.kind === "list") setSettledFor(top);
  }, [api, online, owner.id, owner.kind]);

  const load = useCallback(
    async (id: string) => {
      // The visit this load is for: the route on top as it starts.
      const visit = routeNow.current ?? null;
      if (!online) {
        setSettledFor(visit);
        return;
      }
      const sequence = ++documentRequest.current;
      setFailedFor(null);
      const answer = await api.detail(id);
      if (sequence !== documentRequest.current) return;
      if (answer.kind === "ok") setDocument(answer.value);
      else setFailedFor({ id, visit });
      setSettledFor(visit);
    },
    [api, online],
  );

  useEffect(() => {
    void refresh();
    return () => {
      listRequest.current++;
    };
  }, [refresh]);

  useEffect(() => {
    if (documentId) void load(documentId);
    return () => {
      documentRequest.current++;
    };
  }, [documentId, load]);

  function saved(id: string) {
    setBusy(false);
    if (route?.kind === "add")
      setRoutes([{ kind: "list" }, { kind: "document", id }]);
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
              setRoutes([{ kind: "list" }]);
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

  function content() {
    if (route?.kind === "list") {
      return (
        <>
          <HumText type="body" color={colors.textSecondary}>
            {owner.name}
          </HumText>
          {!online ? <DocumentProblem text={copy.connection} offline /> : null}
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
          {list?.groups.map((group) => (
            <Section
              key={group.source}
              title={
                owner.kind === "asset"
                  ? groupTitles[group.source]
                  : copy.technical
              }
              count={group.documents.length}
            >
              {group.documents.map((row) => (
                <DocumentRow
                  key={row.id}
                  grouped
                  title={row.title}
                  detail={documentProvenance(row, group.source)}
                  availability={online ? copy.onlineOnly : copy.connection}
                  offline={!online}
                  icon={fileIcon(row.newest)}
                  trailing={
                    online &&
                    documentViewOf(row.newest.mime_type) === "download"
                      ? copy.download
                      : undefined
                  }
                  badge={
                    (row.open_notes ?? 0) > 0 &&
                    documentPowersIn(session, row.owner.kind).edit
                      ? copy.needsUpdate
                      : undefined
                  }
                  onPress={() => push({ kind: "document", id: row.id })}
                />
              ))}
            </Section>
          ))}
          {actions.add ? (
            <DocumentAction
              label={copy.add}
              onPress={() => push({ kind: "add" })}
              primary
            />
          ) : null}
        </>
      );
    }
    if (route?.kind === "add" && list && localPowers.edit && list.powers.edit)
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
            onBusy={setBusy}
            onBack={back}
            onSaved={(answer) => {
              setDocument(answer);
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
          />
        </>
      );
    return (
      <>
        <DocumentMeta type="telemetry" color={colors.textSecondary}>
          {documentFileLine(file)}
        </DocumentMeta>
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
        <DocumentViewer key={file.id} api={api} online={online} file={file} />
        <View style={documentStyles.actions}>
          <DocumentAction
            label={copy.history}
            onPress={() => push({ kind: "history", id: current.id })}
          />
          {canNote ? (
            <DocumentAction
              label={copy.needsUpdate}
              onPress={() =>
                push({ kind: "note", id: current.id, version: file.id })
              }
              disabled={!online}
            />
          ) : null}
        </View>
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
                <DocumentAction
                  label={copy.replace}
                  onPress={() => push({ kind: "replace", id: current.id })}
                />
                <DocumentAction
                  label={copy.archive}
                  onPress={() => archive(current.id)}
                  disabled={busy}
                  destructive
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
});
