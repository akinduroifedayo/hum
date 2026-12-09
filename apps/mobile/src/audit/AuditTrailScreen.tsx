import { t } from "@hum/i18n/mobile";
import { auditKindName, auditSourceName, spokenText } from "@hum/session";
import { nativeTextStyle, radius, spacing } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { timeZoneLabel } from "../auth/first-run.ts";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { barShowsTitle, largeTextScale } from "../shell/layout.ts";
import { EmptyState } from "../shell/parts";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner, BarButton, BarIcon, ScreenBar } from "../sites/ui";
import { type AwayExport, JOB_POLL_MS } from "./away.ts";
import {
  exporting,
  filters as filterCopy,
  noMatchSentence,
  trail as words,
} from "./copy.ts";
import {
  chipsActive,
  clockText,
  type DateRange,
  dateRanges,
  noFilters,
  type RecordPick,
  type TrailFilters,
  timeText,
  toAuditFilter,
  toggleSource,
  trailFooter,
  trailRows,
} from "./model.ts";
import { useAuditPages } from "./pages.ts";
import { shareAuditCsv } from "./share-csv.ts";
import {
  type AuditEntryView,
  type AuditExport,
  auditKinds,
  auditSources,
} from "./types.ts";
import {
  type AuditAccess,
  Chip,
  EntryRow,
  EntryScreen,
  EntrySkeleton,
  TrailFooter,
  useDelayed,
} from "./ui";

/** Over this, Hum prepares the file in the background (an engineering setting, never shown). */
export const BACKGROUND_EXPORT = 5_000;
const SEARCH_WAIT_MS = 250;

type Picking = "date" | "person" | "record" | "change" | "source" | null;

/**
 * Manage › Audit trail (#74, DESIGN.md #56): every change at the site, newest
 * first, 50 at a time, loading older pages by itself. Manager and Admin only;
 * the sheet doesn't offer it to anyone else.
 */
