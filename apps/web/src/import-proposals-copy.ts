import { t } from "@hum/i18n/web";
import type { ImportKind } from "@hum/session";
import { importFieldName, importCopy as words } from "./import-copy.ts";
import type { FilledField } from "./import-proposals-model.ts";

const kindName = (kind: ImportKind) => t(`web.import.kind.${kind}`);

/** A column's fields as one phrase, or null when the column is left out. */
function fieldNames(fields: readonly FilledField[], several: boolean) {
  return fields.flatMap(({ kind, field }) => {
    if (!field || field === "left_out") return [];
    const name = importFieldName(field, kind);
    return several
      ? [t("web.import.ai.kindField", { kind: kindName(kind), field: name })]
      : [name];
  });
}

/** What the proposal screens say (DESIGN.md "Import"). */
export const proposalCopy = {
  kindName,
  useAs(column: string, fields: readonly FilledField[], several: boolean) {
    const names = fieldNames(fields, several);
    const [first = "", second = ""] = names;
    return names.length === 2
      ? t("web.import.ai.useAsBoth", { column, first, second })
      : t("web.import.ai.useAs", { column, field: names.join(", ") });
  },
  readAs(file: string, kinds: readonly ImportKind[]) {
    const [first = "", second = ""] = kinds.map(kindName);
    // The question's table names each one.
    if (kinds.length > 2) return proposalCopy.holds(file, kinds.length);
    return second
      ? t("web.import.ai.readAsBoth", { file, first, second })
      : t("web.import.ai.readAs", { file, kind: first });
  },
  holds: (file: string, kinds: number): string =>
    t("web.import.ai.holds", { file, count: kinds, n: words.number(kinds) }),
  confirm: (kind: ImportKind | null, count: number) =>
    kind
      ? words.confirmValues(kind, count)
      : t("web.import.confirmRecords", { count, n: words.number(count) }),
  saidField(column: string, fields: readonly FilledField[], several: boolean) {
    const names = fieldNames(fields, several);
    return names.length
      ? t("web.import.ai.saidField", { column, field: names.join(", ") })
      : t("web.import.ai.saidLeftOut", { column });
  },
  saidHolds: (file: string, kinds: readonly ImportKind[]) =>
    t("web.import.ai.saidHolds", {
      file,
      kinds: kinds.map(kindName).join(", "),
    }),
  saidValues: (column: string) => t("web.import.ai.saidValues", { column }),
  saidRule: (contains: string, type: string) =>
    t("web.import.ai.saidRule", { words: contains, type }),
  saidParents: (count: number) =>
    t("web.import.ai.saidParents", { count, n: words.number(count) }),
  rule: (contains: string, type: string) =>
    t("web.import.assets.rule", { words: contains, type }),
  clash(fits: readonly (readonly string[])[], nameOf: (id: string) => string) {
    const count = fits.length;
    const n = words.number(count);
    const [first = [], ...rest] = fits;
    // One pair of types can be named in the title.
    return first.length === 2 && rest.every((f) => f.join() === first.join())
      ? t("web.import.assets.clashOf", {
          count,
          n,
          first: nameOf(first[0] ?? ""),
          second: nameOf(first[1] ?? ""),
        })
      : t("web.import.assets.clash", { count, n });
  },
  parents: (count: number) =>
    t("web.import.assets.parents", { count, n: words.number(count) }),
  records: (count: number) =>
    t("web.import.ai.records", { count, n: words.number(count) }),
  arrived: (count: number) =>
    count
      ? t("web.import.ai.arrived", { count, n: words.number(count) })
      : t("web.import.ai.arrivedHolds"),
};
