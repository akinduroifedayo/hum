import {
  type AssetCommand,
  type AssetEvent,
  type AssetReasonProblem,
  type AssetTree,
  assetReasonProblem,
  assetStateLabels,
  dayText,
  eventActor,
  type LiveAssetState,
  liveAssetStates,
  movedOutOf,
  movedOutUntil,
  moveTargets,
  type PlaceRef,
  placeName,
  recentArrival,
  retiredChildrenLine,
  retirement,
  retirePlan,
  spokenText,
  whenParts,
} from "@hum/session";
import { nativeTextStyle, radius, spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import {
  FormSheet,
  InfoRow,
  Section,
  Tag,
  WideButton,
} from "../asset-types/ui";
import { Field, FieldGroup, Note } from "../auth/ui";
import type { LocationNode } from "../locations/store.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { AndroidMovePicker } from "./AndroidMovePicker";
import { commandProblemText, lifecycleCopy as words } from "./copy.ts";
import { type MoveDestination, moveDestinationPath } from "./move-picker.ts";
import type { AssetCommandResult, AssetNode } from "./store.ts";

type Tree = AssetTree<AssetNode, LocationNode>;
type Send = (command: AssetCommand) => AssetCommandResult;

function whenText(iso: string, now: Date, timeZone: string): string {
  const { today, day, time } = whenParts(iso, now, timeZone);
  return `${today ? words.today : day} ${time}`;
}

const reasonText: Record<AssetReasonProblem, string> = {
  blank: commandProblemText.reason_blank,
  too_long: commandProblemText.reason_too_long,
};

/** Queues the command; a problem stays in the sheet, success closes it. */
function useQueue(send: Send, onDone: () => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const queue = (command: AssetCommand) => {
    const result = send(command);
    if (result.ok) onDone();
    else setProblem(commandProblemText[result.problem]);
  };
  return { problem, queue };
}

function Choice({
  label,
  help,
  chosen,
  tag,
  onPress,
}: {
  label: string;
  help: string;
  chosen: boolean;
  tag?: string;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={[label, tag, help].filter(Boolean).join(", ")}
      role="radio"
      state={{ checked: chosen }}
      onPress={onPress}
      style={[styles.choice, { borderColor: colors.hairlineStrong }]}
    >
      <View style={styles.fill}>
        <View style={styles.inline}>
          <HumText type="body-large" color={colors.textPrimary}>
            {label}
          </HumText>
          {tag ? <Tag label={tag} /> : null}
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {help}
        </HumText>
      </View>
      {chosen ? (
        <Icon name="check" size={18} color={colors.textPrimary} />
      ) : null}
    </Press>
  );
}

/** Change state: an iOS form sheet or Android bottom sheet. */
export function StateSheet({
  asset,
  mayRetire,
  send,
  onRetire,
  onClose,
  onSaved,
}: {
  asset: AssetNode;
  mayRetire: boolean;
  send: Send;
  onRetire: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors, platform } = useShell();
  const from = asset.state === "retired" ? null : asset.state;
  const [to, setTo] = useState<LiveAssetState | null>(null);
  const [reason, setReason] = useState("");
  const { problem, queue } = useQueue(send, onSaved);
  const reasonProblem = assetReasonProblem(reason, false);
  const android = platform === "android";
  const confirm = {
    label: words.save,
    disabled: !from || !to || to === from || reasonProblem !== null,
    busy: false,
    onPress: () => {
      if (from && to && to !== from)
        queue({ kind: "state", from, to, reason: reason.trim() || null });
    },
  };
  return (
    <FormSheet
      title={words.stateTitle}
      confirm={android ? undefined : confirm}
      bottom={android}
      footer={android ? <WideButton {...confirm} /> : undefined}
      onClose={onClose}
    >
      {android ? (
        <HumText
          type="title-page"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {words.stateTitle}
        </HumText>
      ) : null}
      {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
      <View style={styles.stack}>
        {liveAssetStates.map((state) => (
          <Choice
            key={state}
            label={assetStateLabels[state]}
            help={words.stateHelp[state]}
            tag={state === from ? words.now : undefined}
            chosen={(to ?? from) === state}
            onPress={() => setTo(state)}
          />
        ))}
        {mayRetire ? (
          <Press
            label={`${words.retireRow}, ${words.retireRowHelp}`}
            onPress={onRetire}
            style={[
              styles.choice,
              styles.dashed,
              { borderColor: colors.hairlineStrong },
            ]}
          >
            <View style={styles.fill}>
              <HumText type="body-large" color={colors.textSecondary}>
                {words.retireRow}
              </HumText>
              <HumText type="meta" color={colors.textSecondary}>
                {words.retireRowHelp}
              </HumText>
            </View>
            <Icon name="chevron-right" size={14} color={colors.textMuted} />
          </Press>
        ) : (
          <HumText type="meta" color={colors.textMuted}>
            {words.retireOnlyManagers}
          </HumText>
        )}
      </View>
      <FieldGroup>
        <Field
          label={words.reasonOptional}
          value={reason}
          onChangeText={setReason}
          help={words.reasonHelp}
          error={reasonProblem ? reasonText[reasonProblem] : undefined}
          stacked
          wraps
        />
      </FieldGroup>
      <HumText type="meta" color={colors.textMuted}>
        {words.stateNote}
      </HumText>
    </FormSheet>
  );
}

/** Move: a full-screen picker of locations and assets (an asset makes it a child asset). */
export function MoveSheet({
  asset,
  tree,
  site,
  send,
  onClose,
  onSaved,
}: {
  asset: AssetNode;
  tree: Tree;
  site: string;
  send: Send;
  onClose: () => void;
  onSaved: (place: string) => void;
}) {
  const { colors, platform } = useShell();
  const android = platform === "android";
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<MoveDestination | null>(null);
  const targets = useMemo(
    () => (android ? [] : moveTargets(tree, asset, query)),
    [android, tree, asset, query],
  );
  const { problem, queue } = useQueue(send, () => onSaved(choice?.name ?? ""));
  const directChildren = tree.children(asset.id).length;
  const carried = tree.countBelow(asset.id);
  const from = { location_id: asset.location_id, parent_id: asset.parent_id };
  const fromName = placeName(tree, from);
  const move = () => {
    if (choice && !choice.here) queue({ kind: "move", from, to: choice.place });
  };
  return (
    <FormSheet
      title={words.moveTitle(asset.name)}
      fullScreenOnIOS
      onClose={onClose}
      scrollBody={!android}
      footer={
        <View style={styles.stack}>
          {choice ? (
            <>
              <HumText type="body" color={colors.textPrimary}>
                {android
                  ? words.newPath(moveDestinationPath(tree, site, choice))
                  : words.movePath(fromName, choice.name)}
              </HumText>
              <HumText type="meta" color={colors.textMuted}>
                {words.moveHistory(asset.name, fromName, choice.name)}
                {carried > 0
                  ? ` ${words.moveChildren(directChildren, carried)}`
                  : ""}
              </HumText>
            </>
          ) : null}
          <WideButton
            label={words.moveHere}
            disabled={!choice || choice.here}
            onPress={move}
          />
        </View>
      }
    >
      {android ? (
        <AndroidMovePicker
          asset={asset}
          tree={tree}
          site={site}
          choice={choice}
          problem={problem}
          onSelect={setChoice}
        />
      ) : (
        <>
          {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
          <MoveSearch value={query} onChange={setQuery} />
          <Section>
            {targets.length === 0 ? (
              <InfoRow label={words.noPlaces} />
            ) : (
              targets.map((target) => (
                <Press
                  key={target.id}
                  label={[
                    target.name,
                    target.code,
                    target.here ? words.hereNow : "",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  role="radio"
                  state={{
                    checked: choice?.id === target.id,
                    disabled: target.here,
                  }}
                  onPress={() => (target.here ? undefined : setChoice(target))}
                  style={[
                    styles.target,
                    { paddingLeft: spacing.lg + target.depth * spacing.lg },
                  ]}
                >
                  <Icon
                    name={target.kind === "location" ? "pin" : "assets"}
                    size={16}
                    color={colors.textMuted}
                  />
                  <View style={styles.fill}>
                    <HumText type="body-large" color={colors.textPrimary}>
                      {target.name}
                    </HumText>
                    {target.code ? (
                      <HumText type="meta" mono color={colors.textMuted}>
                        {target.code}
                      </HumText>
                    ) : null}
                  </View>
                  {target.here ? <Tag label={words.hereNow} /> : null}
                  {choice?.id === target.id ? (
                    <Icon name="check" size={18} color={colors.textPrimary} />
                  ) : null}
                </Press>
              ))
            )}
          </Section>
        </>
      )}
    </FormSheet>
  );
}

/** The phone's search field: the placeholder is the label, so it never wraps beside the text. */
function MoveSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { colors, platform, scheme } = useShell();
  return (
    <View
      style={[
        styles.search,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: colors.surface,
          borderColor:
            scheme === "light" ? colors.hairline : colors.hairlineStrong,
        },
      ]}
    >
      <Icon name="search" size={18} color={colors.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={words.findPlace}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.focus}
        accessibilityLabel={spokenText(words.findPlace)}
        autoCorrect={false}
        spellCheck={false}
        style={[
          styles.searchInput,
          {
            color: colors.textPrimary,
            fontSize: nativeTextStyle(platform, "body-large").fontSize,
          },
        ]}
      />
    </View>
  );
}

/** Retire: the children in use, what happens to them, and a required reason. */
export function RetireSheet({
  asset,
  tree,
  send,
  onClose,
  onSaved,
}: {
  asset: AssetNode;
  tree: Tree;
  send: Send;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors } = useShell();
  const [children, setChildren] = useState<"move_up" | "retire">("move_up");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const plan = retirePlan(tree.children, asset.id);
  const place = placeName(tree, {
    location_id: asset.location_id,
    parent_id: asset.parent_id,
  });
  const { problem, queue } = useQueue(send, onSaved);
  const reasonProblem = assetReasonProblem(reason, true);
  return (
    <FormSheet
      title={words.retireTitle}
      confirm={{
        label: words.retireConfirm,
        disabled: false,
        busy: false,
        onPress: () => {
          setTried(true);
          if (reasonProblem) return;
          queue({
            kind: "retire",
            reason,
            children,
            child_ids: plan.children.map((a) => a.id),
          });
        },
      }}
      onClose={onClose}
    >
      {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.retireIntro(asset.name)}
      </HumText>
      {plan.children.length > 0 ? (
        <>
          <Section title={words.itsChildren(plan.children.length)}>
            {plan.children.map((child) => (
              <InfoRow
                key={child.id}
                label={child.name}
                value={child.code ?? undefined}
              />
            ))}
          </Section>
          <View style={styles.stack}>
            <Choice
              label={words.moveUp(place)}
              help={words.moveUpHelp(place)}
              tag={words.defaultTag}
              chosen={children === "move_up"}
              onPress={() => setChildren("move_up")}
            />
            <Choice
              label={words.retireToo}
              help={words.retireTooHelp(
                asset.name,
                plan.children.length,
                plan.inUseBelow,
              )}
              chosen={children === "retire"}
              onPress={() => setChildren("retire")}
            />
          </View>
        </>
      ) : null}
      <FieldGroup>
        <Field
          label={words.reason}
          value={reason}
          onChangeText={setReason}
          error={tried && reasonProblem ? reasonText[reasonProblem] : undefined}
          stacked
          wraps
        />
      </FieldGroup>
      <HumText type="meta" color={colors.textMuted}>
        {words.lateEntries}
      </HumText>
    </FormSheet>
  );
}

/** Restore to In storage, with a required reason; a Retired parent comes back first. */
export function RestoreSheet({
  asset,
  tree,
  send,
  onOpenParent,
  onClose,
  onSaved,
}: {
  asset: AssetNode;
  tree: Tree;
  send: Send;
  onOpenParent: (id: string) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors } = useShell();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const parent = asset.parent_id ? tree.get(asset.parent_id) : undefined;
  const parentRetired = parent?.state === "retired";
  const { problem, queue } = useQueue(send, onSaved);
  const reasonProblem = assetReasonProblem(reason, true);
  return (
    <FormSheet
      title={words.restoreTitle}
      confirm={{
        label: words.restoreConfirm,
        disabled: parentRetired,
        busy: false,
        onPress: () => {
          setTried(true);
          if (!reasonProblem && !parentRetired)
            queue({ kind: "restore", reason });
        },
      }}
      onClose={onClose}
    >
      {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.restoreIntro(asset.name)}
      </HumText>
      {parent && parentRetired ? (
        <Note
          tone="amber"
          icon="info"
          body={words.restoreParentFirst(parent.name)}
          action={
            <Press
              label={words.openParent(parent.name)}
              onPress={() => onOpenParent(parent.id)}
              style={styles.textAction}
            >
              <HumText type="body" color={colors.textPrimary}>
                {words.openParent(parent.name)}
              </HumText>
            </Press>
          }
        />
      ) : null}
      <Section foot={words.restoreToHelp}>
        <InfoRow
          label={words.restoreTo}
          value={assetStateLabels.in_storage}
          trailing={<Icon name="lock" size={14} color={colors.textMuted} />}
        />
      </Section>
      <FieldGroup>
        <Field
          label={words.reason}
          value={reason}
          onChangeText={setReason}
          editable={!parentRetired}
          error={tried && reasonProblem ? reasonText[reasonProblem] : undefined}
          stacked
          wraps
        />
      </FieldGroup>
      <HumText type="meta" color={colors.textMuted}>
        {words.restoreNote}
      </HumText>
    </FormSheet>
  );
}

/** The read-only page's banner, and Restore for a Manager or Admin. */
export function RetiredBanner({
  asset,
  events,
  nameOf,
  timeZone,
  onRestore,
}: {
  asset: AssetNode;
  events: readonly AssetEvent[];
  nameOf: (id: string) => string;
  timeZone: string;
  onRestore?: () => void;
}) {
  const { colors } = useShell();
  const event = retirement(events, asset.id);
  const children = event ? retiredChildrenLine(event, nameOf) : null;
  return (
    <View style={styles.stack}>
      <Note
        tone="neutral"
        icon="lock"
        title={
          event
            ? words.retiredOn(
                dayText(new Date(event.created_at), timeZone),
                eventActor(event),
              )
            : words.retiredBefore
        }
        body={[event?.reason ? `“${event.reason}”` : null, children]
          .filter(Boolean)
          .join(" ")}
      />
      {onRestore ? (
        <Section foot={words.restoreRowFoot}>
          <Press
            label={words.restoreRow}
            onPress={onRestore}
            style={styles.restoreRow}
          >
            <Icon name="history" size={18} color={colors.textPrimary} />
            <HumText type="body-large" color={colors.textPrimary}>
              {words.restoreRow}
            </HumText>
          </Press>
        </Section>
      ) : null}
    </View>
  );
}

/** At the new place: where it came from, for 7 days. */
export function ArrivalNote({
  asset,
  events,
  tree,
  timeZone,
}: {
  asset: AssetNode;
  events: readonly AssetEvent[];
  tree: Tree;
  timeZone: string;
}) {
  const now = new Date();
  const event = recentArrival(events, asset.id, now);
  if (!event) return null;
  const from = placeName(tree, {
    location_id: event.from_location_id,
    parent_id: event.from_parent_id,
  });
  return (
    <Note
      tone="neutral"
      icon="folder-move"
      body={words.arrived(
        from,
        whenParts(event.created_at, now, timeZone),
        event.actor_name,
      )}
    />
  );
}

/** A place's `Moved out` group, each for exactly 7 days. */
export function MovedOutSection({
  place,
  events,
  tree,
  timeZone,
  onOpen,
}: {
  place: PlaceRef;
  events: readonly AssetEvent[];
  tree: Tree;
  timeZone: string;
  onOpen: (id: string) => void;
}) {
  const now = new Date();
  const rows = movedOutOf(events, place, now, (event) => {
    const asset = tree.get(event.asset_id);
    return place.kind === "location"
      ? asset?.location_id === place.id &&
          (event.from_location_id !== event.to_location_id ||
            asset.parent_id === null)
      : asset?.parent_id === place.id;
  });
  if (rows.length === 0) return null;
  return (
    <Section
      foldable
      title={`${words.movedOut} · ${rows.length}`}
      foot={words.movedOutNote}
    >
      {rows.map((event) => {
        const asset = tree.get(event.asset_id);
        return (
          <InfoRow
            key={event.id}
            label={asset?.name ?? ""}
            detail={words.movedOutRow(
              placeName(tree, {
                location_id: event.to_location_id,
                parent_id: event.to_parent_id,
              }),
              whenText(event.created_at, now, timeZone),
              event.actor_name,
              dayText(movedOutUntil(event), timeZone),
            )}
            value={asset?.code ?? undefined}
            onPress={asset ? () => onOpen(asset.id) : undefined}
          />
        );
      })}
    </Section>
  );
}

/** Rows clear both platforms' touch targets. */
const ROW = Math.max(touchTarget.ios.size, touchTarget.android.size);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.sm },
  inline: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  choice: {
    minHeight: ROW,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  dashed: { borderStyle: "dashed" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md + 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: spacing.sm },
  target: {
    minHeight: ROW,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingRight: spacing.lg,
    paddingVertical: spacing.sm,
  },
  textAction: { minHeight: ROW, justifyContent: "center" },
  restoreRow: {
    minHeight: ROW,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});
