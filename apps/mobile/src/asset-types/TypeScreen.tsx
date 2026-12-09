import {
  type AssetType,
  type AssetTypeCommand,
  type AssetTypeDetail,
  type AssetTypeErrorCode,
  type AssetTypeField,
  drawingName as drawingLabel,
  type SessionView,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { Note } from "../auth/ui";
import { DocumentsEntry } from "../documents/DocumentsEntry";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner, BarButton, BarIcon, ScreenBar } from "../sites/ui";
import type { TypesSite } from "./AssetTypesScreen";
import type { AssetTypesApi } from "./api.ts";
import { CriticalitySheet } from "./CriticalitySheet";
import type { Saved, TypesCache } from "./cache.ts";
import {
  activity as activityCopy,
  archiveType,
  criticality,
  loadError,
  noConnection,
  saveError,
  typePage,
  typesScreen,
} from "./copy.ts";
import { FieldSheet } from "./FieldSheet";
import { type Refusal, refusal } from "./form.ts";
import { showMenu } from "./menu";
import { NewTypeSheet } from "./NewTypeSheet";
import {
  activityChanges,
  activityTitle,
  archiveAction,
  critSummary,
  dayLabel,
  fieldLine,
  moves,
  timeLabel,
} from "./page.ts";
import { RemoveFieldSheet } from "./RemoveFieldSheet";
import {
  CritChip,
  Fab,
  InfoRow,
  OptionSheet,
  Section,
  SkeletonRows,
  Tabs,
  Tag,
  TextAction,
  TypeTile,
  WideButton,
} from "./ui";

/** What a write came back with, for the sheet that sent it. */
export type Outcome =
  | { kind: "ok" }
  | { kind: "refused"; refusal: Refusal; code: AssetTypeErrorCode }
  | { kind: "unreachable" };

type Overlay =
  | { kind: "add-field" }
  | { kind: "edit-field"; fieldId: string }
  | { kind: "remove-field"; fieldId: string }
  | { kind: "field-menu"; fieldId: string }
  | { kind: "more" }
  | { kind: "criticality" }
  | { kind: "edit-type" };

type Load = "asking" | "answered" | "unreachable" | "failed";

