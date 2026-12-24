import { t } from "@hum/i18n/mobile";
import {
  type DocumentFile,
  documentFileLine,
  documentPowersIn,
  documentViewOf,
  spokenText,
  technicalFileMatches,
  type WorkOrderDocuments,
} from "@hum/session";
import { iconSize, nativeType, phoneSizes, radius, spacing } from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useEffect,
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
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Section } from "../asset-types/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { screenMargin, wholeWordScale } from "../shell/layout.ts";
import { SkeletonBars } from "../shell/states";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { Banner, PageTitle, useArrivalFocus } from "../sites/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
import { Lane } from "../work-orders/step-blocks";
import type { DocumentsApi } from "./api.ts";
import { UploadDocumentForm } from "./DocumentForms";
import { DocumentsBar, useDocumentsAccess } from "./DocumentsEntry";
import { DocumentViewer } from "./DocumentViewer";
import { documentCopy, fileIcon } from "./model.ts";
import {
  localFileFor,
  offlineWorkOrderDocuments,
  retryPhoneCopies,
  subscribePhoneCopies,
  usePhoneCopy,
} from "./phone-copies.ts";
import {
  DocumentMeta,
  DocumentProblem,
  DocumentRow,
  DocumentSearch,
  documentStyles,
  type RowAvailability,
} from "./ui";
import {
  approveProblem,
  approvesOnScreen,
  availabilityOf,
  workOrderDocumentsCopy as copy,
  findRow,
  formOpening,
  keepProblem,
  listToRead,
  mayAddInstruction,
  type ReadingList,
  type ReadingRow,
  type RenderedCopy,
  type RowActions,
  rowActions,
  runDocumentAction,
  statusIcon,
  technicalGroupTitle,
  useVersionProblem,
  viewerVersion,
  waitingEntry,
} from "./work-order-documents.ts";

type ApprovalProblem = ReturnType<typeof approveProblem> & {
  versionId: string;
  uri: string;
};

type Route =
  | { kind: "list" }
  | { kind: "add"; maxBytes: number }
  | { kind: "document"; id: string; version?: string }
  | { kind: "replace"; id: string; maxBytes: number };

/** The saved copy of this work order's documents, kept current as the keeper runs. */
function useSavedDocuments(workOrderId: string) {
  const [saved, setSaved] = useState(() =>
    offlineWorkOrderDocuments(workOrderId),
  );
  useEffect(() => {
    setSaved(offlineWorkOrderDocuments(workOrderId));
    return subscribePhoneCopies(() =>
      setSaved(offlineWorkOrderDocuments(workOrderId)),
    );
  }, [workOrderId]);
  return saved;
}

/**
 * Instructions and documents on the work order page (#173): the entry row,
 * and the pushed screens it opens.
 */
