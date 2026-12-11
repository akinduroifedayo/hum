import {
  type CSSProperties,
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
} from "react";
import { locationsCopy as words } from "../locations-copy.ts";
import { moveRows, type NodeId } from "../locations-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { Locations } from "./useLocations.ts";

/** Move to another location: a picker over the whole site (52-04). */
export function MoveDialog({
  locations,
  siteName,
}: {
  locations: Locations;
  siteName: string;
}) {
  const { state, dispatch, online, submit } = locations;
  const { edit, load } = state;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const moving = edit.kind === "moving" ? edit : null;
  const tree = load.kind === "loaded" ? load.tree : null;
  const movingId = moving?.id ?? null;
  const choice = moving?.choice ? moving.choice.parent : undefined;
  const query = moving?.query ?? "";

  const rows = useMemo(
    () =>
      tree && movingId !== null
        ? moveRows(tree, siteName, movingId, choice, query)
        : [],
    [tree, siteName, movingId, choice, query],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (movingId !== null && !dialog.open) {
      returnTo.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      dialog.showModal();
    } else if (movingId === null && dialog.open) {
      dialog.close();
      returnTo.current?.focus();
    }
  }, [movingId]);

  const self = movingId !== null ? tree?.get(movingId) : undefined;
  const saving = moving?.phase === "saving";
  const cancel = () => {
    if (!saving) dispatch({ type: "cancelled" });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  const choiceName =
    choice === undefined
      ? null
      : choice === null
        ? siteName
        : (tree?.get(choice)?.name ?? null);
  const preview =
    self && tree && choice !== undefined
      ? [
          siteName,
          ...(choice === null
            ? []
            : [...tree.path(choice), tree.get(choice)].map(
                (r) => r?.name ?? "",
              )),
        ]
      : null;
  const here = rows.find((r) => r.here)?.parent;
  const unchanged = choice === undefined || choice === here;
  const offline = !online || moving?.problem?.kind === "no_connection";

  return (
    <dialog
      ref={dialogRef}
      className="loc-move"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      {moving && self && tree ? (
        <form onSubmit={onSubmit}>
          <header className="loc-move-head">
            <h2 id={titleId} className="hum-type-title-section">
              {words.moveTitle(self.name)}
            </h2>
            <p className="loc-move-intro">
              {words.moveIntro(self.name, tree.countBelow(self.id))}
            </p>
            <div className="tray-filter loc-move-find">
              <Icon id="search" size={14} />
              <input
                ref={findRef}
                type="search"
                className="hum-input"
                aria-label={words.findMoveTarget}
                placeholder={words.findMoveTarget}
                value={moving.query}
                onChange={(e) =>
                  dispatch({
                    type: "move_query_changed",
                    query: e.target.value,
                  })
                }
              />
            </div>
          </header>
          <fieldset className="loc-move-list">
            <legend className="sr-only">{words.moveTargets}</legend>
            {rows.length === 0 ? (
              <div className="loc-move-none">
                <p>{words.noMoveMatches(query.trim())}</p>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => {
                    dispatch({ type: "move_query_changed", query: "" });
                    findRef.current?.focus();
                  }}
                >
                  {words.resetSearch}
                </button>
              </div>
            ) : null}
            {rows.map((row) => {
              const chosen = row.parent === choice;
              const blocked = row.blocked !== null;
              return (
                <button
                  key={row.parent ?? ""}
                  type="button"
                  aria-pressed={chosen}
                  aria-disabled={blocked || undefined}
                  className={`loc-move-row${chosen ? " is-chosen" : ""}${blocked ? " is-blocked" : ""}`}
                  style={{ "--indent": row.indent } as CSSProperties}
                  title={row.code ? `${row.code} · ${row.name}` : row.name}
                  onClick={() => {
                    if (!blocked)
                      dispatch({
                        type: "move_chosen",
                        parent: row.parent as NodeId,
                      });
                  }}
                >
                  <Icon
                    id={row.parent === null ? "building" : "pin"}
                    size={14}
                  />
                  <span className="loc-move-name">{row.name}</span>
                  {row.code ? (
                    <span className="loc-code">{row.code}</span>
                  ) : null}
                  <span className="loc-move-note">
                    {row.blocked === "self"
                      ? words.cannotMoveIntoItself
                      : row.blocked === "inside"
                        ? words.insideItself(self.name)
                        : row.here
                          ? words.nowHere
                          : null}
                  </span>
                  {chosen ? <Icon id="check" size={14} /> : null}
                </button>
              );
            })}
          </fieldset>
          <footer className="loc-move-foot">
            {preview ? (
              <div className="loc-move-preview">
                <p className="loc-move-label">{words.afterMove}</p>
                <p className="loc-move-path">
                  {words.fullPath(preview)} › <strong>{self.name}</strong>
                </p>
              </div>
            ) : null}
            <p className="loc-move-note-line" aria-live="polite">
              {offline ? (
                <>
                  <strong>{words.noConnection}</strong> {words.moveOffline}
                </>
              ) : moving.problem?.kind === "cycle" ? (
                <span className="hum-field-error">
                  {words.cycle(self.name)}
                </span>
              ) : moving.problem?.kind === "server_error" ? (
                <>
                  <strong>{words.serverErrorTitle}.</strong>{" "}
                  {words.serverErrorBody}
                </>
              ) : (
                words.historyStays(self.name)
              )}
            </p>
            <div className="loc-move-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={saving}
                onClick={cancel}
              >
                {words.cancel}
              </button>
              <button
                type="submit"
                className="hum-btn hum-btn--primary"
                disabled={unchanged || !online}
                aria-busy={saving || undefined}
              >
                {saving
                  ? words.moving
                  : choiceName && !unchanged
                    ? words.moveTo(choiceName)
                    : words.moveHere}
              </button>
            </div>
          </footer>
        </form>
      ) : null}
    </dialog>
  );
}
