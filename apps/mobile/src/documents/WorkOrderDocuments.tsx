import { t } from "@hum/i18n/mobile";
import {
  type DocumentFile,
  documentFileLine,
  documentPowersIn,
  type WorkOrderDocuments,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner, BarButton, ScreenBar } from "../sites/ui";
import type { DocumentsApi } from "./api.ts";
import { UploadDocumentForm } from "./DocumentForms";
import { useDocumentsAccess } from "./DocumentsEntry";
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
  DocumentAction,
  DocumentMeta,
  DocumentProblem,
  DocumentRow,
  documentStyles,
  type RowAvailability,
} from "./ui";
import {
  approveProblem,
  availabilityOf,
  workOrderDocumentsCopy as copy,
  findRow,
  keepProblem,
  mayAddInstruction,
  type ReadingList,
  type ReadingRow,
  readingList,
  rowActions,
  statusIcon,
  technicalGroupTitle,
  useVersionProblem,
} from "./work-order-documents.ts";

type Route =
  | { kind: "list" }
  | { kind: "add" }
  | { kind: "document"; id: string; version?: string }
  | { kind: "replace"; id: string };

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
  const saved = useSavedDocuments(workOrderId);
  const [answer, setAnswer] = useState<WorkOrderDocuments | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const online = access?.online ?? false;
  const api = access?.api;
  const route = routes.at(-1);

  const refresh = useCallback(async () => {
    if (!api || !online) return;
    const sequence = ++request.current;
    setLoading(true);
    const result = await api.workOrder(workOrderId);
    if (sequence !== request.current) return;
    setLoading(false);
    if (result.kind === "ok") {
      setAnswer(result.value);
      setFailed(false);
    } else setFailed(true);
  }, [api, online, workOrderId]);

  useEffect(() => {
    void refresh();
    return () => {
      request.current++;
    };
  }, [refresh]);

  if (!access || !api) return null;

  const list: ReadingList | null =
    online && answer && !failed
      ? readingList(answer, answer)
      : saved
        ? readingList(saved, null)
        : answer
          ? readingList(answer, answer)
          : null;

  const back = () => {
    if (!busy) setRoutes((old) => old.slice(0, -1));
  };
  const push = (next: Route) => setRoutes((old) => [...old, next]);
  const row = list && route && "id" in route ? findRow(list, route.id) : null;

  function onSaved(id: string) {
    setBusy(false);
    setRoutes([{ kind: "list" }, { kind: "document", id }]);
    void refresh();
  }

  function title() {
    switch (route?.kind) {
      case "add":
        return copy.add;
      case "replace":
        return documentCopy.replace;
      case "document":
        return row?.title ?? copy.entry;
      default:
        return copy.entry;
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
          onOpen={(id) => push({ kind: "document", id })}
          onAdd={() => push({ kind: "add" })}
          onRetry={refresh}
        />
      );
    if (route.kind === "add")
      return mayAddInstruction(list, online, status) &&
        list?.maxFileBytes != null ? (
        <UploadDocumentForm
          api={api}
          target={{
            kind: "new",
            owner: { kind: "work_order", id: workOrderId, name: code },
          }}
          maxBytes={list.maxFileBytes}
          online={online}
          onBusy={setBusy}
          onSaved={onSaved}
        />
      ) : (
        <DocumentProblem text={documentCopy.connection} offline />
      );
    if (!row || !list)
      return <DocumentProblem text={documentCopy.connection} offline />;
    if (route.kind === "replace")
      return rowActions(row, list, {
        online,
        viewing: row.open.id,
        keepAllowed: false,
      }).replace && list.maxFileBytes !== null ? (
        <UploadDocumentForm
          api={api}
          target={{ kind: "version", documentId: row.id }}
          maxBytes={list.maxFileBytes}
          online={online}
          onBusy={setBusy}
          onSaved={onSaved}
        />
      ) : (
        <DocumentProblem text={documentCopy.connection} offline />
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
          onRefresh={refresh}
          onOpenVersion={(version) =>
            push({ kind: "document", id: row.id, version })
          }
          onReplace={() => push({ kind: "replace", id: row.id })}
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

  return (
    <>
      <DocumentRow
        icon="file"
        title={copy.entry}
        detail={
          list
            ? `${list.count} ${list.count === 1 ? t("mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.detail") : t("mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.detail.2")}`
            : !online
              ? documentCopy.connection
              : undefined
        }
        onPress={() => {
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
            <ScreenBar
              kind="screen"
              title={null}
              leading={
                <BarButton
                  label={t(
                    "mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.leading.label",
                  )}
                  icon={platform === "ios" ? "chevron-left" : "arrow-left"}
                  disabled={busy}
                  onPress={back}
                />
              }
            />
            <ScrollView
              key={`${route.kind}:${"id" in route ? route.id : ""}`}
              contentContainerStyle={documentStyles.content}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                route.kind === "list" && online ? (
                  <RefreshControl
                    refreshing={loading && answer !== null}
                    onRefresh={refresh}
                  />
                ) : undefined
              }
            >
              <HumText
                accessibilityRole="header"
                type="title-page"
                maxScale={2}
                color={colors.textPrimary}
              >
                {title()}
              </HumText>
              {content()}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      ) : null}
    </>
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
  onOpen: (id: string) => void;
  onAdd: () => void;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  return (
    <>
      <HumText type="body" color={colors.textSecondary}>
        {code}
      </HumText>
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
          accessibilityLabel={t(
            "mobile.documents.WorkOrderDocuments.ReadingListScreen.accessibilityLabel",
          )}
          accessibilityRole="progressbar"
        >
          {[0, 1, 2].map((key) => (
            <View
              key={key}
              style={[
                styles.skeleton,
                { backgroundColor: colors.surfaceSubtle },
              ]}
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
                onPress={() => onOpen(row.id)}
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
        <Section title={copy.technical} count={0}>
          <HumText
            type="body"
            color={colors.textSecondary}
            style={styles.empty}
          >
            {copy.emptyTechnical}
          </HumText>
        </Section>
      ) : null}
      {list?.groups.map((group) => (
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
      {canAdd ? <DocumentAction label={copy.add} onPress={onAdd} /> : null}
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
  onPress: () => void;
}) {
  const availability = availabilityOf(usePhoneCopy(row.open.id), online);
  return (
    <View>
      <DocumentRow
        grouped
        icon={fileIcon(row.open)}
        title={row.title}
        detail={row.detail}
        chip={row.safety ? copy.safety : undefined}
        status={row.status.map((text) => ({ text, icon: statusIcon(text) }))}
        muted={row.muted}
        availability={rowAvailability(availability)}
        onPress={onPress}
      />
      {availability?.kind === "failed" ? (
        <RetryLine text={availability.text} />
      ) : null}
    </View>
  );
}

/** `Couldn't save to this phone. Try again.`: runs the keeper again. */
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
  onRefresh: () => void;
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
  const [keep, setKeep] = useState(row.keepOnPhones);
  const file = version && version !== row.open.id ? other : row.open;
  const viewing = file?.id ?? row.open.id;
  const actions = rowActions(row, list, { online, viewing, keepAllowed });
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

  async function run<T>(work: () => Promise<T>) {
    setWorking(true);
    onBusy(true);
    setProblem(null);
    try {
      return await work();
    } finally {
      setWorking(false);
      onBusy(false);
    }
  }

  function approve(target: { version_id: string; number: number }) {
    void run(async () => {
      const answer = await api.approve(target.version_id);
      if (answer.kind === "ok") {
        onAnswer(answer.value);
        onApproved();
      } else setProblem(approveProblem(answer));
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
                onRefresh();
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
        onRefresh();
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
      <ActivityIndicator
        accessibilityLabel={t(
          "mobile.documents.WorkOrderDocuments.RowScreen.accessibilityLabel",
        )}
        color={colors.textSecondary}
      />
    );

  const shown = rowAvailability(availability);
  return (
    <>
      <DocumentMeta type="telemetry" color={colors.textSecondary}>
        {documentFileLine(file)}
      </DocumentMeta>
      {row.safety || row.status.length ? (
        <View style={documentStyles.stack}>
          {row.safety ? (
            <View style={[styles.chip, { borderColor: colors.hairlineStrong }]}>
              <HumText type="meta" color={colors.textPrimary}>
                {copy.safety}
              </HumText>
            </View>
          ) : null}
          {row.status.map((text) => (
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
      {actions.use && row.issued ? (
        <View style={documentStyles.stack}>
          <HumText type="body" color={colors.textPrimary}>
            {copy.issuedWith(row.issued.number)}
          </HumText>
          <DocumentAction
            label={copy.use(actions.use.number)}
            onPress={() => actions.use && useVersion(actions.use)}
            disabled={working}
          />
        </View>
      ) : null}
      {problem ? <DocumentProblem text={problem} /> : null}
      <DocumentViewer
        key={file.id}
        api={api}
        online={online}
        file={file}
        local={localFileFor(file.id)}
      />
      {actions.approve ? (
        <DocumentAction
          label={copy.approve(actions.approve.number)}
          onPress={() => actions.approve && approve(actions.approve)}
          disabled={working}
          primary
        />
      ) : null}
      {row.waiting && row.waiting.version_id !== file.id && online ? (
        <DocumentRow
          icon={fileIcon(file)}
          title={copy.waitingVersion(row.waiting.number)}
          status={[
            {
              text: t(
                "mobile.documents.WorkOrderDocuments.RowScreen.status.text",
                { number: row.waiting.number },
              ),
              icon: "approval",
            },
          ]}
          onPress={() => row.waiting && onOpenVersion(row.waiting.version_id)}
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
            accessibilityLabel={copy.keepOnPhones}
            value={keep}
            disabled={working}
            onValueChange={changeKeep}
            trackColor={{
              true: colors.ctaPrimaryBg,
              false: colors.hairlineStrong,
            }}
          />
        </View>
      ) : null}
      {actions.replace || actions.archive ? (
        <View style={documentStyles.actions}>
          {actions.replace ? (
            <DocumentAction
              label={documentCopy.replace}
              onPress={onReplace}
              disabled={working}
            />
          ) : null}
          {actions.archive ? (
            <DocumentAction
              label={documentCopy.archive}
              onPress={archive}
              disabled={working}
              destructive
            />
          ) : null}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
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