export function WorkOrderDocumentsEntry({
  workOrderId,
  code,
  status,
}: {
  workOrderId: string;
  code: string;
  status: string;
}) {
  const access = useDocumentsAccess();
  const { colors, platform, reduceMotion } = useShell();
  const { width } = useWindowDimensions();
  const saved = useSavedDocuments(workOrderId);
  const [answer, setAnswer] = useState<WorkOrderDocuments | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<
    (ApprovalProblem & { route: Route }) | null
  >(null);
  // The route visit a list load settled: every visit here reads the one
  // list, so a load settles the visit on top as it lands, or the visit it
  // was started for (#754).
  const [settledFor, setSettledFor] = useState<Route | null>(null);
  const request = useRef(0);
  const online = access?.online ?? false;
  const api = access?.api;
  const route = routes.at(-1);
  const routeNow = useRef(route);
  routeNow.current = route;

  /** Loads the list for `visit`, by default the route on top as it lands. */
  const refresh = useCallback(
    async (visit?: Route) => {
      if (!api || !online) {
        setSettledFor(visit ?? routeNow.current ?? null);
        return;
      }
      const sequence = ++request.current;
      setLoading(true);
      const result = await api.workOrder(workOrderId);
      if (sequence !== request.current) return;
      setLoading(false);
      if (result.kind === "ok") {
        setAnswer(result.value);
        setFailed(false);
      } else setFailed(true);
      setSettledFor(visit ?? routeNow.current ?? null);
    },
    [api, online, workOrderId],
  );

  useEffect(() => {
    void refresh();
    return () => {
      request.current++;
    };
  }, [refresh]);

  const list = listToRead({ online, failed, answer, saved });
  const row = list && route && "id" in route ? findRow(list, route.id) : null;
  // TalkBack's focus on the title once per route visit (#754): at once when
  // the heading is final, or once the list load running at arrival settles.
  // A visit with no load running has nothing to wait for.
  const arrival = useArrivalFocus(
    route,
    online &&
      loading &&
      ((route?.kind === "document" && row === null) ||
        (route?.kind === "list" && list === null)),
    settledFor,
  );

  if (!access || !api) return null;

  const back = () => {
    if (!busy) {
      setRefusal(null);
      setRoutes((old) => old.slice(0, -1));
    }
  };
  const push = (next: Route) => {
    setRefusal(null);
    setRoutes((old) => [...old, next]);
  };
  function onSaved(id: string) {
    setBusy(false);
    // The list load is for the document's visit, which starts here.
    const next: Route = { kind: "document", id };
    setRoutes([{ kind: "list" }, next]);
    void refresh(next);
  }

  function title(at: Route | undefined = route) {
    switch (at?.kind) {
      case "add":
        return copy.add;
      case "replace":
        return documentCopy.replace;
      case "document":
        return (
          (list ? findRow(list, at.id)?.title : undefined) ??
          // The visit's state title once the list settled without its row,
          // or offline with nothing loaded; the fallback while it waits.
          (at !== route || (arrival.pending && online)
            ? copy.entry
            : documentCopy.loadFailed)
        );
      default:
        // The list's state title once its visit ends with nothing to show:
        // offline with nothing saved, or its load failed (#754, #722).
        return at === route && !list && !arrival.pending
          ? documentCopy.listFailed
          : copy.entry;
    }
  }

  function content() {
    if (!route || !api) return null;
    if (route.kind === "list")
      return (
        <ReadingListScreen
          list={list}
          online={online}
          failed={failed}
          code={code}
          canAdd={mayAddInstruction(list, online, status)}
          onOpen={(id, version) =>
            push(
              version
                ? { kind: "document", id, version }
                : { kind: "document", id },
            )
          }
          onAdd={() => {
            const opening = formOpening(
              list,
              mayAddInstruction(list, online, status),
            );
            if (opening) push({ kind: "add", ...opening });
          }}
          onRetry={() => refresh()}
        />
      );
    // An open form stays when the signal drops; it disables Upload itself (#702).
    if (route.kind === "add")
      return (
        <UploadDocumentForm
          api={api}
          target={{
            kind: "new",
            owner: { kind: "work_order", id: workOrderId, name: code },
          }}
          maxBytes={route.maxBytes}
          online={online}
          onBusy={setBusy}
          onSaved={onSaved}
        />
      );
    if (route.kind === "replace")
      return (
        <UploadDocumentForm
          api={api}
          target={{ kind: "version", documentId: route.id }}
          maxBytes={route.maxBytes}
          online={online}
          onBusy={setBusy}
          onSaved={onSaved}
        />
      );
    const problem = refusal?.route === route ? refusal : null;
    if (!row || !list)
      return problem ? (
        <DocumentProblem text={problem.text} />
      ) : !online ? (
        <DocumentProblem text={documentCopy.connection} offline />
      ) : arrival.pending ? (
        <SkeletonBars
          shape="document"
          label={t(
            "mobile.documents.WorkOrderDocuments.RowScreen.accessibilityLabel",
          )}
        />
      ) : (
        // Online and the list settled without this row: a failed load.
        <DocumentProblem
          text={t("mobile.documents.WorkOrderDocuments.RowScreen.text")}
          retry={() => refresh(route)}
        />
      );
    if (route.kind === "document")
      return (
        <RowScreen
          key={`${row.id}:${route.version ?? ""}`}
          api={api}
          row={row}
          list={list}
          version={route.version}
          online={online}
          code={code}
          workOrderId={workOrderId}
          keepAllowed={
            row.owner !== null &&
            documentPowersIn(access.session, row.owner.kind).keep_on_phones
          }
          onBusy={setBusy}
          onAnswer={setAnswer}
          onRefresh={() => refresh()}
          refusal={problem}
          onRefusal={(result) =>
            setRefusal(result ? { ...result, route } : null)
          }
          onOpenVersion={(version) =>
            push({ kind: "document", id: row.id, version })
          }
          onReplace={() => {
            // The row only offers New version online, with the edit power.
            const opening = formOpening(list, true);
            if (opening) push({ kind: "replace", id: row.id, ...opening });
          }}
          onArchived={() => {
            setRoutes([{ kind: "list" }]);
            void refresh();
          }}
          onApproved={() =>
            setRoutes((old) =>
              old.filter((item) => !(item.kind === "document" && item.version)),
            )
          }
        />
      );
    return null;
  }

  const detail = list
    ? `${list.count} ${list.count === 1 ? t("mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.detail") : t("mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.detail.2")}`
    : !online
      ? documentCopy.connection
      : undefined;
  const openList = () => {
    setRoutes([{ kind: "list" }]);
    void refresh();
  };
  // Both lines stop at one size, so neither splits its longest word.
  const entryScale = wholeWordScale(
    copy.entry,
    nativeType[platform]["body-large"].size,
    width -
      // On each side: the page margin, the panel's outline and its padding.
      (screenMargin + 1 + phoneSizes.panel.padding) * 2 -
      (iconSize.large + spacing.md) * 2,
  );

  return (
    <>
      <Panel>
        <PanelRow
          label={[copy.entry, detail].filter(Boolean).join(", ")}
          onPress={openList}
        >
          <Lane icon="document-file" />
          <View style={styles.entryWords}>
            <HumText
              type="body-large"
              maxScale={entryScale}
              color={colors.textPrimary}
            >
              {copy.entry}
            </HumText>
            {detail ? (
              <HumText
                type="body"
                tabular
                maxScale={entryScale}
                color={colors.textSecondary}
              >
                {detail}
              </HumText>
            ) : null}
          </View>
          <Lane icon="chevron-right" size={iconSize.small} />
        </PanelRow>
      </Panel>
      {route ? (
        <Modal
          visible
          animationType={reduceMotion ? "none" : "slide"}
          onRequestClose={back}
          presentationStyle="fullScreen"
        >
          <DocumentsPage>
            {/* The pushed-screen standard (#672 #673): back to the screen
                  underneath. The title stays in the content on both
                  platforms; the bar holds Back and the sync pill (#717). */}
            <DocumentsBar
              back={{
                label: routes.length > 1 ? title(routes.at(-2)) : code,
                disabled: busy,
                onPress: back,
              }}
            />
            <ScrollView
              key={`${route.kind}:${"id" in route ? route.id : ""}`}
              contentContainerStyle={documentStyles.content}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                route.kind === "list" && online ? (
                  <RefreshControl
                    refreshing={loading && answer !== null}
                    onRefresh={() => refresh()}
                  />
                ) : undefined
              }
            >
              <PageTitle maxScale={2} ref={arrival.title}>
                {title()}
              </PageTitle>
              {content()}
            </ScrollView>
          </DocumentsPage>
        </Modal>
      ) : null}
    </>
  );
}

