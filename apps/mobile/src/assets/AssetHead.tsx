import { type AssetType, criticalityLevel, spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import { type Ref, useState } from "react";
import { type HostInstance, StyleSheet, View } from "react-native";
import { CritChip } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { locations } from "../locations/copy.ts";
import { PlacePath, RowPill } from "../locations/LocationRow";
import { recordTextMaxScale, screenMargin } from "../shell/layout.ts";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { unbroken } from "../work-orders/model.ts";
import { RecordCode } from "../work-orders/RecordBar";
import { PicturePanel } from "../work-orders/RecordTop";
import { assetPill } from "./AssetDetails";
import { AssetStatePill } from "./AssetStatePill";
import { assetCopy } from "./copy.ts";
import { StoppedSignal } from "./DowntimePanel";
import type { PhotoStatus } from "./picture";
import type { AssetNode } from "./store.ts";

/** The top of an asset's page: its name, how it is, then the machine itself. */
export function AssetHead({
  asset,
  type,
  path,
  codeHere,
  onPhoto,
  onMessage,
  titleRef,
}: {
  asset: AssetNode;
  type: AssetType | null;
  path: { short: string; full: string } | null;
  /** The bar doesn't hold the asset's code, so it stands above the name. */
  codeHere: boolean;
  /** Choose the main photo, for someone who may. */
  onPhoto: (() => void) | null;
  onMessage: (text: string) => void;
  titleRef?: Ref<HostInstance>;
}) {
  const { colors, type: roles } = useShell();
  const [photo, setPhoto] = useState<PhotoStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  const pill = assetPill(asset);
  const reason = pill?.reason;
  const typeName =
    type?.name ?? (asset.asset_type_id ? assetCopy.unknownType : null);
  return (
    <View style={styles.head}>
      <View style={styles.title}>
        {codeHere ? (
          <RecordCode
            code={asset.code ? unbroken(asset.code) : locations.codeLater}
            given={asset.code !== null}
          />
        ) : null}
        <LargeTitle ref={titleRef} text={asset.name} kind="record" />
        <View style={styles.state}>
          <AssetStatePill state={asset.state} />
          {asset.downtime?.restarted_at === null ? <StoppedSignal /> : null}
          <CritChip level={criticalityLevel(asset.criticality)} />
          {pill ? (
            <RowPill
              pill={pill}
              onPress={reason ? () => onMessage(reason) : undefined}
            />
          ) : null}
        </View>
      </View>
      {typeName || path || asset.main_photo ? (
        <PicturePanel
          picture={{
            assetId: asset.id,
            name: asset.name,
            mainPhoto: asset.main_photo,
            type,
            muted: asset.state === "retired",
            attempt,
            onStatus: setPhoto,
          }}
        >
          {typeName ? (
            <HumText
              type="body"
              text={roles.rowTitle}
              color={colors.textPrimary}
              maxScale={recordTextMaxScale}
            >
              {typeName}
            </HumText>
          ) : null}
          {path ? <PlacePath {...path} text={roles.rowMeta} /> : null}
        </PicturePanel>
      ) : null}
      {asset.main_photo && photo === "failed" ? (
        <TextButton
          label={`${assetCopy.photoFailed} · ${assetCopy.photoRetry}`}
          accessibilityLabel={spokenText(
            `${assetCopy.photoFailed}. ${assetCopy.photoRetry}`,
          )}
          align="start"
          onPress={() => setAttempt((n) => n + 1)}
        />
      ) : null}
      {onPhoto ? (
        <TextButton
          label={
            asset.main_photo
              ? assetCopy.changeMainPhoto
              : assetCopy.chooseMainPhoto
          }
          icon="image"
          align="start"
          onPress={onPhoto}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The list starts a card's gap below the bar; a title stands closer to it.
  head: {
    marginTop: spacing.sm - spacing.lg,
    marginHorizontal: screenMargin,
    gap: spacing.md,
  },
  title: { gap: spacing.sm },
  state: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.lg,
    rowGap: spacing.unit,
  },
});