export function AuditTrailScreen({
  access,
  mayExport,
  maySeeEmails,
  record,
  onAway,
  onClose,
}: {
  access: AuditAccess;
  mayExport: boolean;
  maySeeEmails: boolean;
  /** Opened from a record's `Open in audit trail`: the Record filter is on. */
  record: RecordPick | null;
  /** Leaving while an export is preparing: SignedIn follows it from here. */
  onAway: (away: AwayExport) => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const zone = access.timeZone;
  const [picked, setPicked] = useState<TrailFilters>({
    ...noFilters,
    record,
  });
  const [typed, setTyped] = useState("");
  const [picking, setPicking] = useState<Picking>(null);
  const [open, setOpen] = useState<AuditEntryView | null>(null);
  const day = new Date().toDateString();

  useEffect(() => {
    const timer = setTimeout(
      () => setPicked((f) => (f.q === typed ? f : { ...f, q: typed })),
      SEARCH_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: day moves Today and Last 7 days at midnight
  const filter = useMemo(
    () => toAuditFilter(picked, new Date(), zone),
    [picked, zone, day],
  );
  const pages = useAuditPages(
    {
      api: access.api,
      scope: access.scope,
      online: access.online,
      onLost: access.onLost,
    },
    filter,
  );
  const { trail, load, older } = pages;
  const now = new Date();
  const rows = useMemo(
    () => (trail ? trailRows(trail.entries, new Date(), zone) : []),
    [trail, zone],
  );
  const searching = picked.q.trim().length >= 2;
  const narrowed = searching || chipsActive(picked) > 0;
  const offline = !access.online || load === "unreachable";
  const footer = trail ? trailFooter(trail, older, !offline) : null;
  const showSkeleton = useDelayed(trail === null && load === "asking");

  const exports = useExport(access, mayExport, filter, offline, onAway);

  useBack(onClose);

  const clearFilters = () => {
    setTyped("");
    setPicked(noFilters);
  };
  const personName =
    picked.actor === null
      ? null
      : (trail?.people.find((p) => p.id === picked.actor)?.name ?? null);
  const exportFilters = [
    searching ? `${words.search}: ${picked.q.trim()}` : null,
    picked.range === "any" ? null : filterCopy.ranges[picked.range],
    picked.actor === null ? null : (personName ?? filterCopy.person),
    picked.record?.label,
    picked.kind,
    ...picked.sources,
  ].filter((name): name is string => Boolean(name));

  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;

  let empty: React.ReactNode = null;
  if (trail === null) {
    if (load === "asking")
      empty = showSkeleton ? <EntrySkeleton rows={6} /> : null;
    else
      empty = (
        <Empty
          title={offline ? words.offlineLead : words.errorTitle}
          body={offline ? words.offlineNothing : words.errorBody}
          action={
            offline ? null : { label: words.tryAgain, onPress: pages.retry }
          }
        />
      );
  } else if (trail.entries.length === 0) {
    if (searching && chipsActive(picked) === 0)
      empty = (
        <Empty
          title={words.noHitsTitle(picked.q.trim())}
          body={words.noHitsBody}
          action={{ label: words.clearSearch, onPress: () => setTyped("") }}
        />
      );
    else if (narrowed)
      empty = (
        <Empty
          title={words.noMatchTitle}
          body={noMatchSentence({
            site: access.siteName,
            person: personName,
            record: picked.record?.label ?? null,
            kind: picked.kind,
            sources: picked.sources,
            range: picked.range,
          })}
          action={{ label: words.clearFilters, onPress: clearFilters }}
        />
      );
    else
      empty = (
        <View style={styles.plateEmpty}>
          <EmptyState
            art="plate"
            title={words.emptyTitle}
            body={words.emptyBody(access.siteName)}
            action={null}
          />
        </View>
      );
  }

  const count = trail
    ? narrowed
      ? words.matches(trail.total)
      : words.entries(trail.total)
    : null;
  const asOf =
    trail && offline ? words.asOf(clockText(trail.loadedAt, zone)) : null;
  const showExport =
    mayExport &&
    !offline &&
    trail !== null &&
    trail.total > 0 &&
    exports.job?.state !== "preparing";

  const chips = (
    <View style={[styles.chips, large ? styles.wrap : null]}>
      <Chip
        label={
          picked.range === "any"
            ? filterCopy.date
            : filterCopy.ranges[picked.range]
        }
        chosen={picked.range !== "any"}
        menu
        onClear={
          picked.range === "any"
            ? undefined
            : () => setPicked((f) => ({ ...f, range: "any" }))
        }
        onPress={() => setPicking("date")}
      />
      <Chip
        label={personName ?? filterCopy.person}
        chosen={picked.actor !== null}
        menu
        onClear={
          picked.actor === null
            ? undefined
            : () => setPicked((f) => ({ ...f, actor: null }))
        }
        onPress={() => setPicking("person")}
      />
      <Chip
        label={
          picked.record
            ? filterCopy.chip(filterCopy.record, picked.record.label)
            : filterCopy.record
        }
        chosen={picked.record !== null}
        menu
        onClear={
          picked.record
            ? () => setPicked((f) => ({ ...f, record: null }))
            : undefined
        }
        onPress={() => setPicking("record")}
      />
      <Chip
        label={picked.kind ? auditKindName(picked.kind) : filterCopy.change}
        chosen={picked.kind !== null}
        menu
        onClear={
          picked.kind === null
            ? undefined
            : () => setPicked((f) => ({ ...f, kind: null }))
        }
        onPress={() => setPicking("change")}
      />
      <Chip
        label={filterCopy.chip(
          filterCopy.source,
          filterCopy.sources(picked.sources),
        )}
        chosen={picked.sources.length > 0}
        menu
        onClear={
          picked.sources.length === 0
            ? undefined
            : () => setPicked((f) => ({ ...f, sources: [] }))
        }
        onPress={() => setPicking("source")}
      />
    </View>
  );

  const header = (
    <View style={styles.header}>
      {ios || !barShowsTitle(platform, fontScale) ? (
        <HumText
          type="large-title"
          color={colors.textPrimary}
          accessibilityRole="header"
          style={styles.margin}
        >
          {words.title}
        </HumText>
      ) : null}
      <HumText type="body" color={colors.textSecondary} style={styles.margin}>
        {words.subtitle(access.siteName)}
      </HumText>
      {count ? (
        <View
          accessible
          accessibilityLabel={spokenText(
            [count, asOf].filter(Boolean).join(" "),
          )}
          accessibilityLiveRegion="polite"
          style={[styles.margin, styles.countLine]}
        >
          <HumText
            type="body"
            mono
            color={colors.textPrimary}
            lines={{ normal: 1, large: "wrap" }}
            style={styles.strong}
          >
            {count}
          </HumText>
          {asOf ? (
            <HumText
              type="body"
              mono
              color={colors.textSecondary}
              lines={{ normal: 1, large: "wrap" }}
            >
              {asOf}
            </HumText>
          ) : null}
        </View>
      ) : null}
      {offline && trail ? (
        <Banner
          icon="no-connection"
          lead={words.offlineLead}
          body={words.offlineBody(clockText(trail.loadedAt, zone))}
          inset={ios}
        />
      ) : load === "failed" && trail ? (
        <Banner
          icon="alert"
          lead={words.refreshFailed}
          body={words.showingLoaded(clockText(trail.loadedAt, zone))}
          inset={ios}
          action={{ label: words.tryAgain, onPress: pages.retry }}
        />
      ) : null}
      {mayExport && exports.job ? (
        <ExportStrip
          job={exports.job}
          timeZone={zone}
          offline={offline}
          downloaded={exports.downloaded}
          onDownload={exports.download}
          onAgain={exports.again}
        />
      ) : null}
      <SearchField value={typed} onChange={setTyped} />
      {large ? (
        chips
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {chips}
        </ScrollView>
      )}
    </View>
  );

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={ios ? null : words.title}
        leading={
          ios ? (
            <BarButton
              label={words.back}
              icon="chevron-left"
              onPress={onClose}
            />
          ) : (
            <BarIcon label={words.back} icon="arrow-left" onPress={onClose} />
          )
        }
        action={
          showExport
            ? {
                label: exporting.action,
                strong: true,
                align: "end",
                onPress: () =>
                  trail &&
                  exports.start(trail.total, exportFilters, maySeeEmails),
              }
            : undefined
        }
      />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        keyboardShouldPersistTaps="handled"
        onScroll={pages.onScroll}
        scrollEventThrottle={100}
        initialNumToRender={14}
        windowSize={9}
        ListHeaderComponent={header}
        ListEmptyComponent={empty ? <View>{empty}</View> : undefined}
        ListFooterComponent={
          footer && rows.length > 0 ? (
            <TrailFooter
              footer={footer}
              total={trail?.total ?? 0}
              onRetry={pages.retry}
              onLookFurther={
                picked.range === "any"
                  ? undefined
                  : () => setPicked((f) => ({ ...f, range: "any" }))
              }
            />
          ) : undefined
        }
        contentContainerStyle={{
          paddingBottom: bottomInset + spacing["3xl"],
        }}
        renderItem={({ item }) =>
          item.kind === "day" ? (
            <HumText
              type="meta"
              color={colors.textSecondary}
              accessibilityRole="header"
              style={[styles.day, styles.strong]}
            >
              {item.title}
            </HumText>
          ) : (
            <EntryRow
              entry={item.entry}
              timeZone={zone}
              now={now}
              showRecord
              query={picked.q}
              onPress={() => setOpen(item.entry)}
            />
          )
        }
      />
      {picking === "date" ? (
        <OptionSheet
          title={filterCopy.date}
          options={dateRanges.map((r) => ({
            id: r,
            label: filterCopy.ranges[r],
          }))}
          selected={picked.range}
          onPick={(id) => {
            setPicking(null);
            setPicked((f) => ({ ...f, range: id as DateRange }));
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
      {picking === "person" ? (
        <OptionSheet
          title={filterCopy.person}
          options={[
            { id: "", label: filterCopy.anyone },
            ...(trail?.people ?? []).map((p) => ({ id: p.id, label: p.name })),
          ]}
          selected={picked.actor ?? ""}
          onPick={(id) => {
            setPicking(null);
            setPicked((f) => ({ ...f, actor: id === "" ? null : id }));
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
      {picking === "record" ? (
        <OptionSheet
          title={filterCopy.record}
          options={[
            { id: "", label: filterCopy.allRecords },
            ...new Map(
              (trail?.entries ?? []).map((entry) => [
                entry.recordId,
                {
                  id: entry.recordId,
                  label: [entry.code, entry.name].filter(Boolean).join(" "),
                },
              ]),
            ).values(),
          ]}
          selected={picked.record?.id ?? ""}
          onPick={(id) => {
            const entry = trail?.entries.find((item) => item.recordId === id);
            setPicked((f) => ({
              ...f,
              record: entry
                ? {
                    id,
                    label: [entry.code, entry.name].filter(Boolean).join(" "),
                  }
                : null,
            }));
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
      {picking === "change" ? (
        <OptionSheet
          title={filterCopy.change}
          options={[
            { id: "", label: filterCopy.allChanges },
            ...auditKinds.map((k) => ({
              id: k,
              label: auditKindName(k),
              detail: countText(trail?.activityCounts[k]),
            })),
          ]}
          selected={picked.kind ?? ""}
          onPick={(id) => {
            setPicking(null);
            setPicked((f) => ({
              ...f,
              kind: auditKinds.find((k) => k === id) ?? null,
            }));
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
      {picking === "source" ? (
        <OptionSheet
          title={filterCopy.source}
          options={[
            {
              id: "",
              label: filterCopy.allSources,
              leading: (
                <Check
                  on={picked.sources.length === 0}
                  label={t(
                    "mobile.audit.AuditTrailScreen.AuditTrailScreen.options.leading.label",
                  )}
                />
              ),
            },
            ...auditSources.map((s) => ({
              id: s,
              label: auditSourceName(s),
              detail: countText(trail?.activityCounts[s]),
              leading: (
                <Check
                  on={picked.sources.includes(s)}
                  label={auditSourceName(s)}
                />
              ),
            })),
          ]}
          onPick={(id) =>
            setPicked((f) => ({
              ...f,
              sources:
                id === ""
                  ? []
                  : toggleSource(
                      f.sources,
                      auditSources.find((s) => s === id) ?? // i18n-ignore: an audit source code
                        "Person",
                      auditSources,
                    ),
            }))
          }
          onClose={() => setPicking(null)}
        />
      ) : null}
      {open ? (
        <EntryScreen
          entry={open}
          siteName={access.siteName}
          timeZone={zone}
          onOpen={access.openRecord?.(open)}
          onBack={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}

/** The server's count for a menu row, which respects the other filters. */
function countText(n: number | undefined): string | undefined {
  return n === undefined ? undefined : n.toLocaleString("en-US");
}

/** The multi-pick box beside each Source row. */
function Check({ on, label }: { on: boolean; label: string }) {
  const { colors } = useShell();
  return (
    <View
      accessibilityLabel={spokenText(label)}
      accessibilityState={{ checked: on }}
      style={[
        styles.check,
        {
          borderColor: on ? colors.textPrimary : colors.hairlineStrong,
          backgroundColor: on ? colors.textPrimary : "transparent",
        },
      ]}
    >
      {on ? <Icon name="check" size={14} color={colors.surface} /> : null}
    </View>
  );
}

function SearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View
      style={[
        styles.search,
        ios ? styles.iosSearch : styles.androidSearch,
        {
          backgroundColor: ios
            ? scheme === "dark"
              ? colors.surfaceElevated
              : colors.hairline
            : colors.surface,
          borderColor: ios ? "transparent" : colors.hairlineStrong,
        },
      ]}
    >
      <Icon name="search" size={18} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={words.search}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={spokenText(words.search)}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={[
          styles.fill,
          nativeTextStyle(platform, "body-large"),
          { color: colors.textPrimary },
        ]}
      />
      {value ? (
        <Press
          label={words.clearSearch}
          onPress={() => onChange("")}
          hitSlop={spacing.sm}
        >
          <Icon name="close" size={18} color={colors.textSecondary} />
        </Press>
      ) : null}
    </View>
  );
}

function Empty({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action: { label: string; onPress: () => void } | null;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.empty}>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
        style={[styles.centre, styles.strong]}
      >
        {title}
      </HumText>
      <HumText type="body" color={colors.textSecondary} style={styles.centre}>
        {body}
      </HumText>
      {action ? (
        <Press
          label={action.label}
          onPress={action.onPress}
          style={[styles.secondary, { borderColor: colors.hairlineStrong }]}
        >
          <HumText type="body" color={colors.textPrimary} style={styles.strong}>
            {action.label}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

/**
 * Export CSV for the current filters (site trail only, Manager and Admin).
 * Up to the threshold the file comes at once; over it, Hum prepares it and
 * this screen follows the job. Every call carries the session token in its
 * header; no file address with a token in it is ever made or shared.
 */
function useExport(
  access: AuditAccess,
  mayExport: boolean,
  filter: ReturnType<typeof toAuditFilter>,
  offline: boolean,
  onAway: (away: AwayExport) => void,
) {
  const [job, setJob] = useState<AuditExport | null>(null);
  const leaving = useRef({ job, siteId: access.scope.siteId, onAway });
  leaving.current = { job, siteId: access.scope.siteId, onAway };
  // The polling below stops with this screen; a preparing job is handed on.
  useEffect(
    () => () => {
      const { job: left, siteId, onAway: hand } = leaving.current;
      if (left?.state === "preparing") hand({ job: left, siteId });
    },
    [],
  );
  const [downloaded, setDownloaded] = useState(false);
  const last = useRef(filter);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const { api } = access;
  const lost = useRef(access.onLost);
  lost.current = access.onLost;
  const refused = (error: string) => {
    if (error === "signed_out" || error === "session_ended")
      lost.current(error);
  };

  // The person's latest job, so a ready file waits for their next visit.
  useEffect(() => {
    if (!mayExport || offline) return;
    void api.latestExport().then((answer) => {
      if (!live.current) return;
      if (answer.kind === "ok") setJob(answer.value);
      else if (
        answer.kind === "refused" &&
        (answer.error.error === "signed_out" ||
          answer.error.error === "session_ended")
      )
        lost.current(answer.error.error);
    });
  }, [api, mayExport, offline]);

  const preparing = job?.state === "preparing";
  useEffect(() => {
    if (!preparing || offline) return;
    const timer = setInterval(() => {
      void api.latestExport().then((answer) => {
        if (live.current && answer.kind === "ok") setJob(answer.value);
      });
    }, JOB_POLL_MS);
    return () => clearInterval(timer);
  }, [api, preparing, offline]);

  const shareCsv = async (csv: string) => {
    try {
      await shareAuditCsv(csv);
      return true;
    } catch {
      if (live.current)
        Alert.alert(exporting.title, exporting.couldNotStart, [
          { text: exporting.ok },
        ]);
      return false;
    }
  };

  const send = (from: ReturnType<typeof toAuditFilter>) => {
    last.current = from;
    void api.startExport(from).then((answer) => {
      if (!live.current) {
        if (answer.kind === "ok" && answer.value.kind === "job") {
          onAway({ job: answer.value.job, siteId: access.scope.siteId });
        }
        return;
      }
      if (answer.kind === "ok") {
        if (answer.value.kind === "file") void shareCsv(answer.value.csv);
        else {
          setDownloaded(false);
          setJob(answer.value.job);
        }
      } else if (answer.kind === "refused" && answer.error.export) {
        // One export per person: the one already running shows instead.
        setJob(answer.error.export);
      } else if (answer.kind === "refused") {
        refused(answer.error.error);
        if (answer.error.error !== "signed_out")
          Alert.alert(exporting.title, exporting.couldNotStart, [
            { text: exporting.ok },
          ]);
      } else
        Alert.alert(exporting.title, exporting.couldNotStart, [
          { text: exporting.ok },
        ]);
    });
  };

  return {
    job,
    downloaded,
    /** The platform dialog with the count on its button. */
    start: (count: number, filters: readonly string[], admin: boolean) => {
      const big = count > BACKGROUND_EXPORT;
      Alert.alert(
        exporting.title,
        [
          big ? exporting.largeBody : exporting.body,
          exporting.summary(access.siteName, filters, count),
          exporting.rowFields(admin),
          exporting.timeZone(timeZoneLabel(access.timeZone)),
        ].join("\n\n"),
        [
          { text: exporting.cancel, style: "cancel" },
          {
            text: big ? exporting.prepare(count) : exporting.now(count),
            onPress: () => send(filter),
          },
        ],
      );
    },
    download: () => {
      if (!job) return;
      void api.download(job.id).then((answer) => {
        if (!live.current) return;
        if (answer.kind === "ok") {
          void shareCsv(answer.value).then((shared) => {
            if (shared && live.current) setDownloaded(true);
          });
        } else if (answer.kind === "refused") {
          refused(answer.error.error);
          // A file past its 7 days, or no longer theirs: ask Hum where it stands.
          void api.latestExport().then((latest) => {
            if (live.current && latest.kind === "ok") setJob(latest.value);
          });
        } else
          Alert.alert(exporting.title, exporting.couldNotStart, [
            { text: exporting.ok },
          ]);
      });
    },
    /** Try again or Prepare again, with the filters it was started with. */
    again: () => send(job?.filter ?? last.current),
  };
}

function ExportStrip({
  job,
  timeZone,
  offline,
  downloaded,
  onDownload,
  onAgain,
}: {
  job: AuditExport;
  timeZone: string;
  offline: boolean;
  downloaded: boolean;
  onDownload: () => void;
  onAgain: () => void;
}) {
  const { colors, scheme, fontScale } = useShell();
  const at = (iso: string) => timeText(iso, new Date(), timeZone);
  const view =
    job.state === "preparing"
      ? {
          icon: "clock" as const,
          title: exporting.preparingTitle(job.count),
          body: exporting.preparingBody(at(job.startedAt)),
          action: null,
        }
      : job.state === "ready"
        ? {
            icon: "check" as const,
            title: exporting.readyTitle,
            body: exporting.readyBody(
              job.count,
              at(job.finishedAt ?? job.startedAt),
            ),
            action: offline
              ? null
              : {
                  label: downloaded
                    ? exporting.downloadAgain
                    : exporting.download,
                  onPress: onDownload,
                },
          }
        : job.state === "failed"
          ? {
              icon: "alert" as const,
              title: exporting.failedTitle,
              body: exporting.failedBody,
              action: offline
                ? null
                : { label: words.tryAgain, onPress: onAgain },
            }
          : {
              icon: "history" as const,
              title: exporting.expiredTitle,
              body: exporting.expiredBody,
              action: offline
                ? null
                : { label: exporting.prepareAgain, onPress: onAgain },
            };
  const stack = fontScale >= largeTextScale;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.strip,
        stack ? null : styles.stripRow,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
          borderColor: colors.hairline,
        },
      ]}
    >
      <View style={[styles.stripText, stack ? null : styles.fill]}>
        <Icon
          name={view.icon}
          size={16}
          color={job.state === "failed" ? colors.redline : colors.textSecondary}
        />
        <View style={styles.fill}>
          <HumText type="body" color={colors.textPrimary} style={styles.strong}>
            {view.title}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {offline && job.state === "ready"
              ? exporting.downloadOffline
              : view.body}
          </HumText>
        </View>
      </View>
      {view.action ? (
        <Press
          label={view.action.label}
          onPress={view.action.onPress}
          style={[
            styles.stripButton,
            stack ? styles.full : null,
            {
              backgroundColor:
                job.state === "ready" ? colors.ctaPrimaryBg : colors.surface,
              borderColor:
                job.state === "ready"
                  ? colors.ctaPrimaryBg
                  : colors.hairlineStrong,
            },
          ]}
        >
          <HumText
            type="body"
            color={
              job.state === "ready" ? colors.ctaPrimaryFg : colors.textPrimary
            }
            style={styles.strong}
          >
            {view.action.label}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  margin: { marginHorizontal: spacing.lg },
  header: { gap: spacing.sm, paddingBottom: spacing.sm },
  countLine: { flexDirection: "row", flexWrap: "wrap", columnGap: 6 },
  chips: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  wrap: { flexWrap: "wrap" },
  day: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    paddingHorizontal: spacing.md,
  },
  iosSearch: { minHeight: 36, borderRadius: radius.lg },
  androidSearch: { minHeight: 48, borderRadius: 24, borderWidth: 1 },
  check: {
    width: 20,
    height: 20,
    borderRadius: radius.xs,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  plateEmpty: { padding: spacing.lg },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing["2xl"],
    paddingVertical: spacing["3xl"],
  },
  secondary: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  strip: {
    marginHorizontal: spacing.lg,
    gap: spacing.md,
    paddingHorizontal: 14,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stripRow: { flexDirection: "row", alignItems: "center" },
  stripText: { flexDirection: "row", gap: spacing.sm },
  stripButton: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  full: { alignSelf: "stretch" },
});