function DocumentsPage({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <SafeAreaView
      edges={["bottom", "left", "right"]}
      style={[styles.screen, { backgroundColor: colors.canvas }]}
    >
      {children}
    </SafeAreaView>
  );
}

function OfflineNote() {
  return (
    <Banner
      icon="no-connection"
      lead={copy.offlineLead}
      body={copy.offlineBody}
      inset
    />
  );
}

function ReadingListScreen({
  list,
  online,
  failed,
  code,
  canAdd,
  onOpen,
  onAdd,
  onRetry,
}: {
  list: ReadingList | null;
  online: boolean;
  failed: boolean;
  code: string;
  canAdd: boolean;
  onOpen: (id: string, version?: string) => void;
  onAdd: () => void;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  const [query, setQuery] = useState("");
  const total =
    list?.groups.reduce((n, group) => n + group.rows.length, 0) ?? 0;
  const groups = list?.groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) =>
        technicalFileMatches(query, row.title, row.owner, row.open),
      ),
    }))
    .filter((group) => group.rows.length);
  return (
    <>
      <RecordTag code={code} />
      {!online ? <OfflineNote /> : null}
      {online && failed ? (
        <DocumentProblem
          text={list ? copy.refreshError : copy.loadError}
          retry={onRetry}
        />
      ) : null}
      {!online && !list ? (
        <DocumentProblem text={documentCopy.connection} offline />
      ) : null}
      {online && !list && !failed ? (
        <View
          accessibilityLabel={spokenText(
            t(
              "mobile.documents.WorkOrderDocuments.ReadingListScreen.accessibilityLabel",
            ),
          )}
          accessibilityRole="progressbar"
        >
          {[0, 1, 2].map((key) => (
            <View
              key={key}
              style={[styles.skeleton, { backgroundColor: colors.skeleton }]}
            />
          ))}
        </View>
      ) : null}
      {list ? (
        <Section title={copy.instructions} count={list.instructions.length}>
          {list.instructions.length ? (
            list.instructions.map((row) => (
              <ReadingRowView
                key={row.id}
                row={row}
                online={online}
                onPress={(version) => onOpen(row.id, version)}
              />
            ))
          ) : (
            <HumText
              type="body"
              color={colors.textSecondary}
              style={styles.empty}
            >
              {copy.emptyInstructions}
            </HumText>
          )}
        </Section>
      ) : null}
      {list && list.groups.length === 0 ? (
        <Section foldable title={copy.technical} count={0}>
          <HumText
            type="body"
            color={colors.textSecondary}
            style={styles.empty}
          >
            {copy.emptyTechnical}
          </HumText>
        </Section>
      ) : null}
      {total > 0 ? (
        <DocumentSearch
          query={query}
          setQuery={setQuery}
          total={total}
          empty={!groups?.length}
        />
      ) : null}
      {groups?.map((group) => (
        <Section
          key={group.source}
          title={`${copy.technical} · ${technicalGroupTitle(group)}`}
          count={group.rows.length}
        >
          {group.rows.map((row) => (
            <ReadingRowView
              key={row.id}
              row={row}
              online={online}
              onPress={() => onOpen(row.id)}
            />
          ))}
        </Section>
      ))}
      {canAdd ? (
        <View style={documentStyles.actions}>
          <ActionButton
            tone="secondary"
            size="list"
            label={copy.add}
            onPress={onAdd}
          />
        </View>
      ) : null}
    </>
  );
}

