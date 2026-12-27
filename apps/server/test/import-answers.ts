import assert from "node:assert/strict";
import {
  type ImportBatchName,
  type ImportKind,
  type ImportSourceOption,
  type ImportSourceQuestion,
  parseImportSourcesNeeded,
} from "@hum/session";

type Body = Record<string, unknown>;
type Upload = { file_name: string; file: string; sources: Body[] };
type Answer = { status: number; body: unknown };

const isUpload = (value: unknown): value is Upload =>
  typeof value === "object" && value !== null && "sources" in value;

/**
 * Says what each file is from as an Admin who takes Hum's suggestion does:
 * files of nothing Hum has are one new system. A file it suggests nothing for
 * has to say so itself.
 */
export function takingSuggestions(see: (body: Body) => Promise<Answer>) {
  const taken = new WeakMap<object, Upload>();
  const uploadsOf = (body: Body): object[] =>
    Array.isArray(body.files) ? body.files : [body];
  /** The request as its last preview had to send it. */
  const sent = (body: Body): Body => {
    if (!uploadsOf(body).some((file) => taken.has(file))) return body;
    const { file, file_name, mapping, ...rest } = body;
    return {
      ...rest,
      files: uploadsOf(body).map((file) => taken.get(file) ?? file),
    };
  };
  const preview = async (body: Body): Promise<Answer> => {
    for (const file of uploadsOf(body)) taken.delete(file);
    const seen = await see(body);
    if (!JSON.stringify(seen.body).startsWith('{"error":"sources_needed"'))
      return seen;
    const asked = parseImportSourcesNeeded(seen.body).files;
    for (const file of uploadsOf(body)) {
      const upload = isUpload(file)
        ? file
        : {
            file_name: String(body.file_name),
            file: String(body.file),
            sources: [{ sheet: null, header_row: 1, mappings: [body.mapping] }],
          };
      taken.set(file, {
        ...upload,
        sources: upload.sources.map((source) => {
          const name =
            source.sheet === null
              ? upload.file_name
              : `${upload.file_name} › ${source.sheet}`;
          const question = asked.find((q) => q.source === name);
          if (!question) return source;
          const { suggested, could_be, group } = question;
          if (source.continues === null || could_be.length === 0)
            return {
              ...source,
              continues: null,
              ...(group && { system: "new" }),
            };
          const [only, ...more] = could_be;
          // The one system Hum has can get its first records of this kind.
          const from =
            suggested ??
            (more.length === 0 &&
            !question.kinds.some((k) => only?.kinds.includes(k))
              ? only
              : null);
          assert.ok(from, `${name}: ${JSON.stringify(could_be)}`);
          return {
            ...source,
            continues: from.import.id,
            continues_file: from.file,
          };
        }),
      });
    }
    return see(sent(body));
  };
  return { preview, sent };
}

/** A system a file could be from, as the refusal says it. */
export const from = (
  { id, number }: ImportBatchName,
  file: string | null,
  files: string[],
  kinds: ImportKind[],
  fits: boolean,
): ImportSourceOption => ({ import: { id, number }, file, files, kinds, fits });

export const asked = (
  source: string,
  kinds: ImportKind[],
  could_be: ImportSourceOption[],
  { group = false, suggested }: { group?: boolean; suggested?: number } = {},
): ImportSourceQuestion => {
  const at = suggested === undefined ? undefined : could_be[suggested];
  return {
    source,
    kinds,
    group,
    suggested: at ? { import: at.import, file: at.file } : null,
    could_be,
  };
};

export const needed = (...files: ImportSourceQuestion[]) => ({
  error: "sources_needed",
  files,
});
