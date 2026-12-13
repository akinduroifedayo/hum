import { type AssetTree, moveTargets } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { Fragment, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { InfoRow } from "../asset-types/ui";
import { Field, FieldGroup, Note } from "../auth/ui";
import type { LocationNode } from "../locations/store.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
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

const touch = touchTarget.android.size;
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
              <Press
                label={words.openPlace(site)}
                onPress={() => browse(null)}
                style={styles.crumb}
              >
                <HumText type="body" color={colors.textPrimary}>
                  {site}
                </HumText>
              </Press>
            ) : null}
            {trail.map((parent) => (
              <Fragment key={keyOf(parent)}>
                <Icon name="chevron-right" size={14} color={colors.textMuted} />
                <Press
                  label={words.openPlace(parent.name)}
                  onPress={() => browse(parent)}
                  style={styles.crumb}
                >
                  <HumText type="body" color={colors.textPrimary}>
                    {parent.name}
                  </HumText>
                </Press>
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
          <FieldGroup>
            <Field
              label={words.findPlace}
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              spellCheck={false}
            />
          </FieldGroup>
        </View>
      }
      ListEmptyComponent={<InfoRow label={words.noPlaces} />}
      renderItem={({ item }) => {
        const selected = choice !== null && keyOf(choice) === keyOf(item);
        const countText =
          item.kind === "location"
            ? assetCopy.assetCount(tree.countIn(item.id))
            : words.moveChildCount(tree.children(item.id).length);
        const path = searching ? moveDestinationPath(tree, site, item) : null;
        const detail = item.here ? words.hereNow : countText;
        const codePrefix =
          item.kind === "asset" && item.code ? `${item.code} · ` : null;
        return (
          <View
            style={[
              styles.row,
              {
                borderBottomColor: colors.hairline,
                backgroundColor: selected ? colors.surfaceElevated : undefined,
              },
            ]}
          >
            <Press
              label={[item.name, item.code, detail, path]
                .filter(Boolean)
                .join(", ")}
              role={item.here ? "text" : "radio"}
              state={item.here ? undefined : { checked: selected }}
              onPress={item.here ? undefined : () => onSelect(item)}
              style={styles.pick}
            >
              <Icon
                name={item.kind === "location" ? "pin" : "assets"}
                size={20}
                color={colors.textMuted}
              />
              <View style={styles.name}>
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={selected && styles.level}
                >
                  {item.name}
                </HumText>
                <HumText type="meta" color={colors.textSecondary}>
                  {codePrefix ? (
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {codePrefix}
                    </HumText>
                  ) : null}
                  {detail}
                </HumText>
                {path ? (
                  <HumText type="meta" color={colors.textMuted}>
                    {path}
                  </HumText>
                ) : null}
              </View>
              {!item.here ? (
                <View
                  style={[
                    styles.radio,
                    {
                      borderColor: selected
                        ? colors.textPrimary
                        : colors.textSecondary,
                    },
                  ]}
                >
                  {selected ? (
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: colors.textPrimary },
                      ]}
                    />
                  ) : null}
                </View>
              ) : null}
            </Press>
            <View style={styles.drillSlot}>
              {canOpenMoveLevel(tree, asset, item) ? (
                <Press
                  label={words.openPlace(path ?? item.name)}
                  onPress={() => browse(item)}
                  style={styles.drill}
                >
                  <Icon
                    name="chevron-right"
                    size={20}
                    color={colors.textMuted}
                  />
                </Press>
              ) : null}
            </View>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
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
  crumb: { minHeight: touch, maxWidth: "100%", justifyContent: "center" },
  level: { fontWeight: "600" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pick: {
    flex: 1,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingLeft: spacing.lg,
    paddingVertical: spacing.sm,
  },
  name: { flex: 1 },
  drillSlot: { width: touch },
  drill: {
    width: touch,
    height: touch,
    alignItems: "center",
    justifyContent: "center",
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { width: 10, height: 10, borderRadius: radius.pill },
});