function rowAvailability(
  availability: ReturnType<typeof availabilityOf>,
): RowAvailability | undefined {
  switch (availability?.kind) {
    case "on_phone":
      return { text: availability.text, icon: "phone" };
    case "saving":
      return { text: availability.text, mono: true };
    case "device_full":
      return { text: availability.text };
    case "connection_needed":
      return { text: availability.text, icon: "no-connection", quiet: true };
    default:
      return undefined;
  }
}

function ReadingRowView({
  row,
  online,
  onPress,
}: {
  row: ReadingRow;
  online: boolean;
  onPress: (version?: string) => void;
}) {
  const availability = availabilityOf(usePhoneCopy(row.open.id), online);
  const entry = waitingEntry(row, online);
  return (
    <View>
      <DocumentRow
        grouped
        icon={fileIcon(row.open)}
        title={row.title}
        detail={row.detail}
        chip={row.safety ? copy.safety : undefined}
        status={[
          ...row.status,
          ...(entry?.kind === "needs_pdf" ? [copy.approveNeedsPdf] : []),
        ].map((text) => ({ text, icon: statusIcon(text) }))}
        muted={row.muted}
        availability={rowAvailability(availability)}
        onPress={() => onPress()}
      />
      {entry?.kind === "review" ? (
        <View style={[documentStyles.actions, styles.rowAction]}>
          <ActionButton
            tone="secondary"
            size="list"
            label={copy.review(entry.version.number)}
            onPress={() => onPress(entry.version.version_id)}
          />
        </View>
      ) : null}
      {availability?.kind === "failed" ? (
        <RetryLine text={availability.text} />
      ) : null}
    </View>
  );
}

/** `Couldn’t save to this phone. Try again.`: runs the keeper again. */
function RetryLine({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <Press label={text} onPress={retryPhoneCopies} style={styles.retry}>
      <Icon name="alert" size={16} color={colors.redlineText} />
      <HumText
        type="meta"
        color={colors.redlineText}
        style={documentStyles.fill}
      >
        {text}
      </HumText>
    </Press>
  );
}

