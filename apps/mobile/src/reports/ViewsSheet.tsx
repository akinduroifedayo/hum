import { t } from "@hum/i18n/mobile";
import {
  type BacklogView,
  backlogCopy,
  backlogViewSettings,
  type HomePin,
  type HomePinLink,
  type HomeReportPin,
  MAX_SAVED_VIEW_NAME,
  openSavedBacklogView,
  type PmComplianceViewSettings,
  type SavedBacklogView,
  type SavedPmComplianceView,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert, StyleSheet, View } from "react-native";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  Section,
  SkeletonRows,
} from "../asset-types/ui";
import type { Answer } from "../auth/api.ts";
import { newDeviceId } from "../auth/device-id.ts";
import { Field, FieldGroup, Note } from "../auth/ui";
import type { BacklogError } from "../backlog/api.ts";
import type { BacklogViewsApi } from "../backlog/views-api.ts";
import type { HomePinsApi } from "../home/pins-api.ts";
import { LoadFailed } from "../pm-compliance/PmComplianceScreens";
import type { ComplianceViewsApi } from "../pm-compliance/views-api.ts";
import { readStatus } from "../pms/contents.ts";
import { ActionButton } from "../shell/action-button";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import {
  deleteViewText,
  pinDetail,
  pinName,
  unpinText,
  viewDetail,
  viewsCopy,
} from "./overview-copy.ts";
import {
  dropRow,
  type Listed,
  linkedPinOf,
  listed,
  putRow,
  refusedList,
  unread,
  type ViewRow,
  withRows,
} from "./views-model.ts";

export interface ViewsSheetProps {
  api: BacklogViewsApi;
  /** Null when the person can't read PM compliance here. */
  pmViews: ComplianceViewsApi | null;
  pins: Pick<HomePinsApi, "list" | "reportPins" | "add" | "remove">;
  view: BacklogView;
  /** The published custom reports, above the person's own views. */
  library?: ReactNode;
  onOpen: (view: BacklogView) => void;
  onOpenCompliance: (settings: PmComplianceViewSettings) => void;
  /** A pin, or a view a pin may follow, changed. */
  onHomeChanged: () => void;
  onClose: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}

interface Menu {
  of: "view" | "pin";
  id: string;
}

interface Notice {
  failed: boolean;
  body: string;
}

