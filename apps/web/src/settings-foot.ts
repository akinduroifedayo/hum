import { t } from "@hum/i18n/web";

/** What a settings page knows about its own unsaved changes. */
export interface FootState {
  dirty: boolean;
  saving: boolean;
  /** A form is open that can be sent or closed before anything in it changed. */
  open?: boolean | undefined;
  /** What is being sent already, such as a test email: the rest waits for it. */
  waiting?: string | undefined;
  /** Why nothing can be sent now, such as no connection. */
  blocked?: string | undefined;
  /**
   * That someone else changed the page since it was read. Only reading it again
   * goes on from here, so this stays when the person drops their own change.
   */
  stale?: string | undefined;
  /** That reading it again failed, so `stale` still holds. */
  reloadFailed?: boolean;
  /** What to put right before a save can work. */
  wrong?: string | undefined;
  /** Why the last save didn't work. */
  failed?: string | undefined;
}

export interface FootView {
  note: { tone: "quiet" | "error"; title?: string; text: string } | null;
  primary: "save" | "saving" | "retry";
  canSave: boolean;
  canDiscard: boolean;
}

/**
 * The foot of a settings page that saves with a button (DESIGN.md › Forms and
 * fields, Settings): nothing until the first change, then what stands between
 * that change and the server, with the way to send it or drop it.
 */
export function footView({
  dirty,
  saving,
  open,
  waiting,
  blocked,
  stale,
  reloadFailed,
  wrong,
  failed,
}: FootState): FootView | null {
  if (!dirty && !saving && !open && !stale) return null;
  const unsaved = t("web.settings.foot.unsaved");
  if (saving)
    return {
      note: { tone: "quiet", text: unsaved },
      primary: "saving",
      canSave: false,
      canDiscard: false,
    };
  const held = waiting ?? blocked;
  if (held)
    return {
      note: dirty
        ? { tone: "quiet", title: unsaved, text: held }
        : { tone: "quiet", text: held },
      primary: "save",
      canSave: false,
      canDiscard: !waiting && (dirty || !!open),
    };
  if (stale)
    return {
      note: reloadFailed
        ? {
            tone: "error",
            title: stale,
            text: t("web.settings.foot.reloadFailed"),
          }
        : { tone: "error", text: stale },
      primary: "save",
      canSave: false,
      canDiscard: dirty,
    };
  if (wrong)
    return {
      note: { tone: "error", text: wrong },
      primary: "save",
      canSave: true,
      canDiscard: true,
    };
  if (failed)
    return {
      note: {
        tone: "error",
        title: t("web.settings.foot.notSaved"),
        text: failed,
      },
      primary: "retry",
      canSave: true,
      canDiscard: true,
    };
  return {
    note: dirty ? { tone: "quiet", text: unsaved } : null,
    primary: "save",
    canSave: true,
    canDiscard: true,
  };
}