function RowScreen({
  api,
  row,
  list,
  version,
  online,
  code,
  workOrderId,
  keepAllowed,
  onBusy,
  onAnswer,
  onRefresh,
  refusal,
  onRefusal,
  onOpenVersion,
  onReplace,
  onArchived,
  onApproved,
}: {
  api: DocumentsApi;
  row: ReadingRow;
  list: ReadingList;
  version: string | undefined;
  online: boolean;
  code: string;
  workOrderId: string;
  keepAllowed: boolean;
  onBusy: (busy: boolean) => void;
  onAnswer: (answer: WorkOrderDocuments) => void;
  onRefresh: () => Promise<void>;
  refusal: ApprovalProblem | null;
  onRefusal: (problem: ApprovalProblem | null) => void;
  onOpenVersion: (version: string) => void;
  onReplace: () => void;
  onArchived: () => void;
  onApproved: () => void;
}) {
  const { colors } = useShell();
  const [other, setOther] = useState<DocumentFile | null>(null);
  const [otherFailed, setOtherFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const [keep, setKeep] = useState(row.keepOnPhones);
  const file = version && version !== row.open.id ? other : row.open;
  const viewing = file?.id ?? row.open.id;
  const [rendered, setRendered] = useState<RenderedCopy | null>(null);
  const actions = rowActions(row, list, {
    online,
    viewing,
    previewable: file ? documentViewOf(file.mime_type) !== "download" : false,
    shown: rendered,
    refusedUri: refusal?.invalidate ? refusal.uri : null,
    keepAllowed,
  });
  const waiting = waitingEntry(row, online, viewing);
  const availability = availabilityOf(usePhoneCopy(viewing), online);

  useEffect(() => setKeep(row.keepOnPhones), [row.keepOnPhones]);

  useEffect(() => {
    if (!version || version === row.open.id || !online) return;
    let live = true;
    void api.detail(row.id).then((answer) => {
      if (!live) return;
      const found =
        answer.kind === "ok"
          ? answer.value.versions.find((item) => item.id === version)
          : undefined;
      if (found) setOther(found);
      else setOtherFailed(true);
    });
    return () => {
      live = false;
    };
  }, [api, online, row.id, row.open.id, version]);

  function run(work: () => Promise<void>) {
    setProblem(null);
    return runDocumentAction(
      pending,
      (busy) => {
        setWorking(busy);
        onBusy(busy);
      },
      work,
    );
  }

  function approve(target: NonNullable<RowActions["approve"]>) {
    if (!rendered) return;
    void run(async () => {
      onRefusal(null);
      const answer = await api.approve(target.version_id, target.digest);
      if (answer.kind === "ok") {
        onAnswer(answer.value);
        onApproved();
      } else {
        onRefusal({
          versionId: target.version_id,
          uri: rendered.uri,
          ...approveProblem(answer),
        });
        void onRefresh();
      }
    });
  }

  function useVersion(target: { version_id: string; number: number }) {
    const issued = row.issued;
    if (!issued) return;
    Alert.alert(
      copy.useTitle(target.number, code),
      copy.useBody(code, issued.number, target.number),
      [
        { text: copy.keepVersion(issued.number), style: "cancel" },
        {
          text: copy.use(target.number),
          onPress: () =>
            void run(async () => {
              const answer = await api.useVersion(workOrderId, row.id, {
                version_id: target.version_id,
                seen: issued.version_id,
              });
              if (answer.kind === "ok") onAnswer(answer.value);
              else {
                setProblem(useVersionProblem(answer, code));
                void onRefresh();
              }
            }),
        },
      ],
    );
  }

  function changeKeep(next: boolean) {
    setKeep(next);
    void run(async () => {
      const answer = await api.keepOnPhones(row.id, next);
      if (answer.kind === "ok") {
        setKeep(answer.value.keep_on_phones);
        void onRefresh();
      } else {
        setKeep(!next);
        setProblem(keepProblem(answer));
      }
    });
  }

  function archive() {
    Alert.alert(
      t("mobile.documents.WorkOrderDocuments.RowScreen.archive"),
      t("mobile.documents.WorkOrderDocuments.RowScreen.archive.2"),
      [
        {
          text: t("mobile.documents.WorkOrderDocuments.RowScreen.archive.text"),
          style: "cancel",
        },
        {
          text: documentCopy.archive,
          style: "destructive",
          onPress: () =>
            void run(async () => {
              const answer = await api.archive(row.id);
              if (answer.kind === "ok") onArchived();
              else
                setProblem(
                  t(
                    "mobile.documents.WorkOrderDocuments.RowScreen.archive.onPress",
                  ),
                );
            }),
        },
      ],
    );
  }

  if (!file)
    return otherFailed || !online ? (
      <DocumentProblem
        text={
          online
            ? t("mobile.documents.WorkOrderDocuments.RowScreen.text")
            : documentCopy.connection
        }
        offline={!online}
      />
    ) : (
      <SkeletonBars
        shape="document"
        label={t(
          "mobile.documents.WorkOrderDocuments.RowScreen.accessibilityLabel",
        )}
      />
    );

  const shown = rowAvailability(availability);
  const { status, change } = viewerVersion(row, actions.use);
  const approving =
    online && !!list.powers?.approve && approvesOnScreen(row, file.id);
  return (
    <>
      <DocumentMeta type="telemetry" color={colors.textSecondary}>
        {documentFileLine(file)}
      </DocumentMeta>
      {row.safety || status.length ? (
        <View style={documentStyles.stack}>
          {row.safety ? (
            <View style={[styles.chip, { borderColor: colors.hairlineStrong }]}>
              <HumText type="meta" color={colors.textPrimary}>
                {copy.safety}
              </HumText>
            </View>
          ) : null}
          {status.map((text) => (
            <View key={text} style={styles.statusLine}>
              <Icon
                name={statusIcon(text)}
                size={16}
                color={colors.textSecondary}
              />
              <HumText
                type="body"
                color={row.muted ? colors.textMuted : colors.textSecondary}
                style={documentStyles.fill}
              >
                {text}
              </HumText>
            </View>
          ))}
        </View>
      ) : null}
      {shown ? (
        <View style={styles.statusLine}>
          {shown.icon ? (
            <Icon name={shown.icon} size={16} color={colors.textSecondary} />
          ) : null}
          {shown.mono ? (
            <DocumentMeta type="meta" color={colors.textSecondary}>
              {shown.text}
            </DocumentMeta>
          ) : (
            <HumText type="body" color={colors.textSecondary}>
              {shown.text}
            </HumText>
          )}
        </View>
      ) : availability?.kind === "failed" ? (
        <RetryLine text={availability.text} />
      ) : null}
      {!online ? <OfflineNote /> : null}
      {change ? (
        <View style={documentStyles.stack}>
          <View style={styles.statusLine}>
            <Icon name="work-order" size={16} color={colors.textSecondary} />
            <HumText
              type="body"
              color={colors.textPrimary}
              style={documentStyles.fill}
            >
              {change.issued}
            </HumText>
          </View>
          <View style={documentStyles.actions}>
            <ActionButton
              tone="secondary"
              size="list"
              label={copy.use(change.target.number)}
              onPress={() => useVersion(change.target)}
              disabled={working}
            />
          </View>
        </View>
      ) : null}
      {problem ? <DocumentProblem text={problem} /> : null}
      {refusal?.versionId === file.id &&
      (!rendered || refusal.uri === rendered.uri) ? (
        <DocumentProblem text={refusal.text} />
      ) : null}
      <DocumentViewer
        key={`${file.id}:${approving}`}
        api={api}
        online={online}
        file={file}
        local={approving ? null : localFileFor(file.id)}
        approving={approving}
        onShown={setRendered}
      />
      {actions.needsPdf || waiting?.kind === "needs_pdf" ? (
        <HumText type="body" color={colors.textSecondary}>
          {copy.approveNeedsPdf}
        </HumText>
      ) : null}
      {actions.approve ? (
        <ActionButton
          label={copy.approve(actions.approve.number)}
          onPress={() => actions.approve && approve(actions.approve)}
          disabled={working}
        />
      ) : null}
      {waiting?.kind === "review" ? (
        <DocumentRow
          icon={waiting.icon}
          title={copy.review(waiting.version.number)}
          status={[
            {
              text: t(
                "mobile.documents.WorkOrderDocuments.RowScreen.status.text",
                {
                  number: waiting.version.number,
                },
              ),
              icon: "approval",
            },
          ]}
          onPress={() => onOpenVersion(waiting.version.version_id)}
        />
      ) : null}
      {actions.keep !== null ? (
        <View style={documentStyles.switchRow}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={documentStyles.fill}
          >
            {copy.keepOnPhones}
          </HumText>
          <Switch
            accessibilityLabel={spokenText(copy.keepOnPhones)}
            value={keep}
            disabled={working}
            onValueChange={changeKeep}
            {...switchLook(colors)}
          />
        </View>
      ) : null}
      {actions.replace || actions.archive ? (
        <View style={documentStyles.actions}>
          {actions.replace ? (
            <ActionButton
              tone="secondary"
              size="list"
              label={documentCopy.replace}
              onPress={onReplace}
              disabled={working}
            />
          ) : null}
          {actions.archive ? (
            <ActionButton
              tone="danger"
              size="list"
              label={documentCopy.archive}
              onPress={archive}
              disabled={working}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  entryWords: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: 2 },
  screen: { flex: 1 },
  skeleton: { height: 50, marginBottom: spacing.unit, borderRadius: radius.md },
  empty: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  retry: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
  },
  rowAction: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  statusLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  chip: {
    alignSelf: "flex-start",
    minHeight: 22,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.status,
  },
});
