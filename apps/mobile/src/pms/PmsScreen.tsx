import { t as sessionText } from "@hum/i18n/session";
import {
  dayLabel,
  dayWithYear,
  type PmCapabilities,
  type PmListItem,
  type PmOutcome,
  type PmRow as PmRecord,
  type PmRowOpenOrder,
  type PmRowSkipTarget,
  type PmStateFilter,
  type PmSwitchMove,
  pmAfterSave,
  pmApplyBody,
  pmApplyRefusal,
  pmChecklistLine,
  pmControlText,
  pmHasTime,
  pmInstructionsLine,
  pmPartsLine,
  pmStaleText,
  pmStateFilters,
  pmSwitchLabel,
  pmSwitchOffer,
  pmTriggerChoice,
  routesByAsset,
  spokenText,
  type WorkSubType,
} from "@hum/session";
import { nativeTextStyle, radius, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Animated,
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import type { AskParts } from "../ask/AskHum";
import {
  Fab,
  fabHeight,
  InfoRow,
  OptionSheet,
  SearchEmpty,
  SecondaryAction,
  Section,
  Segments,
  SkeletonRows,
} from "../asset-types/ui";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  Chip,
  useRecordActivity,
} from "../audit/ui";
import { Note, TextButton } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import type { PartsApi } from "../parts/api.ts";
import { useBack } from "../shell/back-handler.ts";
import { tabLabels } from "../shell/copy.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { barShowsTitle, touchTarget } from "../shell/layout.ts";
import type { PmsOpen } from "../shell/pm-trail.ts";
import { LoadFailedNote } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { useDisclosure } from "../shell/useDisclosure";
import { Banner, BarButton, ScreenBar, Snackbar } from "../sites/ui";
import type { PmDetail, PmsApi } from "./api.ts";
import {
  afterSaveWords,
  applyRefusalText,
  cachedNote,
  orderName,
  type PmReadCache,
  type RemoteView,
  versionByLine,
} from "./contents.ts";
import { pmCopy } from "./copy.ts";
import type { PmDraftsApi } from "./drafts/api.ts";
import { SavedProvenance } from "./drafts/SavedProvenance";
import { IntervalProposal } from "./IntervalProposal";
import { modeHelp } from "./meter-form.ts";
import {
  cycleRowText,
  lastOutcomeFailed,
  meterSettingRows,
  openOrderLines,
  orderUnit,
  type SettingRow,
  savedOrderWords,
} from "./meter-page.ts";
import type { PmSetupMeters } from "./meter-setup.ts";
import { dueLine, intervalText, opensAtText } from "./meter-text.ts";
import {
  happenedText,
  mayEdit,
  nextText,
  openOrderText,
  outcomePill,
  type PmEntry,
  type PmFacts,
  pausedLine,
  pmEntries,
  refusalText,
  settledSkips,
  skipOffer,
  skipUndoable,
  stateNotes,
  statePill,
  toleranceSource,
  toleranceText,
  urgencyText,
  weekBandText,
  workTypeText,
} from "./model.ts";
import { PmDueLine } from "./PmDueLine";
import { PmForm } from "./PmForm";
import { PmNextDue } from "./PmNextDue";
import {
  type ContentsKind,
  ContentsPage,
  Layer,
  shown,
  useRemote,
  VersionHistoryPage,
  VersionPage,
} from "./PmPages";
import { PmStaleList } from "./PmStaleList";
import { PmSwitchSheet } from "./PmSwitchSheet";
import { SkipSheet, StatusPill, useBackground } from "./parts";
import { NoRoutes, RouteListRow, RoutePage } from "./RouteParts";
import { routeCopy } from "./route-copy.ts";
import {
  type PmKind,
  pmsListScreen,
  type RouteEntry,
  routeEntries,
} from "./route-model.ts";
import type { RouteNode } from "./route-store.ts";
import {
  mergePm,
  type PmControlOutcome,
  type PmOrderLink,
  staleKey,
  switchedText,
  withAnswers,
} from "./state-controls.ts";
import type { PmSkipResult } from "./store.ts";

export interface PhonePms {
  siteId: string;
  siteName: string;
  timeZone: string;
  /** The site's calendar day. */
  today: string;
  /** The phone holds the site's synced records. */
  held: boolean;
  online: boolean;
  /** The last sync failed while online. */
  failed: boolean;
  facts: PmFacts;
  /** The site's routes: one PM, many assets (#522). */
  routes: readonly RouteNode[];
  may: PmCapabilities;
  crews: readonly { id: string; name: string }[];
  /** Preventive sub-types only. */
  subTypes: readonly WorkSubType[];
  api: PmsApi;
  /** Hum's PM drafts (#525), online only. */
  drafts: PmDraftsApi;
  partsApi: Pick<PartsApi, "listParts">;
  /** The reader's name, for `by you` on a draft's decisions. */
  me: string;
  reads: PmReadCache;
  audit: AuditAccess | null;
  skip: (
    pmId: string,
    target: PmRowSkipTarget,
    reason: string,
    becausePaused: boolean,
  ) => PmSkipResult;
  withdraw: (changeId: string) => boolean;
  discard: (changeId: string) => void;
  /** Sync now: after a REST save, and `Try again`. */
  refresh: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  meters: PmSetupMeters;
}

type FormOpen = { kind: "new" } | { kind: "edit"; pmId: string };

