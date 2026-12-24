import { type AssetTree, moveTargets, spokenText } from "@hum/session";
import { iconSize, spacing } from "@hum/tokens";
import { Fragment, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { InfoRow, PickRow } from "../asset-types/ui";
import { Note, SearchField, TextButton } from "../auth/ui";
import type { LocationNode } from "../locations/store.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { BarIcon } from "../sites/ui";
import { CardCell, Panel } from "../work-orders/blocks";
import { assetCopy, lifecycleCopy as words } from "./copy.ts";
import {
  canOpenMoveLevel,
  initialMoveLevel,
  type MoveDestination,
  type MoveLevel,
  moveAncestors,
  moveDestinationPath,
  moveLevelTargets,
} from "./move-picker.ts";
import type { AssetNode } from "./store.ts";

const keyOf = (place: MoveLevel) => `${place.kind}:${place.id}`;

export function AndroidMovePicker({
  asset,
  tree,
  site,
  choice,
  problem,
  onSelect,
}: {
  asset: AssetNode;
  tree: AssetTree<AssetNode, LocationNode>;
  site: string;
  choice: MoveDestination | null;
  problem: string | null;
  onSelect: (destination: MoveDestination) => void;
}) {
  const { colors } = useShell();
  const [level, setLevel] = useState(() => initialMoveLevel(tree, asset));
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const trail = level ? moveAncestors(tree, level) : [];
  const targets = useMemo(
    () =>
      searching
        ? moveTargets(tree, asset, query)
        : moveLevelTargets(tree, asset, level),
    [asset, tree, level, query, searching],
  );
  const browse = (next: MoveLevel | null) => {
    setLevel(next);
    setQuery("");
  };

  return (
    <FlatList
      key={level ? keyOf(level) : "site"}
      style={styles.list}
      keyboardShouldPersistTaps="handled"
      data={targets}
      keyExtractor={keyOf}
      ListHeaderComponent={
        <View style={styles.header}>
          {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
          <View style={styles.crumbs}>
            {level ? (
              <TextButton
                align="row"
                label={site}
                accessibilityLabel={spokenText(words.openPlace(site))}
                onPress={() => browse(null)}
              />
            ) : null}
            {trail.map((parent) => (
              <Fragment key={keyOf(parent)}>
                <Icon name="chevron-right" size={14} color={colors.textMuted} />
                <TextButton
                  align="row"
                  label={parent.name}
                  accessibilityLabel={spokenText(words.openPlace(parent.name))}
                  onPress={() => browse(parent)}
                />
              </Fragment>
            ))}
            {level ? (
              <Icon name="chevron-right" size={14} color={colors.textMuted} />
            ) : null}
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.level}
            >
              {level?.name ?? site}
            </HumText>
          </View>
          <SearchField
            label={words.findPlace}
            value={query}
            onChangeText={setQuery}
          />
        </View>
      }
      ListEmptyComponent={
        <View style={styles.rows}>
          <Panel>
            <InfoRow label={words.noPlaces} />
          </Panel>
        </View>
      }
      renderItem={({ item, index }) => {
        const countText =
          item.kind === "location"
            ? assetCopy.assetCount(tree.countIn(item.id))
            : words.moveChildCount(tree.children(item.id).length);
        const path = searching ? moveDestinationPath(tree, site, item) : null;
        const code = item.kind === "asset" ? item.code : null;
        const count = item.here ? null : countText;
        return (
          <View style={styles.rows}>
            <CardCell first={index === 0} last={index === targets.length - 1}>
              <View style={styles.row}>
                <View style={styles.fill}>
                  <PickRow
                    label={[
                      item.name,
                      item.code,
                      item.here ? words.hereNow : countText,
                      path,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    title={item.name}
                    tag={item.here ? words.hereNow : undefined}
                    code={code ?? undefined}
                    detail={[count, path].filter(Boolean).join(" · ")}
                    leading={
                      <Icon
                        name={item.kind === "location" ? "pin" : "assets"}
                        size={iconSize.standard}
                        color={colors.textSecondary}
                      />
                    }
                    chosen={choice !== null && keyOf(choice) === keyOf(item)}
                    disabled={item.here}
                    onPress={() => onSelect(item)}
                  />
                </View>
                {/* Its width is kept, so the names line up. */}
                <View style={styles.inside}>
                  {canOpenMoveLevel(tree, asset, item) ? (
                    <BarIcon
                      icon="chevron-right"
                      label={words.openPlace(path ?? item.name)}
                      onPress={() => browse(item)}
                    />
                  ) : null}
                </View>
              </View>
            </CardCell>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { flex: 1 },
  header: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  crumbs: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  level: { fontWeight: "600" },
  rows: { paddingHorizontal: spacing.lg },
  row: { flexDirection: "row", alignItems: "center" },
  inside: { width: touchTarget.android.size },
});