export function ViewsSheet({
  api,
  pmViews,
  pins,
  view,
  library,
  onOpen,
  onOpenCompliance,
  onHomeChanged,
  onClose,
  onLost,
}: ViewsSheetProps) {
  const [backlog, setBacklog] = useState<Listed<SavedBacklogView>>(unread);
  const [pms, setPms] = useState<Listed<SavedPmComplianceView>>(unread);
  const [home, setHome] = useState<Listed<HomePin>>(unread);
  const [charts, setCharts] = useState<Listed<HomeReportPin>>(unread);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [name, setName] = useState("");
  const { changed, sent, setSent } = useSentDraft(name);
  const [nameError, setNameError] = useState<string | undefined>();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingViewId, setPendingViewId] = useState(() => newDeviceId());
  // A pin whose answer was lost keeps its id, so trying again can't add two.
  const pinIds = useRef(new Map<string, string>());
  const turn = useRef(0);
  const shown = useRef(true);
  const lost = useRef(onLost);
  lost.current = onLost;

  const ended = useCallback((answer: Answer<unknown, BacklogError>) => {
    if (answer.kind !== "refused" || readStatus(answer) !== "signed_out")
      return false;
    shown.current = false;
    lost.current(
      answer.error.error === "session_ended" ? "session_ended" : "signed_out",
    );
    return true;
  }, []);
  const load = useCallback(async () => {
    if (!shown.current) return;
    turn.current += 1;
    const mine = turn.current;
    async function read<T>(
      ask: Promise<Answer<T[], BacklogError>>,
      set: (change: (was: Listed<T>) => Listed<T>) => void,
    ) {
      set((was) => ({ ...was, status: "loading" }));
      const answer = await ask;
      if (!shown.current || mine !== turn.current || ended(answer)) return;
      set((was) => listed(was, answer));
    }
    if (!pmViews) setPms(refusedList());
    await Promise.all([
      read(api.list(), setBacklog),
      pmViews ? read(pmViews.list(), setPms) : null,
      read(pins.list(), setHome),
      read(pins.reportPins(), setCharts),
    ]);
  }, [api, pmViews, pins, ended]);
  useEffect(() => {
    shown.current = true;
    void load();
    return () => {
      shown.current = false;
    };
  }, [load]);

  const save = async () => {
    if (!shown.current) return;
    const typed = name.trim();
    if (typed === "") {
      setNameError(viewsCopy.nameNeeded);
      return;
    }
    setBusy(true);
    setNotice(null);
    const answer = await api.save(pendingViewId, {
      revision: 0,
      name: typed,
      settings: backlogViewSettings(view),
    });
    if (!shown.current || ended(answer)) return;
    setBusy(false);
    if (answer.kind === "ok") {
      const saved = answer.value;
      setBacklog((was) => withRows(was, (rows) => putRow(rows, saved)));
      setName("");
      setSent(null);
      setPendingViewId(newDeviceId());
    } else if (
      answer.kind === "refused" &&
      answer.error.error === "backlog_view_name_taken"
    )
      setNameError(viewsCopy.nameTaken);
    else {
      if (answer.kind === "unreachable") setSent(name);
      setNotice({ failed: true, body: viewsCopy.saveFailed });
      void load();
    }
  };

  async function change<T>(
    ask: () => Promise<Answer<T, BacklogError>>,
    done: (value: T) => void,
    failed: string,
  ) {
    if (!shown.current) return;
    setNotice(null);
    const answer = await ask();
    // Home shows the change even when this sheet closed before the answer.
    if (answer.kind === "ok") onHomeChanged();
    if (!shown.current || ended(answer)) return;
    if (answer.kind === "ok") {
      done(answer.value);
      return;
    }
    setNotice({ failed: true, body: failed });
    await load();
    if (shown.current) onHomeChanged();
  }

  const pin = ({ kind, view: { id: view_id } }: ViewRow, link: HomePinLink) => {
    const key = `${link}:${view_id}`;
    const id = pinIds.current.get(key) ?? newDeviceId();
    pinIds.current.set(key, id);
    return change(
      async () => {
        const answer = await pins.add(id, { kind, view_id, link });
        if (answer.kind !== "unreachable") pinIds.current.delete(key);
        return answer;
      },
      (added) => {
        setHome((was) => withRows(was, (rows) => putRow(rows, added)));
        setNotice({ failed: false, body: viewsCopy.pinned });
      },
      viewsCopy.pinFailed,
    );
  };
  const unpin = ({ id }: HomePin | HomeReportPin) =>
    change(
      () => pins.remove(id),
      () => {
        setHome((was) => withRows(was, (rows) => dropRow(rows, id)));
        setCharts((was) => withRows(was, (rows) => dropRow(rows, id)));
        setNotice({ failed: false, body: viewsCopy.unpinned });
      },
      viewsCopy.unpinFailed,
    );
  const remove = ({ kind, view: { id } }: ViewRow) => {
    const from = kind === "backlog" ? api : pmViews;
    if (!from) return;
    return change(
      () => from.remove(id),
      () => {
        if (kind === "backlog")
          setBacklog((was) => withRows(was, (rows) => dropRow(rows, id)));
        else setPms((was) => withRows(was, (rows) => dropRow(rows, id)));
        void load();
      },
      viewsCopy.deleteFailed,
    );
  };

  const confirm = (
    title: string,
    body: string,
    label: string,
    run: () => void,
  ) =>
    Alert.alert(title, body, [
      { text: viewsCopy.cancel, style: "cancel" },
      { text: label, style: "destructive", onPress: run },
    ]);
  const confirmUnpin = (pinned: HomePin | HomeReportPin) =>
    confirm(
      viewsCopy.unpinTitle(pinName(pinned)),
      unpinText(pinned),
      viewsCopy.unpin,
      () => void unpin(pinned),
    );
  const confirmRemove = (row: ViewRow, pinned: boolean) =>
    confirm(
      viewsCopy.deleteTitle(row.view.name),
      deleteViewText(row.kind, pinned),
      viewsCopy.deleteConfirm,
      () => void remove(row),
    );

  const open = (row: ViewRow) => {
    if (row.kind === "backlog") onOpen(openSavedBacklogView(row.view));
    else onOpenCompliance(row.view.settings);
    onClose();
  };
  const backlogRows = backlog.rows?.map(
    (saved): ViewRow => ({ kind: "backlog", view: saved }),
  );
  const pmRows = pms.rows?.map(
    (saved): ViewRow => ({ kind: "pm_compliance", view: saved }),
  );
  const pinned = (row: ViewRow) => linkedPinOf(home.rows ?? [], row);
  const viewRow = (row: ViewRow) => (
    <InfoRow
      key={row.view.id}
      label={row.view.name}
      detail={viewDetail(row, pinned(row) !== undefined)}
      onPress={() => open(row)}
      menu={{
        label: viewsCopy.actions(row.view.name),
        onPress: () => setMenu({ of: "view", id: row.view.id }),
      }}
    />
  );
  const retryRow = (label: string) => (
    <InfoRow
      label={label}
      detail={viewsCopy.retry}
      onPress={() => void load()}
    />
  );
  const none = <InfoRow plain label={viewsCopy.none} />;

  const row =
    menu?.of === "view"
      ? [...(backlogRows ?? []), ...(pmRows ?? [])].find(
          (each) => each.view.id === menu.id,
        )
      : undefined;
  const onHome = [...(home.rows ?? []), ...(charts.rows ?? [])];
  const pinsFailed = home.status === "failed" || charts.status === "failed";
  const placed =
    menu?.of === "pin" ? onHome.find((each) => each.id === menu.id) : undefined;
  const linked = row && pinned(row);
  const pinOptions = [
    linked
      ? { id: "unpin", label: viewsCopy.unpin }
      : { id: "pin", label: viewsCopy.pin, detail: viewsCopy.pinDetail },
    { id: "copy", label: viewsCopy.pinCopy, detail: viewsCopy.pinCopyDetail },
  ];

  const leaveForm = useLeaveForm(!busy && changed, sent);
  return (
    <FormSheet
      title={
        library ? t("mobile.customReport.viewsAndReports") : viewsCopy.title
      }
      dismiss={{ label: viewsCopy.close }}
      onClose={() => leaveForm(onClose)}
      androidSystemInsets
    >
      {library}
      {notice ? (
        <Note
          tone={notice.failed ? "redline" : "neutral"}
          icon={notice.failed ? "alert" : "check"}
          body={notice.body}
        />
      ) : null}
      {backlogRows ? (
        <Section title={backlogCopy.title} foot={viewsCopy.scope}>
          {backlogRows.length === 0 ? none : backlogRows.map(viewRow)}
          {backlog.status === "failed" ? retryRow(viewsCopy.failed) : null}
        </Section>
      ) : backlog.status === "failed" || backlog.status === "gone" ? (
        <LoadFailed
          title={viewsCopy.failed}
          body={viewsCopy.failedBody}
          onRetry={() => void load()}
        />
      ) : (
        <SkeletonRows rows={3} />
      )}
      {pmRows || pms.status === "failed" ? (
        <Section title={viewsCopy.pms}>
          {pmRows?.length === 0 ? none : pmRows?.map(viewRow)}
          {pms.status === "failed" ? retryRow(viewsCopy.pmsFailed) : null}
        </Section>
      ) : null}
      {onHome.length > 0 || pinsFailed ? (
        <Section title={viewsCopy.onHome} foot={viewsCopy.homeScope}>
          {onHome.map((each) => {
            const act = () => setMenu({ of: "pin", id: each.id });
            return (
              <InfoRow
                key={each.id}
                label={pinName(each)}
                detail={pinDetail(each)}
                onPress={act}
                menu={{
                  label: viewsCopy.actions(pinName(each)),
                  onPress: act,
                }}
              />
            );
          })}
          {pinsFailed ? retryRow(viewsCopy.pinsFailed) : null}
        </Section>
      ) : null}
      {backlogRows ? (
        <View style={styles.save}>
          <FieldGroup>
            <Field
              label={viewsCopy.name}
              value={name}
              onChangeText={(text) => {
                setName(text);
                setNameError(undefined);
              }}
              maxLength={MAX_SAVED_VIEW_NAME}
              error={nameError}
              help={viewsCopy.saves}
              autoCapitalize="sentences"
              returnKeyType="done"
            />
          </FieldGroup>
          <ActionButton
            label={viewsCopy.save}
            busy={busy}
            onPress={() => void save()}
          />
        </View>
      ) : null}
      {row ? (
        <OptionSheet
          title={row.view.name}
          options={[
            ...(home.rows ? pinOptions : []),
            { id: "delete", label: viewsCopy.deleteConfirm },
          ]}
          onPick={(id) => {
            setMenu(null);
            if (id === "pin") void pin(row, "linked");
            else if (id === "copy") void pin(row, "copy");
            else if (id === "unpin" && linked) confirmUnpin(linked);
            else if (id === "delete") confirmRemove(row, linked !== undefined);
          }}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {placed ? (
        <OptionSheet
          title={pinName(placed)}
          options={[{ id: "unpin", label: viewsCopy.unpin }]}
          onPick={() => {
            setMenu(null);
            confirmUnpin(placed);
          }}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  save: { gap: spacing.md },
});