export function PmsScreen({
  data,
  ask,
  onShow,
  startAt,
  from,
  back,
  reportBack,
  asset,
  onOpenWorkOrder,
  coveredByOrder = false,
  onClose,
}: {
  data: PhonePms;
  /** Left off the PM form, so an unsaved draft is never asked over. */
  ask?: AskParts | null;
  /** The PM or route now on screen, or null for the list. */
  onShow?: (pmId: string | null) => void;
  /** Open straight on a PM's page: Back then leaves the PM screens. */
  startAt: string | null;
  from: "more" | "work";
  back?: string;
  reportBack?: PmsOpen["reportBack"];
  asset?: { id: string; name: string; create: boolean };
  /** With the code of the PM page it opens from, for its Back. */
  onOpenWorkOrder: (id: string, pmCode: string) => void;
  coveredByOrder?: boolean;
  onClose: (message?: string) => void;
}) {
  const [pmId, setPmId] = useState<string | null>(startAt);
  const show = useRef(onShow);
  useEffect(() => {
    show.current = onShow;
  });
  useEffect(() => {
    show.current?.(pmId);
  }, [pmId]);
  const [form, setForm] = useState<FormOpen | null>(
    asset?.create ? { kind: "new" } : null,
  );
  const [stale, setStale] = useState(false);
  const [answers, setAnswers] = useState<ReadonlyMap<string, PmRecord>>(
    new Map(),
  );
  const [message, setWords] = useState<{
    text: string;
    order: PmOrderLink | null;
  } | null>(null);
  const setMessage = (text: string | null, order?: PmOrderLink | null) =>
    setWords(text === null ? null : { text, order: order ?? null });
  const formAlone = asset !== undefined && pmId === null;
  const closeForm = (text?: string) => {
    if (formAlone) return onClose(text);
    setForm(null);
    if (text) setMessage(text);
  };
  const [openWhenHeld, setOpenWhenHeld] = useState<string | null>(null);
  const [synced, setSynced] = useState<ReadonlySet<string>>(new Set());
  const seen = useRef(new Map<string, string>());
  const withdrawn = useRef(new Set<string>());
  const entries = useMemo(
    () =>
      pmEntries({
        ...data.facts,
        nodes: withAnswers(data.facts.nodes, answers),
        today: data.today,
      }),
    [data.facts, data.today, answers],
  );
  const routes = useMemo(
    () => routeEntries(data.routes, data.facts.siteShare),
    [data.routes, data.facts.siteShare],
  );
  const heldIds = useMemo(
    () => new Set([...entries, ...routes].map((e) => e.node.pm.id)),
    [entries, routes],
  );
  const entry = pmId ? entries.find((e) => e.node.pm.id === pmId) : undefined;
  const route = pmId ? routes.find((e) => e.node.pm.id === pmId) : undefined;

  useEffect(() => {
    const { now, synced: done } = settledSkips(
      seen.current,
      [...data.facts.nodes, ...data.routes],
      withdrawn.current,
    );
    seen.current = now;
    if (done.length > 0) setSynced((was) => new Set([...was, ...done]));
  }, [data.facts.nodes, data.routes]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  const missing =
    pmId !== null && data.held && entry === undefined && route === undefined;
  useEffect(() => {
    if (!missing) return;
    setForm(null);
    setMessage(pmCopy.notFound);
    if (startAt) onClose(asset ? pmCopy.notFound : undefined);
    else setPmId(null);
  }, [missing, startAt, onClose, asset]);

  useEffect(() => {
    if (form && !data.may.build) closeForm(pmCopy.notAllowed);
  }, [form, data.may.build]);

  useEffect(() => {
    if (!openWhenHeld || !heldIds.has(openWhenHeld)) return;
    setOpenWhenHeld(null);
    setPmId(openWhenHeld);
  }, [openWhenHeld, heldIds]);

  const apply = async (
    outcome: Extract<ReturnType<typeof pmAfterSave>, { kind: "ask" }>,
    id: string,
  ) => {
    const answer = await data.api.apply(id, pmApplyBody(outcome));
    if (answer.kind === "ok") {
      data.reads.put(`detail:${id}`, answer.value, new Date());
      setMessage(pmCopy.applied(orderName(outcome.order), outcome.to));
      return data.refresh();
    }
    if (answer.kind === "refused") {
      const lost = answer.error.error;
      if (lost === "signed_out" || lost === "session_ended")
        return data.onLost(lost);
    }
    const refusal =
      answer.kind === "unreachable"
        ? "unreachable"
        : (pmApplyRefusal(answer.error.error) ?? "failed");
    const now = await data.api.detail(id);
    if (now.kind === "ok")
      data.reads.put(`detail:${id}`, now.value, new Date());
    Alert.alert(
      pmCopy.applyRefusedTitle,
      applyRefusalText(
        refusal,
        outcome.order,
        now.kind === "ok" ? now.value.open : null,
      ),
      [{ text: pmCopy.done }],
    );
  };
  const afterSave = (detail: PmDetail) => {
    const id = detail.pm.id;
    data.reads.put(`detail:${id}`, detail, new Date());
    const outcome = pmAfterSave(detail, data.may);
    const kept = savedOrderWords(detail);
    if (outcome.kind === "none" && kept?.note)
      return Alert.alert(kept.note.title, kept.note.body, [
        { text: pmCopy.done },
      ]);
    const words = afterSaveWords(outcome, kept?.due);
    if (!words) return;
    if (words.kind === "message") return setMessage(words.text);
    if (words.kind === "started")
      return Alert.alert(words.title, words.body, [{ text: pmCopy.done }]);
    if (outcome.kind !== "ask") return;
    Alert.alert(words.title, words.body, [
      { text: pmCopy.keepCurrent, style: "cancel" },
      { text: pmCopy.updateOrder, onPress: () => void apply(outcome, id) },
    ]);
  };
  const saved = (detail: PmDetail, isNew: boolean) => {
    if (formAlone) {
      data.refresh();
      afterSave(detail);
      return onClose(pmCopy.created);
    }
    setForm(null);
    setMessage(isNew ? pmCopy.created : pmCopy.saved);
    if (isNew) setOpenWhenHeld(detail.pm.id);
    else setPmId(detail.pm.id);
    data.refresh();
    afterSave(detail);
  };
  const keepServerCopy = (pm: PmRecord, open?: PmRowOpenOrder | null) => {
    setAnswers((was) => new Map(was).set(pm.id, pm));
    const list = data.reads.get<PmRecord[]>(staleKey(data.siteId));
    if (list)
      data.reads.put(
        staleKey(data.siteId),
        mergePm(list.value, pm, open),
        new Date(list.at),
      );
    data.refresh();
  };
  const openOrder = (id: string, label: string, code: string | null) => {
    if (data.facts.orders.some((order) => order.id === id))
      return onOpenWorkOrder(id, label);
    setMessage(pmCopy.orderArriving, { id, code });
    data.refresh();
  };
  const formEntry =
    form?.kind === "edit"
      ? entries.find((e) => e.node.pm.id === form.pmId)
      : undefined;
  const pageBack = asset
    ? asset.name
    : startAt
      ? (back ?? backLabelFor(from))
      : stale
        ? pmStaleText.entry()
        : pmCopy.back;
  const leavePage = startAt ? () => onClose() : () => setPmId(null);
  const undoSkip = (changeId: string) => {
    withdrawn.current.add(changeId);
    data.withdraw(changeId);
  };
  const page = route ? (
    <RoutePage
      key={route.node.pm.id}
      ask={ask}
      data={data}
      entry={route}
      synced={synced.has(route.node.pm.id)}
      backLabel={reportBack?.label ?? pageBack}
      onBack={leavePage}
      onBackPress={
        reportBack &&
        (() => {
          reportBack.onPress();
          leavePage();
        })
      }
      onOpenWorkOrder={(id, label) => openOrder(id, label, null)}
      onUndo={undoSkip}
      onMessage={setMessage}
    />
  ) : pmId ? (
    <PmPage
      key={pmId}
      ask={ask}
      data={data}
      entry={entry ?? null}
      synced={synced.has(pmId)}
      backLabel={pageBack}
      onBack={leavePage}
      onOpenWorkOrder={(id, label) => openOrder(id, label, null)}
      coveredByOrder={coveredByOrder}
      onEdit={() => setForm({ kind: "edit", pmId })}
      onUndo={undoSkip}
      onServerCopy={(detail) => {
        data.reads.put(`detail:${detail.pm.id}`, detail, new Date());
        keepServerCopy(detail.pm);
      }}
      onIntervalApproved={(detail) => {
        setMessage(pmCopy.saved);
        keepServerCopy(detail.pm);
        afterSave(detail);
      }}
      onMessage={setMessage}
    />
  ) : null;
  const covered = page !== null || form !== null;
  const bottomInset = useBottomInset();

  return (
    <View style={StyleSheet.absoluteFill}>
      {startAt || asset ? null : (
        <View
          style={StyleSheet.absoluteFill}
          pointerEvents={covered || stale ? "none" : "auto"}
          accessibilityElementsHidden={covered || stale}
          importantForAccessibility={
            covered || stale ? "no-hide-descendants" : "auto"
          }
        >
          <PmList
            ask={ask}
            data={data}
            entries={entries}
            routes={routes}
            backLabel={backLabelFor(from)}
            onBack={() => onClose()}
            onOpen={(id) => {
              Keyboard.dismiss();
              setPmId(id);
            }}
            onNew={() => setForm({ kind: "new" })}
            onStale={() => {
              Keyboard.dismiss();
              setStale(true);
            }}
          />
        </View>
      )}
      {stale ? (
        <Layer covered={covered}>
          <PmStaleList
            ask={ask}
            data={data}
            synced={heldIds}
            covered={covered}
            onOpenPm={setPmId}
            onOpenWorkOrder={(order) =>
              openOrder(order.id, pmStaleText.entry(), order.code)
            }
            onRaised={keepServerCopy}
            onMessage={setMessage}
            onBack={() => setStale(false)}
          />
        </Layer>
      ) : null}
      {page ? (
        <View
          style={StyleSheet.absoluteFill}
          pointerEvents={form ? "none" : "auto"}
          accessibilityElementsHidden={form !== null}
          importantForAccessibility={form ? "no-hide-descendants" : "auto"}
        >
          {page}
        </View>
      ) : null}
      {form && (form.kind === "new" || formEntry) ? (
        <PmForm
          data={data}
          entry={formEntry ?? null}
          assetId={asset?.id}
          onSaved={saved}
          onGone={(text) => {
            data.refresh();
            closeForm(text);
          }}
          onClose={(changed) => {
            if (changed) {
              data.refresh();
              afterSave(changed);
            }
            closeForm();
          }}
        />
      ) : null}
      {message && !form ? (
        <Snackbar
          text={message.text}
          action={
            message.order
              ? {
                  label: pmControlText.openOrder(message.order.code),
                  onPress: () => {
                    if (message.order)
                      openOrder(
                        message.order.id,
                        pmStaleText.entry(),
                        message.order.code,
                      );
                  },
                }
              : undefined
          }
          bottom={bottomInset + spacing.lg}
        />
      ) : null}
    </View>
  );
}

function backLabelFor(from: "more" | "work"): string {
  return from === "work" ? pmCopy.workOrderBack : tabLabels.more;
}

function PmList({
  ask,
  data,
  entries,
  routes,
  backLabel,
  onBack,
  onOpen,
  onNew,
  onStale,
}: {
  ask: AskParts | null | undefined;
  data: PhonePms;
  entries: readonly PmEntry[];
  routes: readonly RouteEntry[];
  backLabel: string;
  onBack: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  onStale: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const background = useBackground();
  const ios = platform === "ios";
  const [query, setQuery] = useState("");
  const [state, setState] = useState<PmStateFilter>("all");
  const [dueFirst, setDueFirst] = useState(false);
  const [kind, setKind] = useState<PmKind>("all");
  const [picking, setPicking] = useState(false);
  useBack(onBack);
  const { screen, notice } = pmsListScreen({
    held: data.held,
    online: data.online,
    failed: data.failed,
    entries,
    routes,
    kind,
    filter: { query, state, dueFirst },
    may: data.may,
  });
  const byId = useMemo(
    () => new Map(entries.map((e) => [e.node.pm.id, e])),
    [entries],
  );
  const showNew = data.may.build && data.online && data.held;
  const filtering = screen.kind === "list" || screen.kind === "no_matches";
  const onRoutes = useMemo(
    () => routesByAsset(routes.map((e) => e.view.pm)),
    [routes],
  );
  const total = screen.kind === "list" ? (screen.list?.total ?? 0) : null;
  const assetPms = kind === "routes" ? 0 : (total ?? entries.length);
  const shownRoutes =
    kind === "assets"
      ? 0
      : screen.kind === "list"
        ? screen.routes.length
        : routes.length;

  let body: React.ReactNode;
  switch (screen.kind) {
    case "loading":
      body = <SkeletonRows />;
      break;
    case "failed":
      body = (
        <LoadFailedNote
          title={pmCopy.failedTitle}
          body={pmCopy.failedBody}
          action={{ label: pmCopy.tryAgain, onPress: data.refresh }}
        />
      );
      break;
    case "uncached":
      body = (
        <Banner
          icon="no-connection"
          lead={pmCopy.uncachedTitle}
          body={pmCopy.uncachedBody}
          inset={ios}
          stacked
        />
      );
      break;
    case "empty":
      body = (
        <View style={[styles.empty, ios ? null : styles.margin]}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.centre}
          >
            {pmCopy.emptyTitle(data.siteName)}
          </HumText>
          <HumText
            type="body"
            color={colors.textSecondary}
            style={styles.centre}
          >
            {screen.mayCreate ? pmCopy.emptyBodyBuild : pmCopy.emptyBody}
          </HumText>
          {screen.mayCreate ? (
            <SecondaryAction
              label={pmCopy.newPm}
              onPress={onNew}
              align="center"
            />
          ) : null}
        </View>
      );
      break;
    case "no_routes":
      body = <NoRoutes />;
      break;
    case "no_matches":
      body = (
        <View style={ios ? null : styles.margin}>
          <SearchEmpty
            title={
              screen.query.trim()
                ? pmCopy.noMatchTitle(screen.query.trim())
                : pmCopy.noStateTitle(pmCopy.filters[screen.state])
            }
            body={
              routes.length > 0 ? routeCopy.noMatchesBody : pmCopy.noMatchBody
            }
            reset={{
              label: pmCopy.resetSearch,
              onPress: () => {
                setQuery("");
                setState("all");
              },
            }}
          />
        </View>
      );
      break;
    case "list":
      body = (
        <>
          {screen.routes.length > 0 ? (
            <Section title={routeCopy.group} count={screen.routes.length}>
              {screen.routes.map((route) => (
                <RouteListRow
                  key={route.node.pm.id}
                  entry={route}
                  onPress={() => onOpen(route.node.pm.id)}
                />
              ))}
            </Section>
          ) : null}
          {screen.list?.groups.map((group) => (
            <AssetGroup
              key={group.asset.id}
              title={
                group.asset.code
                  ? `${group.asset.name} · ${group.asset.code}`
                  : group.asset.name
              }
              note={alsoOn(onRoutes.get(group.asset.id))}
            >
              {group.items.map((item) => (
                <ListItem
                  key={itemKey(item)}
                  item={item}
                  byId={byId}
                  onOpen={onOpen}
                />
              ))}
            </AssetGroup>
          ))}
        </>
      );
  }

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : pmCopy.title}
        back={{ label: backLabel, onPress: onBack }}
        trailing={
          ios && showNew ? (
            <View style={styles.barEnd}>
              {ask?.trigger(true)}
              <BarButton label={pmCopy.newPm} align="end" onPress={onNew} />
            </View>
          ) : (
            ask?.trigger(true)
          )
        }
      />
      {ask?.strip}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          ios ? styles.iosBody : styles.androidBody,
          {
            paddingBottom:
              bottomInset +
              spacing["3xl"] +
              (showNew && !ios ? fabHeight + spacing.lg : 0),
          },
        ]}
      >
        {ios || !barShowsTitle(platform, fontScale) ? (
          <View style={[styles.titleBlock, ios ? null : styles.margin]}>
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {pmCopy.title}
            </HumText>
            {data.held && assetPms + shownRoutes > 0 ? (
              <HumText type="body" color={colors.textSecondary}>
                {routes.length === 0
                  ? pmCopy.count(assetPms)
                  : [
                      assetPms > 0 && routeCopy.assetPmCount(assetPms),
                      shownRoutes > 0 && routeCopy.routeCount(shownRoutes),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </HumText>
            ) : null}
          </View>
        ) : null}
        {notice === "offline" ? (
          <Banner
            icon="no-connection"
            lead={pmCopy.savedOffline}
            body=""
            inset={ios}
          />
        ) : notice === "failed" ? (
          <Banner
            icon="alert"
            lead={pmCopy.savedFailed}
            body=""
            inset={ios}
            action={{ label: pmCopy.tryAgain, onPress: data.refresh }}
          />
        ) : null}
        {filtering || screen.kind === "no_routes" ? (
          <View style={ios ? null : styles.margin}>
            <Segments
              label={routeCopy.kind}
              choices={kindChoices}
              value={kind}
              onChange={setKind}
              stackLarge
            />
          </View>
        ) : null}
        {filtering ? (
          <>
            <SearchField
              placeholder={routes.length > 0 ? routeCopy.search : pmCopy.search}
              value={query}
              onChange={setQuery}
            />
            <View style={[styles.filterRow, ios ? null : styles.margin]}>
              <Chip
                label={`${pmCopy.filterLabel}, ${pmCopy.filters[state]}`}
                shown={pmCopy.filters[state]}
                wrap
                chosen={state !== "all"}
                menu
                onPress={() => setPicking(true)}
              />
              {kind !== "routes" && (
                <Chip
                  label={pmCopy.dueFirstLabel}
                  shown={pmCopy.dueFirst}
                  chosen={dueFirst}
                  wrap
                  onPress={() => setDueFirst(!dueFirst)}
                />
              )}
              <SecondaryAction label={pmStaleText.entry()} onPress={onStale} />
            </View>
          </>
        ) : null}
        {body}
      </ScrollView>
      {showNew && !ios ? (
        <View style={[styles.fabSlot, { bottom: bottomInset + spacing.lg }]}>
          <Fab label={pmCopy.newPm} icon="plus" onPress={onNew} />
        </View>
      ) : null}
      {picking ? (
        <OptionSheet
          title={pmCopy.filterLabel}
          options={pmStateFilters.map((value) => ({
            id: value,
            label: pmCopy.filters[value],
          }))}
          selected={state}
          onPick={(id) => {
            setPicking(false);
            setState(id as PmStateFilter);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

const kindChoices = (["all", "assets", "routes"] as const).map((value) => ({
  value,
  label: routeCopy.kinds[value],
}));

const alsoOn = (count: number | undefined) =>
  count ? routeCopy.alsoOn(count) : undefined;

const itemKey = (item: PmListItem<PmEntry["node"]["pm"]>) =>
  item.kind === "row" ? item.row.pm.id : `week:${item.week_start}`;

function ListItem({
  item,
  byId,
  onOpen,
}: {
  item: PmListItem<PmEntry["node"]["pm"]>;
  byId: ReadonlyMap<string, PmEntry>;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  const row = (view: PmEntry["view"]) => (
    <PmRow
      key={view.pm.id}
      view={view}
      entry={byId.get(view.pm.id)}
      onPress={() => onOpen(view.pm.id)}
    />
  );
  if (item.kind === "row") return row(item.row);
  return (
    <View>
      <HumText
        type="meta"
        color={colors.textSecondary}
        style={[styles.band, styles.strong]}
      >
        {weekBandText(item.week_start)}
      </HumText>
      {item.rows.map((view, i) => (
        <Fragment key={view.pm.id}>
          {i > 0 ? (
            <View style={[styles.line, { backgroundColor: colors.hairline }]} />
          ) : null}
          {row(view)}
        </Fragment>
      ))}
    </View>
  );
}

function PmRow({
  view,
  entry,
  onPress,
}: {
  view: PmEntry["view"];
  entry: PmEntry | undefined;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const sync = entry?.node.sync ?? "synced";
  const interval = intervalText(view.pm);
  const due = entry ? dueLine(entry.due) : null;
  const state = statePill(view);
  const paused = pausedLine(view);
  const last = view.last ? outcomePill(view.last.outcome) : null;
  const pill = sync === "synced" ? null : { ...stateTag(sync), reason: null };
  return (
    <Press
      label={[
        view.pm.title,
        view.pm.code,
        interval,
        ...(due
          ? [
              due.lead,
              due.likely ? sessionText("session.pm-meter.likelyFirst") : null,
              due.about,
              ...due.lines,
              due.check,
            ]
          : [nextText(view.next)]),
        state.label,
        paused,
        view.open?.code && routeCopy.orderOpen(view.open.code),
        pmCopy.lastOutcome,
        last?.label ?? pmCopy.noCyclesYet,
        pill?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={[styles.row, { minHeight: ios ? 60 : 72, paddingVertical: 16 }]}
    >
      <View style={[styles.fill, { gap: 6 }]}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
        >
          <HumText
            type="body-large"
            style={styles.strong}
            color={colors.textPrimary}
          >
            {view.pm.title}
          </HumText>
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {[view.pm.code, interval].filter(Boolean).join(" · ")}
        </HumText>
        {due && entry ? (
          <>
            <PmDueLine view={entry.due} />
            <View style={styles.pills}>
              <StatusPill pill={state} />
            </View>
          </>
        ) : (
          <View style={styles.pills}>
            <HumText type="body" color={colors.textPrimary}>
              {nextText(view.next)}
            </HumText>
            <StatusPill pill={state} />
          </View>
        )}
        {paused ? (
          <HumText type="meta" color={colors.textSecondary}>
            {paused}
          </HumText>
        ) : null}
        {view.open?.code && (
          <View style={styles.pills}>
            <Icon name="work-order" size={14} color={colors.textSecondary} />
            <HumText type="meta" color={colors.textSecondary}>
              {routeCopy.orderOpen(view.open.code)}
            </HumText>
          </View>
        )}
        {last && (
          <View style={styles.pills}>
            <HumText type="meta" color={colors.textSecondary}>
              {pmCopy.lastOutcome}
            </HumText>
            <StatusPill pill={last} />
          </View>
        )}
        {pill ? <RowPill pill={pill} style={styles.pill} fit /> : null}
      </View>
      {ios ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

function SearchField({
  placeholder,
  value,
  onChange,
}: {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View
      style={[
        styles.search,
        ios ? null : styles.margin,
        {
          minHeight: touchTarget[platform].size,
          borderRadius: ios ? radius.md + 2 : radius.pill,
          backgroundColor: colors.surface,
          borderColor:
            ios && scheme === "light" ? colors.hairline : colors.hairlineStrong,
        },
      ]}
    >
      <Icon name="search" size={18} color={colors.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.focus}
        accessibilityLabel={spokenText(placeholder)}
        autoCorrect={false}
        spellCheck={false}
        returnKeyType="search"
        style={[
          styles.searchInput,
          {
            color: colors.textPrimary,
            fontSize: nativeTextStyle(platform, "body-large").fontSize,
          },
        ]}
      />
      {value ? (
        <Press
          label={pmCopy.clearSearch}
          onPress={() => onChange("")}
          style={styles.clear}
        >
          <Icon name="close" size={16} color={colors.textMuted} />
        </Press>
      ) : null}
    </View>
  );
}

function PmPage({
  ask,
  data,
  entry,
  synced,
  backLabel,
  onBack,
  onOpenWorkOrder,
  coveredByOrder,
  onEdit,
  onUndo,
  onServerCopy,
  onIntervalApproved,
  onMessage,
}: {
  ask: AskParts | null | undefined;
  data: PhonePms;
  /** null until the phone holds the PM (a work order opened it early). */
  entry: PmEntry | null;
  synced: boolean;
  backLabel: string;
  onBack: () => void;
  onOpenWorkOrder: (id: string, pmCode: string) => void;
  coveredByOrder: boolean;
  onEdit: () => void;
  onUndo: (changeId: string) => void;
  onServerCopy: (detail: PmDetail) => void;
  onIntervalApproved: (detail: PmDetail) => void;
  onMessage: (text: string) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const background = useBackground();
  const ios = platform === "ios";
  const [skipping, setSkipping] = useState<PmRowSkipTarget | null>(null);
  const [switching, setSwitching] = useState<PmSwitchMove | null>(null);
  const [denied, setDenied] = useState(false);
  const [pages, setPages] = useState<readonly PmPagePush[]>([]);
  const activity = useRecordActivity(
    entry ? data.audit : null,
    "pm",
    entry?.node.pm.id ?? "",
  );
  useBack(onBack);
  const pm = entry?.node.pm;
  const title = pm?.title ?? pmCopy.title;
  const offer =
    entry && !denied ? pmSwitchOffer(entry.view, data.may, data.online) : null;
  const settle = (
    move: PmSwitchMove,
    outcome: PmControlOutcome<PmDetail, PmDetail>,
  ) => {
    switch (outcome.kind) {
      case "done":
      case "happened": {
        const now = outcome.kind === "done" ? outcome.value : outcome.fresh;
        setSwitching(null);
        onServerCopy(now);
        return onMessage(switchedText(move, now.pm));
      }
      case "refused":
      case "uncertain":
        return outcome.fresh ? onServerCopy(outcome.fresh) : data.refresh();
      case "access":
        setSwitching(null);
        setDenied(true);
        if (outcome.fresh) onServerCopy(outcome.fresh);
        else data.refresh();
        return onMessage(pmCopy.accessLost);
      case "signed_out":
        return data.onLost(outcome.error);
    }
  };
  const push = (page: PmPagePush) => setPages((was) => [...was, page]);
  const pop = () => setPages((was) => was.slice(0, -1));
  const backTo = (at: number) => {
    const under = pages[at - 1];
    return {
      label: !under
        ? (pm?.code ?? pmCopy.pmBack)
        : under.kind === "history"
          ? pmCopy.versionHistory
          : pmCopy.version(under.kind === "version" ? under.number : 0),
      onPress: pop,
    };
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <Layer covered={pages.length > 0}>
        <ScreenBar
          kind="screen"
          title={ios ? null : (pm?.code ?? pmCopy.title)}
          back={{ label: backLabel, onPress: onBack }}
          trailing={ask?.trigger(true)}
        />
        {ask?.strip}
        <ScrollView
          onScroll={data.audit?.maySee ? activity.onScroll : undefined}
          scrollEventThrottle={100}
          contentContainerStyle={[
            ios ? styles.iosBody : styles.androidBody,
            { paddingBottom: bottomInset + spacing["3xl"] },
          ]}
        >
          {ios || !barShowsTitle(platform, fontScale) ? (
            <View style={[styles.titleBlock, ios ? null : styles.margin]}>
              <HumText
                type="title-page"
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {title}
              </HumText>
              {entry ? (
                <HumText type="body" color={colors.textSecondary}>
                  {[pm?.code, entry.asset.name, entry.asset.code]
                    .filter(Boolean)
                    .join(" · ")}
                </HumText>
              ) : null}
            </View>
          ) : (
            <View style={[styles.titleBlock, styles.margin]}>
              <HumText
                type="title-section"
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {title}
              </HumText>
              {entry ? (
                <HumText type="body" color={colors.textSecondary}>
                  {[entry.asset.name, entry.asset.code]
                    .filter(Boolean)
                    .join(" · ")}
                </HumText>
              ) : null}
            </View>
          )}
          {entry ? (
            <PageBody
              data={data}
              entry={entry}
              synced={synced}
              onOpenWorkOrder={(id) =>
                onOpenWorkOrder(id, entry.node.pm.code ?? pmCopy.title)
              }
              offer={offer}
              onSwitch={setSwitching}
              onSkip={setSkipping}
              onEdit={onEdit}
              onUndo={onUndo}
              onPush={push}
              proposal={
                <IntervalProposal
                  data={data}
                  entry={entry}
                  onOpenWorkOrder={(id) =>
                    onOpenWorkOrder(id, entry.node.pm.code ?? pmCopy.title)
                  }
                  covered={coveredByOrder}
                  onApproved={onIntervalApproved}
                  onServerCopy={onServerCopy}
                  onMessage={onMessage}
                />
              }
            />
          ) : data.held ? null : (
            <Banner
              icon="no-connection"
              lead={pmCopy.uncachedTitle}
              body={pmCopy.uncachedBody}
              inset={ios}
              stacked
            />
          )}
          {entry && data.audit?.maySee ? (
            <>
              <Section title={activityTabLabel(activity)} />
              <View style={ios ? styles.bleed : null}>
                <ActivityPanel
                  activity={activity}
                  access={data.audit}
                  name={entry.node.pm.title}
                  code={entry.node.pm.code}
                />
              </View>
            </>
          ) : null}
        </ScrollView>
      </Layer>
      {pm
        ? pages.map((page, at) => (
            <Layer key={`${page.kind}:${at}`} covered={at < pages.length - 1}>
              {page.kind === "history" ? (
                <VersionHistoryPage
                  ask={ask}
                  data={data}
                  pmId={pm.id}
                  back={backTo(at)}
                  onOpen={(number) => push({ kind: "version", number })}
                />
              ) : page.kind === "version" ? (
                <VersionPage
                  ask={ask}
                  data={data}
                  pmId={pm.id}
                  number={page.number}
                  back={backTo(at)}
                />
              ) : (
                <ContentsPage
                  ask={ask}
                  data={data}
                  pmId={pm.id}
                  kind={page.kind}
                  steps={pm.checklist ?? []}
                  parts={pm.parts ?? []}
                  back={backTo(at)}
                />
              )}
            </Layer>
          ))
        : null}
      {skipping && entry ? (
        <SkipSheet
          data={data}
          pmId={entry.node.pm.id}
          unit={entry.view.pm.meter?.unit}
          target={skipping}
          onDone={(text) => {
            setSkipping(null);
            onMessage(text);
          }}
          onClose={() => setSkipping(null)}
        />
      ) : null}
      {switching && entry ? (
        <PmSwitchSheet
          api={data.api}
          entry={entry}
          move={switching}
          online={data.online}
          onOutcome={(outcome) => settle(switching, outcome)}
          onOpenWorkOrder={(order) =>
            onOpenWorkOrder(order.id, entry.node.pm.code ?? pmCopy.title)
          }
          onClose={() => setSwitching(null)}
        />
      ) : null}
    </View>
  );
}

type PmPagePush =
  | { kind: ContentsKind }
  | { kind: "history" }
  | { kind: "version"; number: number };

function PageBody({
  data,
  entry,
  synced,
  onOpenWorkOrder,
  offer,
  onSwitch,
  onSkip,
  onEdit,
  onUndo,
  onPush,
  proposal,
}: {
  data: PhonePms;
  entry: PmEntry;
  synced: boolean;
  onOpenWorkOrder: (id: string) => void;
  offer: PmSwitchMove | null;
  onSwitch: (move: PmSwitchMove) => void;
  onSkip: (target: PmRowSkipTarget) => void;
  onEdit: () => void;
  onUndo: (changeId: string) => void;
  onPush: (page: PmPagePush) => void;
  proposal: React.ReactNode;
}) {
  const { platform } = useShell();
  const ios = platform === "ios";
  const { node, view } = entry;
  const pm = node.pm;
  const skipTarget = skipOffer(entry, data.may);
  const editable = mayEdit(entry, data.may, data.online);
  const subType = data.subTypes.find((s) => s.id === pm.sub_type_id);
  const crew = data.crews.find((c) => c.id === pm.default_crew_id);
  const pad = ios ? null : styles.margin;
  const remote = useRemote<PmDetail>(
    data,
    `detail:${pm.id}`,
    () => data.api.detail(pm.id),
    view.last?.id,
  ).view;
  const meter = view.pm.meter ?? null;
  const unit = meter?.unit ?? null;
  const cycleUnit = orderUnit(node, data.meters.of(pm.asset_id));
  const meterNote = shown(remote)?.meter_note ?? null;
  const meterRows = meterSettingRows(pm, {
    meter,
    cycleStart: pm.triggers?.meter?.start ?? null,
  });
  const anyOpen = entry.open;
  const openRow = (
    <InfoRow
      label={pmCopy.openWorkOrder}
      value={anyOpen ? (anyOpen.code ?? pmCopy.openWorkOrder) : pmCopy.noneOpen}
      detail={
        anyOpen
          ? (openOrderLines(anyOpen, unit) ??
            openOrderText(anyOpen) ??
            undefined)
          : unit !== null
            ? (opensAtText(entry.due, unit) ?? undefined)
            : undefined
      }
      onPress={anyOpen ? () => onOpenWorkOrder(anyOpen.id) : undefined}
      plain={!anyOpen}
    />
  );

  return (
    <>
      {stateNotes(entry, data.timeZone).map(({ key, order, ...note }) => (
        <View key={key} style={pad}>
          <Note
            {...note}
            action={
              order ? (
                <TextButton
                  align="start"
                  label={pmControlText.openOrder(order.code)}
                  onPress={() => onOpenWorkOrder(order.id)}
                />
              ) : undefined
            }
          />
        </View>
      ))}
      {node.skip && node.refusal ? (
        <View style={pad}>
          <Note
            tone="redline"
            icon="alert"
            title={pmCopy.refusedTitle}
            body={refusalText(node.refusal)}
            action={
              <TextButton
                align="start"
                label={pmCopy.discard}
                onPress={() => data.discard(node.refusal?.change_id ?? "")}
              />
            }
          />
        </View>
      ) : node.skip ? (
        <Section foot={pmCopy.pendingKeeps}>
          <InfoRow
            label={pmCopy.pendingSkip(node.skip.cycle_index)}
            detail={node.skip.reason}
            trailing={
              node.sync === "synced" ? undefined : (
                <RowPill pill={{ ...stateTag(node.sync), reason: null }} />
              )
            }
            plain
          />
          {skipUndoable(node) ? (
            <InfoRow
              label={pmCopy.undo}
              onPress={() => onUndo(node.skip?.change_id ?? "")}
            />
          ) : null}
        </Section>
      ) : synced ? (
        <View style={pad}>
          <RowPill
            pill={{ label: pmCopy.skipSynced, tone: "clear", reason: null }}
            style={styles.pill}
            fit
          />
        </View>
      ) : null}
      {proposal}
      <PmNextDue
        view={entry.due}
        timeZone={data.timeZone}
        openCode={anyOpen?.code ?? null}
        note={
          meterNote && meter
            ? {
                note: meterNote,
                meter: meter.name,
                unit: meter.unit,
                pm: pm.code ?? pm.title,
              }
            : null
        }
        noPoint={
          <InfoRow
            label={pmCopy.nextDue}
            value={nextText(view.next)}
            spoken={[
              pmCopy.nextDue,
              nextText(view.next),
              statePill(view).label,
            ].join(", ")}
            trailing={<StatusPill pill={statePill(view)} />}
            plain
          />
        }
      >
        {openRow}
        <LastOutcomeRow
          last={view.last}
          detail={shown(remote)?.outcomes}
          unit={cycleUnit}
        />
      </PmNextDue>
      {skipTarget || editable || offer ? (
        <View style={[styles.actions, pad]}>
          {skipTarget ? (
            <SecondaryAction
              label={pmCopy.skip}
              onPress={() => onSkip(skipTarget)}
            />
          ) : null}
          {editable ? (
            <SecondaryAction label={pmCopy.editPm} onPress={onEdit} />
          ) : null}
          {offer ? (
            <SecondaryAction
              label={pmSwitchLabel(offer)}
              onPress={() => onSwitch(offer)}
            />
          ) : null}
        </View>
      ) : null}
      <ContentsSections data={data} view={remote} pm={pm} onPush={onPush} />
      <HistorySection
        history={entry.history}
        unit={cycleUnit}
        onOpenWorkOrder={onOpenWorkOrder}
      />
      <Section title={pmCopy.schedule}>
        {meterRows ? (
          <SettingRows rows={meterRows.top} />
        ) : (
          <>
            <InfoRow label={pmCopy.trigger} value={pmCopy.timeInterval} plain />
            <InfoRow label={pmCopy.interval} value={intervalText(pm)} plain />
          </>
        )}
        <InfoRow
          label={pmCopy.mode}
          value={pm.mode === "fixed" ? pmCopy.fixed : pmCopy.floating}
          detail={
            modeHelp(pmTriggerChoice(pm), pm.mode) ??
            (pm.mode === "fixed" ? pmCopy.fixedLine : pmCopy.floatingLine)
          }
          plain
        />
        {meterRows ? (
          <SettingRows rows={meterRows.rest} />
        ) : pmHasTime(pm) ? (
          <>
            <InfoRow
              label={pmCopy.startDate}
              value={dayWithYear(pm.start_on)}
              plain
            />
            <InfoRow
              label={pmCopy.leadDays}
              value={pmCopy.days(pm.lead_days)}
              plain
            />
          </>
        ) : null}
        <InfoRow
          label={pmCopy.tolerance}
          value={toleranceText(view.tolerance, pm.interval_days !== null)}
          detail={toleranceSource(view.tolerance)}
          plain
        />
      </Section>
      <Section foldable title={pmCopy.workDefaults}>
        <InfoRow
          label={pmCopy.workType}
          value={workTypeText(subType?.name ?? null)}
          plain
        />
        <InfoRow label={pmCopy.urgency} value={urgencyText(pm)} plain />
        <InfoRow
          label={pmCopy.estimatedHours}
          value={
            pm.estimated_hours === null
              ? pmCopy.none
              : pmCopy.hours(pm.estimated_hours)
          }
          plain
        />
        <InfoRow
          label={pmCopy.defaultCrew}
          value={crew?.name ?? pmCopy.none}
          plain
        />
      </Section>
    </>
  );
}

function ContentsSections({
  data,
  view,
  pm,
  onPush,
}: {
  data: PhonePms;
  view: RemoteView<PmDetail>;
  pm: PmEntry["node"]["pm"];
  onPush: (page: PmPagePush) => void;
}) {
  const detail = shown(view);
  const unread =
    view.kind === "needs_connection"
      ? pmCopy.noConnection
      : view.kind === "failed" || view.kind === "gone"
        ? pmCopy.loadFailedTitle
        : undefined;
  const version = detail?.version ?? null;
  return (
    <>
      <Section title={pmCopy.contents}>
        <InfoRow
          label={pmCopy.checklist}
          detail={pmChecklistLine(pm.checklist ?? [])}
          onPress={() => onPush({ kind: "checklist" })}
        />
        <InfoRow
          label={pmCopy.instructions}
          detail={detail ? pmInstructionsLine(detail.instructions) : unread}
          onPress={() => onPush({ kind: "instructions" })}
        />
        <InfoRow
          label={pmCopy.parts}
          detail={pmPartsLine(pm.parts ?? [])}
          onPress={() => onPush({ kind: "parts" })}
        />
      </Section>
      {detail ? (
        <SavedProvenance detail={detail} timeZone={data.timeZone} />
      ) : null}
      <Section
        title={pmCopy.currentVersion}
        foot={
          view.kind === "cached"
            ? cachedNote(view, "version", data.timeZone).body
            : pmCopy.versionNote
        }
      >
        <InfoRow
          label={
            version ? pmCopy.version(version.number) : pmCopy.versionHistory
          }
          detail={version ? versionByLine(version, data.timeZone) : unread}
          onPress={() => onPush({ kind: "history" })}
        />
      </Section>
    </>
  );
}

function HistorySection({
  history,
  unit,
  onOpenWorkOrder,
}: {
  history: readonly PmOutcome[];
  unit: string | null;
  onOpenWorkOrder: (id: string) => void;
}) {
  const { colors } = useShell();
  if (history.length === 0)
    return (
      <Section foldable title={pmCopy.history}>
        <View style={styles.pad}>
          <HumText type="body-large" color={colors.textPrimary}>
            {pmCopy.noHistoryTitle}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {pmCopy.noHistoryBody}
          </HumText>
        </View>
      </Section>
    );
  return (
    <Section foldable title={pmCopy.history} count={history.length}>
      {history.map((outcome) => {
        const orderId = outcome.work_order_id;
        const meterRow = cycleRowText(outcome, unit);
        const label =
          meterRow?.label ??
          (outcome.due_on
            ? pmCopy.cycleDue(outcome.cycle_index, dayLabel(outcome.due_on))
            : pmCopy.cycle(outcome.cycle_index));
        const detail = meterRow?.detail ?? happenedText(outcome);
        const pill = outcomePill(outcome.outcome);
        return (
          <InfoRow
            key={outcome.id}
            label={label}
            spoken={[label, pill.label, detail].join(", ")}
            trailing={<StatusPill pill={pill} />}
            detail={detail}
            onPress={orderId ? () => onOpenWorkOrder(orderId) : undefined}
            plain={!orderId}
          />
        );
      })}
    </Section>
  );
}

function LastOutcomeRow({
  last,
  detail,
  unit,
}: {
  last: PmOutcome | null;
  /** The PM detail's outcomes, once read: they carry the failed steps. */
  detail: readonly PmOutcome[] | undefined;
  unit: string | null;
}) {
  const failed = last && lastOutcomeFailed(last, detail, unit);
  if (failed)
    return (
      <InfoRow
        label={pmCopy.lastOutcome}
        value={failed.title}
        detail={failed.detail}
        spoken={[pmCopy.lastOutcome, failed.title, failed.detail].join(", ")}
        plain
      />
    );
  const happened = last
    ? (cycleRowText(last, unit)?.detail ?? happenedText(last))
    : "";
  return last ? (
    <InfoRow
      label={pmCopy.lastOutcome}
      detail={happened}
      spoken={[
        pmCopy.lastOutcome,
        outcomePill(last.outcome).label,
        happened,
      ].join(", ")}
      trailing={<StatusPill pill={outcomePill(last.outcome)} />}
      plain
    />
  ) : (
    <InfoRow label={pmCopy.lastOutcome} value={pmCopy.noCyclesYet} plain />
  );
}

function SettingRows({ rows }: { rows: readonly SettingRow[] }) {
  return (
    <>
      {rows.map((row) => (
        <InfoRow key={row.label} label={row.label} value={row.value} plain />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  barEnd: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.md },
  titleBlock: { gap: spacing.unit, paddingHorizontal: spacing.unit },
  margin: { marginHorizontal: spacing.lg },
  bleed: { marginHorizontal: -spacing.lg },
  pad: { padding: spacing.lg, gap: spacing.unit },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing["2xl"],
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: spacing.sm },
  clear: {
    width: 44,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  band: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  line: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  pill: { alignSelf: "flex-start", marginTop: spacing.unit },
  pills: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  fabSlot: { position: "absolute", right: spacing.lg },
});

function AssetGroup({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  const fade = useDisclosure(expanded);
  const { colors, platform } = useShell();
  return (
    <View>
      <Press
        label={[title, note].filter(Boolean).join(", ")}
        state={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        style={{
          paddingHorizontal: platform === "android" ? spacing.lg : 0,
          minHeight: 48,
          flexDirection: "row",
          gap: spacing.sm,
          alignItems: "center",
        }}
      >
        <Icon
          name={expanded ? "chevron-down" : "chevron-right"}
          size={16}
          color={colors.textSecondary}
        />
        <View style={{ flex: 1 }}>
          <HumText
            type="body"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={{ fontWeight: "600" }}
          >
            {title}
          </HumText>
          {note ? (
            <HumText type="meta" color={colors.textSecondary}>
              {note}
            </HumText>
          ) : null}
        </View>
      </Press>
      {expanded && (
        <Animated.View style={{ opacity: fade }}>
          <Section bare>{children}</Section>
        </Animated.View>
      )}
    </View>
  );
}
