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
  whenParts,
} from "@hum/session";
import { iconSize, spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  FormHint,
  FormSheet,
  InfoRow,
  PickRow,
  Section,
} from "../asset-types/ui";
import { Field, FieldGroup, Note, SearchField, TextButton } from "../auth/ui";
import type { LocationNode } from "../locations/store.ts";
import { ActionRow } from "../people/ui";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { useSheetMotion } from "../shell/sheet-motion";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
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
  const leaveForm = useLeaveForm((to ?? from) !== from || reason !== "", null);
  const motion = useSheetMotion();
  const close = () => leaveForm(() => motion.leave(onClose));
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
      bottom={motion}
      footer={android ? <ActionButton {...confirm} /> : undefined}
      onClose={close}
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
      <Section flush>
        {liveAssetStates.map((state) => {
          const tag = state === from ? words.now : undefined;
          return (
            <PickRow
              key={state}
              label={[assetStateLabels[state], tag, words.stateHelp[state]]
                .filter(Boolean)
                .join(", ")}
              title={assetStateLabels[state]}
              tag={tag}
              detail={words.stateHelp[state]}
              chosen={(to ?? from) === state}
              onPress={() => setTo(state)}
            />
          );
        })}
      </Section>
      {mayRetire ? (
        <Section flush>
          <InfoRow
            label={words.retireRow}
            detail={words.retireRowHelp}
            onPress={onRetire}
          />
        </Section>
      ) : (
        <FormHint>{words.retireOnlyManagers}</FormHint>
      )}
      <FieldGroup>
        <Field
          label={words.reasonOptional}
          value={reason}
          onChangeText={setReason}
          help={words.reasonHelp}
          error={reasonProblem ? reasonText[reasonProblem] : undefined}
          wraps
        />
      </FieldGroup>
      <FormHint>{words.stateNote}</FormHint>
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
              <FormHint>
                {[
                  words.moveHistory(asset.name, fromName, choice.name),
                  carried > 0
                    ? words.moveChildren(directChildren, carried)
                    : null,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </FormHint>
            </>
          ) : null}
          <ActionButton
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
          <SearchField
            label={words.findPlace}
            value={query}
            onChangeText={setQuery}
          />
          <Section>
            {targets.length === 0 ? (
              <InfoRow label={words.noPlaces} />
            ) : (
              targets.map((target) => (
                <PickRow
                  key={target.id}
                  label={[
                    target.name,
                    target.code,
                    target.here ? words.hereNow : "",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  title={target.name}
                  code={target.code ?? undefined}
                  tag={target.here ? words.hereNow : undefined}
                  leading={
                    <View style={{ paddingLeft: target.depth * spacing.lg }}>
                      <Icon
                        name={target.kind === "location" ? "pin" : "assets"}
                        size={iconSize.standard}
                        color={colors.textSecondary}
                      />
                    </View>
                  }
                  chosen={choice?.id === target.id}
                  disabled={target.here}
                  onPress={() => setChoice(target)}
                />
              ))
            )}
          </Section>
        </>
      )}
    </FormSheet>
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
  const retireTooHelp = words.retireTooHelp(
    asset.name,
    plan.children.length,
    plan.inUseBelow,
  );
  const leaveForm = useLeaveForm(children !== "move_up" || reason !== "", null);
  const close = () => leaveForm(onClose);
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
      onClose={close}
    >
      {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.retireIntro(asset.name)}
      </HumText>
      {plan.children.length > 0 ? (
        <>
          <Section flush title={words.itsChildren(plan.children.length)}>
            {plan.children.map((child) => (
              <InfoRow
                key={child.id}
                label={child.name}
                value={child.code ?? undefined}
              />
            ))}
          </Section>
          <Section flush>
            <PickRow
              label={[
                words.moveUp(place),
                words.defaultTag,
                words.moveUpHelp(place),
              ].join(", ")}
              title={words.moveUp(place)}
              tag={words.defaultTag}
              detail={words.moveUpHelp(place)}
              chosen={children === "move_up"}
              onPress={() => setChildren("move_up")}
            />
            <PickRow
              label={`${words.retireToo}, ${retireTooHelp}`}
              title={words.retireToo}
              detail={retireTooHelp}
              chosen={children === "retire"}
              onPress={() => setChildren("retire")}
            />
          </Section>
        </>
      ) : null}
      <FieldGroup>
        <Field
          label={words.reason}
          value={reason}
          onChangeText={setReason}
          error={tried && reasonProblem ? reasonText[reasonProblem] : undefined}
          wraps
        />
      </FieldGroup>
      <FormHint>{words.lateEntries}</FormHint>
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
  const leaveForm = useLeaveForm(reason !== "", null);
  const close = () => leaveForm(onClose);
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
      onClose={close}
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
            <TextButton
              label={words.openParent(parent.name)}
              align="start"
              onPress={() => onOpenParent(parent.id)}
            />
          }
        />
      ) : null}
      <Section flush foot={words.restoreToHelp}>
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
          wraps
        />
      </FieldGroup>
      <FormHint>{words.restoreNote}</FormHint>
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
          <ActionRow
            icon="history"
            label={words.restoreRow}
            onPress={onRestore}
          />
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
      title={words.movedOut}
      count={rows.length}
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

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
});
