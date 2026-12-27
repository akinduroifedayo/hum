import {
  auditSourceName,
  type WordsBy as Program,
  wordsByKind,
} from "@hum/session";
import { programSource } from "../agents-model.ts";
import { SourceGlyph } from "../audit/AuditEntry.tsx";

/**
 * After words a program wrote (#1475): its glyph and name, the kind read out.
 * Nothing after a person's words. Draw it outside an element that cuts its
 * text, so the words are cut and the name never is.
 */
export function WordsBy({
  by,
  labelled = false,
}: {
  by: Program | undefined;
  /** The words before it already end in `by`. */
  labelled?: boolean;
}) {
  if (!by) return null;
  const source = programSource(by);
  return (
    <span className="words-by">
      <SourceGlyph source={source} size={12} />
      <span>
        <span className="sr-only">
          {labelled ? auditSourceName(source) : wordsByKind(by)}{" "}
        </span>
        {by.agent_name}
      </span>
    </span>
  );
}
