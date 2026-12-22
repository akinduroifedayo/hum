import { useCallback, useEffect, useRef, useState } from "react";
import type { ReportEdit } from "./builder-edits.ts";
import {
  createReportAuthor,
  openReportAuthor,
  type ReportAuthor,
  type ReportAuthorApi,
  type ReportAuthorState,
  type ReportAuthorTarget,
} from "./report-author.ts";

export interface OpenReportAuthor {
  state: "open";
  author: ReportAuthor;
  now: ReportAuthorState;
  edit: ReportEdit;
}

export type ReportAuthorView =
  | { state: "opening" }
  | { state: "failed"; error: string; retry: () => void }
  | OpenReportAuthor;

type Held =
  | { state: "opening" }
  | { state: "failed"; error: string }
  | Omit<OpenReportAuthor, "edit">;

/** Edits the report as it stands now, so a late change never undoes a newer one. */
export const editorOf =
  ({ session }: Pick<ReportAuthor, "session">): ReportEdit =>
  (change) => {
    const { present } = session.current().edits;
    const next = change(present);
    if (next && next !== present) session.change(next);
  };

/**
 * One editing session for a screen. It opens the report or its recovered draft,
 * runs a first preview and saves the last change when the screen goes away.
 * Null opens nothing.
 */
export function useReportAuthor({
  site,
  target,
  api,
}: {
  site: string;
  target: ReportAuthorTarget | null;
  api: ReportAuthorApi;
}): ReportAuthorView | null {
  const [held, setHeld] = useState<Held>({ state: "opening" });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ target, api });
  latest.current = { target, api };
  const wanted = target && JSON.stringify([site, target, attempt]);

  useEffect(() => {
    const { target: asked, api: calls } = latest.current;
    if (wanted === null || !asked) return;
    let gone = false;
    let author: ReportAuthor | null = null;
    setHeld({ state: "opening" });
    void openReportAuthor({ site, target: asked, api: calls }).then(
      (opened) => {
        if (gone) return;
        if (!opened.ok) {
          setHeld({ state: "failed", error: opened.error });
          return;
        }
        const made = createReportAuthor({
          site,
          start: opened.start,
          api: calls,
        });
        author = made;
        const show = () =>
          setHeld({ state: "open", author: made, now: made.current() });
        made.subscribe(() => {
          if (!gone) show();
        });
        show();
        made.preview();
      },
    );
    return () => {
      gone = true;
      void author?.leave();
    };
  }, [site, wanted]);

  const author = held.state === "open" ? held.author : null;
  const unsaved = held.state === "open" && held.now.changed && !held.now.saved;

  useEffect(() => {
    if (!author) return;
    const online = () => author.retry();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [author]);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const edit = useCallback<ReportEdit>(
    (change) => {
      if (author) editorOf(author)(change);
    },
    [author],
  );

  if (target === null) return null;
  if (held.state === "open") return { ...held, edit };
  return held.state === "failed"
    ? { ...held, retry: () => setAttempt((now) => now + 1) }
    : held;
}
