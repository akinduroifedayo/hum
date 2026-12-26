import { t } from "@hum/i18n/web";
import { type ImportNotYet, importUnsupported } from "@hum/session";
import { importCopy as words } from "../import-copy.ts";
import type { Draft } from "../import-model.ts";

/** What stays behind because an import has no field for it yet, whether or not AI is on. */
export function NotYet({
  found = [],
  drafts,
}: {
  found: readonly ImportNotYet[] | undefined;
  drafts: readonly Draft[];
}) {
  const nameOf = (source: string, index: number) => {
    const name = words.columnName(
      drafts.find((d) => d.source.name === source)?.table?.headers ?? [],
      index,
    );
    return drafts.length === 1 ? name : `${source} · ${name}`;
  };
  const lines = [
    ...importUnsupported.flatMap((holds) => {
      const columns = found.flatMap(({ source, columns }) =>
        columns
          .filter((column) => column.holds === holds)
          .map(({ index }) => nameOf(source, index)),
      );
      return columns.length
        ? [t(`web.import.notYet.${holds}`, { columns: columns.join(", ") })]
        : [];
    }),
    ...found.flatMap(({ source: file, parents: { asset, location } }) => [
      ...(asset
        ? [
            t("web.import.notYet.parentsAsset", {
              file,
              count: asset,
              n: words.number(asset),
            }),
          ]
        : []),
      ...(location
        ? [
            t("web.import.notYet.parentsLocation", {
              file,
              count: location,
              n: words.number(location),
            }),
          ]
        : []),
    ]),
  ];
  if (!lines.length) return null;
  return (
    <ul className="import-list">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
