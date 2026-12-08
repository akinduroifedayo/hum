import { flagsOnAsset, keptPhotosOn, spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import {
  Image,
  type ImageSourcePropType,
  StyleSheet,
  View,
} from "react-native";
import { InfoRow, Section } from "../asset-types/ui";
import { screenMargin } from "../shell/layout.ts";
import { useShell } from "../shell/ui";
import { flagCopy as words } from "./copy.ts";
import type { FlagNode } from "./store.ts";

/** Where an asset page reads what Hum keeps for it from flags. */
export interface AssetFlagsSource {
  /** The flags this person holds (raised by them, or every one for a handler). */
  flags: readonly FlagNode[];
  /** A photo this phone holds, as base64 JPEG. */
  photoOf: (photoId: string) => string | null;
  /** The photo ids Hum keeps on the asset, for any reader; null with no answer. */
  keptOf?: (assetId: string) => Promise<string[] | null>;
  /** A kept photo this phone doesn't hold, through Hum's checked route. */
  remotePhoto?: (photoId: string) => ImageSourcePropType | null;
  timeZone: string;
  onOpenFlag?: (flagId: string) => void;
}

function when(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

/**
 * An asset's `From flags` section (rule 9): the photos kept on it, for every
 * reader, and the flags behind it, only from the flags this person already
 * holds, so a flag's details never reach anyone else. Each flag opens its
 * detail.
 */
export function AssetFlags({
  assetId,
  source,
}: {
  assetId: string;
  source: AssetFlagsSource;
}) {
  const { platform } = useShell();
  const [fromHum, setFromHum] = useState<string[]>([]);
  const { keptOf } = source;
  useEffect(() => {
    setFromHum([]);
    if (!keptOf) return;
    let live = true;
    void keptOf(assetId).then((kept) => {
      if (live && kept) setFromHum(kept);
    });
    return () => {
      live = false;
    };
  }, [keptOf, assetId]);
  const flags = flagsOnAsset(source.flags, assetId);
  const photos = keptPhotosOn(source.flags, assetId, fromHum)
    .map((id) => {
      const local = source.photoOf(id);
      return {
        id,
        image: local
          ? { uri: `data:image/jpeg;base64,${local}` }
          : (source.remotePhoto?.(id) ?? null),
      };
    })
    .filter(
      (p): p is { id: string; image: ImageSourcePropType } => p.image !== null,
    );
  if (flags.length === 0 && photos.length === 0) return null;
  return (
    <View style={platform === "ios" ? styles.inset : undefined}>
      <Section title={words.assetFlags}>
        {photos.map((p) => (
          <View key={p.id} style={styles.photoRow}>
            <Image
              source={p.image}
              style={styles.photo}
              accessibilityLabel={spokenText(words.keptPhotoAlt)}
            />
          </View>
        ))}
        {flags.map((f) => (
          <InfoRow
            key={f.id}
            label={words.assetFlagLine(f.raised_by_name, f.added_new)}
            detail={
              f.handled_at ? when(f.handled_at, source.timeZone) : undefined
            }
            onPress={
              source.onOpenFlag ? () => source.onOpenFlag?.(f.id) : undefined
            }
          />
        ))}
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  inset: { marginHorizontal: screenMargin },
  photoRow: { padding: spacing.md },
  photo: { width: "100%", height: 200, borderRadius: radius.md },
});