export function TypeScreen({
  id,
  from,
  all,
  api,
  cache,
  view,
  site,
  mayEdit: listMayEdit,
  connected,
  onChanged,
  onGone,
  onUnreachable,
  onLost,
  onBack,
  audit = null,
}: {
  id: string;
  /** The type as the list has it, shown until the page answers. */
  from: AssetType | null;
  all: readonly AssetType[];
  api: AssetTypesApi;
  cache: TypesCache;
  view: SessionView;
  site: TypesSite;
  mayEdit: boolean;
  connected: boolean;
  onChanged: (detail: AssetTypeDetail) => void;
  /** The type is no longer one this person can see. */
  onGone: () => void;
  onUnreachable: () => void;
  onLost: (error: "signed_out" | "session_ended") => void;
  onBack: () => void;
  /** Hum's audit trail at this site: Activity uses its one entry layout. */
  audit?: AuditAccess | null;
}) {
  const { colors, platform, fontScale } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const [saved, setSaved] = useState<Saved<AssetTypeDetail> | null>(() =>
    cache.detail(id),
  );
  const [load, setLoad] = useState<Load>("asking");
  const [tab, setTab] = useState<"details" | "activity">("details");
  const activity = useRecordActivity(audit, "asset_type", id);
  const trailActivity = audit?.maySee === true;
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [problem, setProblem] = useState<{
    text: string;
    retry?: () => void;
  } | null>(null);

  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const callbacks = useRef({ onChanged, onGone, onLost, onUnreachable });
  callbacks.current = { onChanged, onGone, onLost, onUnreachable };

  const apply = useCallback(
    (detail: AssetTypeDetail) => {
      const at = Date.now();
      cache.saveDetail(detail, at);
      setSaved({ value: detail, savedAt: at });
      callbacks.current.onChanged(detail);
    },
    [cache],
  );

  const latestFetch = useRef(0);
  const fetchPage = useCallback(() => {
    const request = ++latestFetch.current;
    api.detail(id).then((answer) => {
      if (!live.current || request !== latestFetch.current) return;
      if (answer.kind === "ok") {
        apply(answer.value);
        setLoad("answered");
      } else if (answer.kind === "unreachable") {
        setLoad("unreachable");
        callbacks.current.onUnreachable();
      } else if (
        answer.error.error === "signed_out" ||
        answer.error.error === "session_ended"
      )
        callbacks.current.onLost(answer.error.error);
      else if (answer.error.error === "not_found") callbacks.current.onGone();
      else setLoad("failed");
    });
  }, [api, id, apply]);
  useEffect(fetchPage, [fetchPage]);

  const wasConnected = useRef(connected);
  useEffect(() => {
    if (connected && !wasConnected.current) fetchPage();
    wasConnected.current = connected;
  }, [connected, fetchPage]);

  const detail = saved?.value ?? null;
  const type = detail?.type ?? from;
  const mayEdit = load === "answered" && detail ? detail.mayEdit : listMayEdit;
  const archived = type?.archivedAt != null;
  const online = connected && load !== "unreachable";
  const onlineNow = useRef(online);
  onlineNow.current = online;
  const [busy, setBusy] = useState(false);
  /** Changes are offered only with a connection, one at a time. */
  const editable = mayEdit && online && !archived && !busy;

  const close = useCallback(() => {
    if (overlay) setOverlay(null);
    else onBack();
  }, [overlay, onBack]);
  useBack(close);

  /** Sends one change on the version shown. Edits never wait offline. */
  const run = useCallback(
    async (command: AssetTypeCommand): Promise<Outcome> => {
      if (!type || !onlineNow.current) return { kind: "unreachable" };
      const answer = await api.change(type.id, type.version, command);
      if (!live.current) return { kind: "unreachable" };
      if (answer.kind === "ok") {
        apply(answer.value);
        setProblem(null);
        return { kind: "ok" };
      }
      if (answer.kind === "unreachable") {
        setLoad("unreachable");
        callbacks.current.onUnreachable();
        return answer;
      }
      const error = answer.error;
      const why = refusal(error);
      if (error.error === "version_conflict") apply(error.current);
      if (why.kind === "lost") callbacks.current.onLost(why.error);
      if (error.error === "not_found") callbacks.current.onGone();
      if (error.error === "role_refused" || error.error === "type_in_use")
        fetchPage();
      if (error.error === "type_in_use")
        Alert.alert(
          archiveType.blockedTitle(type.name),
          archiveType.blockedBody(
            error.assets,
            view.organisation.name,
            type.name,
          ),
          [{ text: archiveType.close }],
        );
      return { kind: "refused", refusal: why, code: error.error };
    },
    [api, type, apply, fetchPage, view.organisation.name],
  );

  /** A change sent from the page itself (move, archive, bring back). */
  const runHere = (command: AssetTypeCommand) => {
    setBusy(true);
    setProblem(null);
    run(command).then((outcome) => {
      if (!live.current) return;
      setBusy(false);
      if (outcome.kind === "unreachable")
        setProblem({ text: saveError.noConnection });
      else if (outcome.kind === "refused") {
        const r = outcome.refusal;
        // Lost sessions leave the screen; a type in use was shown as blocked.
        if (r.kind === "lost" || outcome.code === "type_in_use") return;
        setProblem({
          text: r.text,
          retry:
            r.kind === "conflict" || r.kind === "field"
              ? undefined
              : () => runHere(command),
        });
      }
    });
  };

  if (!type)
    return (
      <Frame title={typePage.back} onBack={onBack} menu={null}>
        <View style={styles.pad}>
          {load === "asking" ? (
            <SkeletonRows rows={5} />
          ) : (
            <Note
              tone="neutral"
              icon="no-connection"
              title={noConnection.title}
              body={typePage.pageOffline}
            />
          )}
        </View>
      </Frame>
    );

  const fieldById = (fid: string) => type.fields.find((f) => f.id === fid);
  const archive = archiveAction(type, mayEdit && online);
  const moreActions = editable
    ? [
        { id: "edit-type", label: typePage.editType },
        ...(archive === "hidden"
          ? []
          : [{ id: "archive", label: typePage.archive }]),
      ]
    : [];

  const askArchive = () => {
    if (archive === "blocked")
      Alert.alert(
        archiveType.blockedTitle(type.name),
        archiveType.blockedBody(
          type.totalCount,
          view.organisation.name,
          type.name,
        ),
        [{ text: archiveType.close }],
      );
    else if (archive === "confirm")
      Alert.alert(
        archiveType.title(type.name),
        archiveType.body(type.name, view.organisation.name),
        [
          { text: archiveType.keep, style: "cancel" },
          {
            text: archiveType.confirm,
            onPress: () => runHere({ kind: "archive" }),
          },
        ],
      );
  };

  const pickMore = (choice: string) => {
    setOverlay(null);
    if (choice === "edit-type") setOverlay({ kind: "edit-type" });
    else if (choice === "archive") askArchive();
  };
  const openMore = () => {
    if (!showMenu(type.name, moreActions, typePage.cancel, pickMore))
      setOverlay({ kind: "more" });
  };

  const fieldActions = (field: AssetTypeField) => {
    const index = type.fields.indexOf(field);
    const canMove = moves(type.fields, index);
    return [
      { id: "edit", label: typePage.renameOrEdit },
      ...(canMove.includes("up") ? [{ id: "up", label: typePage.moveUp }] : []),
      ...(canMove.includes("down")
        ? [{ id: "down", label: typePage.moveDown }]
        : []),
      { id: "remove", label: typePage.removeField },
    ];
  };
  const pickField = (field: AssetTypeField, choice: string) => {
    setOverlay(null);
    if (choice === "edit")
      setOverlay({ kind: "edit-field", fieldId: field.id });
    else if (choice === "remove")
      setOverlay({ kind: "remove-field", fieldId: field.id });
    else if (choice === "up" || choice === "down")
      runHere({ kind: "move-field", fieldId: field.id, direction: choice });
  };
  const openFieldMenu = (field: AssetTypeField) => {
    const actions = fieldActions(field);
    if (
      !showMenu(field.name, actions, typePage.cancel, (id) =>
        pickField(field, id),
      )
    )
      setOverlay({ kind: "field-menu", fieldId: field.id });
  };

  const crit = critSummary(type.defaults);
  const drawingName =
    type.drawing === null ? null : (drawingLabel(type.drawing) ?? null);
  const archivedEntry = detail?.activity.find((a) => a.action === "archive");
  const total = type.totalCount;
  const activityCount = detail?.activity.length;

  const nameplate = (
    <View style={[styles.nameplate, ios ? null : styles.androidInset]}>
      {!ios ? (
        <HumText type="body" color={colors.textSecondary}>
          {typePage.back}
        </HumText>
      ) : null}
      {large ? (
        <>
          <View style={styles.inline}>
            <TypeTile drawing={type.drawing} size={48} muted={archived} />
            <Tag
              label={type.starter ? typePage.starterType : typePage.customType}
            />
            {archived ? <Tag label={typePage.archivedTag} /> : null}
          </View>
          <HumText
            type="large-title"
            color={archived ? colors.textSecondary : colors.textPrimary}
            accessibilityRole="header"
          >
            {type.name}
          </HumText>
          <HumText type="body-large" color={colors.textSecondary}>
            {archived
              ? typePage.archivedSubline(total)
              : typePage
                  .subline(type.starter, type.siteCount, site.name)
                  .split(" · ")
                  .slice(1)
                  .join(" · ")}
          </HumText>
        </>
      ) : (
        <View style={styles.inline}>
          <TypeTile drawing={type.drawing} size={48} muted={archived} />
          <View style={styles.fill}>
            <View style={styles.nameLine}>
              <HumText
                type={ios ? "large-title" : "title-page"}
                color={archived ? colors.textSecondary : colors.textPrimary}
                accessibilityRole="header"
                style={[styles.shrink, ios ? null : styles.bold]}
              >
                {type.name}
              </HumText>
              {archived ? <Tag label={typePage.archivedTag} /> : null}
            </View>
            <HumText type="body" color={colors.textSecondary}>
              {archived
                ? typePage.archivedSubline(total)
                : typePage.subline(type.starter, type.siteCount, site.name)}
            </HumText>
          </View>
        </View>
      )}
    </View>
  );

  const fieldsSection = (
    <Section
      title={
        ios
          ? archived
            ? typePage.extraFieldsShort
            : typePage.extraFields(type.name)
          : typePage.extraFieldsShort
      }
      count={type.fields.length}
      action={
        !ios && editable
          ? {
              label: `+ ${typePage.addField}`,
              onPress: () => setOverlay({ kind: "add-field" }),
            }
          : undefined
      }
      foot={
        ios
          ? archived
            ? typePage.archivedFoot(type.name)
            : editable
              ? typePage.fieldsFootEdit
              : typePage.fieldsFoot
          : typePage.fieldsFoot
      }
    >
      {type.fields.map((field) => {
        const usage = typePage.usage(field.usedOn, total);
        return (
          <InfoRow
            key={field.id}
            label={field.name}
            detail={
              ios || archived
                ? fieldLine(field)
                : `${fieldLine(field)} · ${usage}`
            }
            value={ios && !archived ? usage : undefined}
            spoken={`${field.name}, ${fieldLine(field)}, ${typePage.usageSpoken(field.usedOn, total)}`}
            onPress={ios && editable ? () => openFieldMenu(field) : undefined}
            menu={
              !ios && editable
                ? {
                    label: `${field.name}, ${typePage.more}`,
                    onPress: () => openFieldMenu(field),
                  }
                : undefined
            }
          />
        );
      })}
      {type.fields.length === 0 ? <InfoRow label={typePage.noFields} /> : null}
      {ios && editable ? (
        <Press
          label={typePage.addField}
          onPress={() => setOverlay({ kind: "add-field" })}
          style={styles.addRow}
        >
          <Icon
            name="plus"
            size={20}
            strokeWidth={2}
            color={colors.textPrimary}
          />
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.bold}
          >
            {typePage.addField}
          </HumText>
        </Press>
      ) : null}
    </Section>
  );

  const removedSection =
    type.removedFields.length > 0 ? (
      <Section
        title={typePage.removedGroup}
        count={type.removedFields.length}
        foot={typePage.removedFoot(type.name)}
      >
        {type.removedFields.map((field) => (
          <InfoRow
            key={field.id}
            label={field.name}
            detail={`${typePage.removedLine(
              fieldLine(field),
              dayLabel(field.removedAt, site.time_zone),
              field.removedBy,
            )} · ${typePage.removedKept(field.usedOn)}`}
          />
        ))}
      </Section>
    ) : null;

  const critSection = archived ? null : ios ? (
    <Section
      title={typePage.criticalityGroup}
      foot={crit ? typePage.criticalityFoot(type.name) : undefined}
    >
      {crit ? (
        <InfoRow
          label={typePage.criticalityRow}
          value={large ? undefined : crit.setter}
          detail={large ? crit.setter : undefined}
          trailing={<CritChip level={crit.level} />}
          onPress={
            editable ? () => setOverlay({ kind: "criticality" }) : undefined
          }
        />
      ) : (
        <View style={styles.notePad}>
          <Note
            tone="amber"
            icon="alert"
            title={typePage.notScoredTitle}
            body={typePage.notScoredBody(type.name)}
          />
          {editable ? (
            <TextAction
              label={typePage.setDefaults}
              onPress={() => setOverlay({ kind: "criticality" })}
            />
          ) : null}
        </View>
      )}
    </Section>
  ) : (
    <Section
      title={typePage.criticalityGroup}
      bare={type.drawing !== null || type.starter}
      action={
        editable
          ? {
              label: typePage.editDefaults,
              onPress: () => setOverlay({ kind: "criticality" }),
            }
          : undefined
      }
    >
      <View style={styles.notePad}>
        {crit ? (
          <LevelBanner level={crit.level} body={crit.body} />
        ) : (
          <Note
            tone="amber"
            icon="alert"
            title={typePage.notScoredTitle}
            body={typePage.notScoredBody(type.name)}
          />
        )}
      </View>
    </Section>
  );

  const drawingRow = (
    <InfoRow
      label={typePage.drawingGroup}
      detail={drawingName ?? typePage.noDrawing}
      trailing={
        editable ? (
          <TextAction
            label={
              type.drawing ? typePage.changeDrawing : typePage.chooseDrawing
            }
            onPress={() => setOverlay({ kind: "edit-type" })}
          />
        ) : undefined
      }
    />
  );

  const aboutSection = (
    <Section title={typePage.about}>
      {type.starter ? drawingRow : null}
      <InfoRow
        label={typePage.source}
        detail={type.starter ? typePage.starterSource : typePage.customType}
      />
      <InfoRow
        label={typePage.scope}
        detail={`${typePage.scopeValue(view.organisation.name)} · ${typePage.scopeEdit}`}
      />
      <InfoRow
        label={typePage.assetsUsing}
        detail={typePage.assetsUsingValue(type.siteCount, site.name, total)}
      />
      <InfoRow
        label={typePage.lastUpdated}
        detail={dayLabel(type.updatedAt, site.time_zone)}
      />
    </Section>
  );

  const laterSection = archived ? null : ios ? (
    <Section title={typePage.laterGroup}>
      <InfoRow label={typePage.defaultPms} value={typePage.nothingYet} />
      <InfoRow label={typePage.spareParts} value={typePage.nothingYet} />
    </Section>
  ) : (
    <Section>
      <HumText
        type="meta"
        color={colors.textSecondary}
        style={styles.laterNote}
      >
        {typePage.laterNote}
      </HumText>
    </Section>
  );

  const details = (
    <>
      {!type.starter && !archived ? (
        ios ? (
          <Section title={typePage.drawingGroup}>{drawingRow}</Section>
        ) : (
          <Section bare>{drawingRow}</Section>
        )
      ) : null}
      {ios ? (
        <>
          {fieldsSection}
          {removedSection}
          {critSection}
        </>
      ) : (
        <>
          {critSection}
          {fieldsSection}
          {removedSection}
        </>
      )}
      {aboutSection}
      {archived ? null : (
        <Section bare>
          <DocumentsEntry owner={{ kind: "asset_type", id, name: type.name }} />
        </Section>
      )}
      {laterSection}
    </>
  );

  const activityList =
    trailActivity && audit ? (
      <View style={ios ? styles.bleed : null}>
        <ActivityPanel
          activity={activity}
          access={audit}
          name={from?.name ?? detail?.type.name ?? ""}
        />
      </View>
    ) : !detail ? (
      <View style={styles.pad}>
        {load === "asking" ? (
          <SkeletonRows rows={4} />
        ) : (
          <HumText type="body" color={colors.textSecondary}>
            {typePage.activityOffline}
          </HumText>
        )}
      </View>
    ) : detail.activity.length === 0 ? (
      <HumText type="body" color={colors.textSecondary} style={styles.pad}>
        {typePage.noActivity}
      </HumText>
    ) : (
      <Section bare>
        {detail.activity.map((entry) => {
          const changes = activityChanges(entry);
          const meta = activityCopy.meta(
            timeLabel(entry.at, site.time_zone),
            entry.actor,
          );
          return (
            <View
              key={entry.id}
              accessible
              accessibilityLabel={spokenText(
                [activityTitle(entry), meta, ...changes].join(", "),
              )}
              style={styles.entry}
            >
              <HumText type="body-large" color={colors.textPrimary}>
                {activityTitle(entry)}
              </HumText>
              <HumText type="body" color={colors.textSecondary}>
                {meta}
              </HumText>
              {changes.map((line) => (
                <HumText key={line} type="body" color={colors.textSecondary}>
                  {line}
                </HumText>
              ))}
            </View>
          );
        })}
      </Section>
    );

  const banners = (
    <>
      {archived ? (
        <View style={ios ? null : styles.notePad}>
          <Note
            tone="neutral"
            icon="archive"
            title={typePage.archivedTitle(
              dayLabel(type.archivedAt ?? type.updatedAt, site.time_zone),
              archivedEntry?.actor ?? null,
            )}
            body={typePage.archivedBody}
          />
        </View>
      ) : null}
      {mayEdit && !online ? (
        <Banner
          icon="no-connection"
          lead={noConnection.title}
          body={noConnection.body}
          inset={ios}
        />
      ) : null}
      {!mayEdit ? (
        <View style={[styles.readOnly, ios ? null : styles.margin]}>
          <Icon name="lock" size={16} color={colors.textMuted} />
          <HumText type="body" color={colors.textSecondary} style={styles.fill}>
            {typesScreen.readOnly}
          </HumText>
        </View>
      ) : null}
      {load === "failed" && detail ? (
        <Banner
          icon="alert"
          lead={loadError.title}
          body={loadError.body}
          inset={ios}
          action={{ label: loadError.action, onPress: fetchPage }}
        />
      ) : null}
      {problem ? (
        <View style={ios ? null : styles.notePad}>
          <Note tone="redline" icon="alert" body={problem.text} />
          {problem.retry ? (
            <TextAction label={saveError.tryAgain} onPress={problem.retry} />
          ) : null}
        </View>
      ) : null}
    </>
  );

  const bringBack = archived && mayEdit && online;
  const field =
    overlay && "fieldId" in overlay ? fieldById(overlay.fieldId) : undefined;

  return (
    <Frame
      title={null}
      onBack={onBack}
      onScroll={tab === "activity" ? activity.onScroll : undefined}
      menu={moreActions.length > 0 ? openMore : null}
      bottomPad={bringBack && !ios ? spacing["3xl"] * 2 : 0}
      bar={
        bringBack && ios ? (
          <PinnedActionBar>
            <WideButton
              label={typePage.bringBack}
              icon="history"
              busy={busy}
              onPress={() => runHere({ kind: "restore" })}
            />
          </PinnedActionBar>
        ) : null
      }
      pinned={
        bringBack && !ios ? (
          <View style={[styles.fabSlot, { bottom: bottomInset + spacing.lg }]}>
            <Fab
              label={typePage.bringBack}
              icon="history"
              onPress={() => runHere({ kind: "restore" })}
            />
          </View>
        ) : null
      }
    >
      {nameplate}
      <View style={ios ? null : styles.tabsEdge}>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "details", label: typePage.details },
            {
              value: "activity",
              label: trailActivity
                ? activityTabLabel(activity)
                : activityCount === undefined
                  ? typePage.activity
                  : typePage.activityCount(activityCount),
            },
          ]}
        />
      </View>
      {banners}
      {tab === "details" ? details : activityList}

      {overlay?.kind === "add-field" ||
      (overlay?.kind === "edit-field" && field) ? (
        <FieldSheet
          type={type}
          field={overlay.kind === "edit-field" ? field : undefined}
          organisation={view.organisation.name}
          online={online}
          run={run}
          onDone={() => setOverlay(null)}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay?.kind === "remove-field" && field ? (
        <RemoveFieldSheet
          type={type}
          field={field}
          organisation={view.organisation.name}
          online={online}
          run={run}
          onDone={() => setOverlay(null)}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay?.kind === "criticality" ? (
        <CriticalitySheet
          type={type}
          online={online}
          run={run}
          onDone={() => setOverlay(null)}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay?.kind === "edit-type" ? (
        <NewTypeSheet
          types={all}
          organisation={view.organisation.name}
          editing={type}
          online={online}
          run={run}
          onDone={() => setOverlay(null)}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay?.kind === "field-menu" && field ? (
        <OptionSheet
          title={field.name}
          options={fieldActions(field)}
          onPick={(choice) => pickField(field, choice)}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay?.kind === "more" ? (
        <OptionSheet
          title={type.name}
          options={moreActions}
          onPick={pickMore}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {busy && !bringBack ? (
        <HumText type="meta" color={colors.textMuted} style={styles.pad}>
          {typePage.moving}
        </HumText>
      ) : null}
    </Frame>
  );
}

function Frame({
  title,
  onBack,
  menu,
  bar = null,
  pinned,
  bottomPad = 0,
  onScroll,
  children,
}: {
  title: string | null;
  onBack: () => void;
  menu: (() => void) | null;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** The pinned action bar the content scrolls under (iOS Bring back). */
  bar?: React.ReactNode;
  /** A floating button over the content (Android Bring back). */
  pinned?: React.ReactNode;
  bottomPad?: number;
  children: React.ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={title}
        leading={
          ios ? (
            <BarButton
              label={typePage.back}
              icon="chevron-left"
              onPress={onBack}
            />
          ) : (
            <BarIcon label={typePage.back} icon="arrow-left" onPress={onBack} />
          )
        }
        trailing={menu ? <MoreButton onPress={menu} /> : undefined}
      />
      <PinnedBarScope bar={bar}>
        {(clearance) => (
          <ScrollView
            onScroll={onScroll}
            scrollEventThrottle={100}
            contentContainerStyle={[
              ios ? styles.iosBody : styles.androidBody,
              {
                paddingBottom:
                  clearance ?? bottomInset + spacing["3xl"] + bottomPad,
              },
            ]}
          >
            {children}
          </ScrollView>
        )}
      </PinnedBarScope>
      {pinned}
    </View>
  );
}

export function MoreButton({ onPress }: { onPress: () => void }) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <Press
      label={typePage.more}
      onPress={onPress}
      style={[
        styles.more,
        ios
          ? {
              backgroundColor:
                scheme === "dark" ? colors.surfaceElevated : colors.surface,
            }
          : null,
      ]}
    >
      <Icon
        name={ios ? "more-horizontal" : "more-vertical"}
        size={ios ? 20 : 24}
        color={colors.textPrimary}
      />
    </Press>
  );
}

/** `[B] Default Criticality B · Set by the highest answer: …` */
export function LevelBanner({
  level,
  body,
  title,
}: {
  level: string;
  body: string;
  title?: string;
}) {
  const { colors, scheme } = useShell();
  const dark = scheme === "dark";
  return (
    <View
      accessible
      style={[
        styles.level,
        {
          backgroundColor: dark ? colors.surfaceElevated : colors.surface,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <View style={[styles.levelTile, { backgroundColor: colors.textPrimary }]}>
        <HumText type="title-page" color={colors.canvas} maxScale={1.5}>
          {level}
        </HumText>
      </View>
      <View style={styles.fill}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.bold}
        >
          {title ?? criticality.levelTitle(level)}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {body}
        </HumText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  bold: { fontWeight: "600" },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { gap: 0 },
  bleed: { marginHorizontal: -spacing.lg },
  pad: { padding: spacing.lg },
  margin: { marginHorizontal: spacing.lg, marginVertical: spacing.sm },
  notePad: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  nameplate: {
    gap: spacing.sm,
    paddingHorizontal: 0,
    paddingBottom: spacing.sm,
  },
  androidInset: { paddingHorizontal: screenMargin },
  nameLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
  },
  tabsEdge: { marginTop: spacing.sm },
  readOnly: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
  },
  entry: {
    gap: 2,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  laterNote: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  more: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  level: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  levelTile: {
    width: 48,
    height: 48,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  fabSlot: { position: "absolute", right: 16 },
});
