import { useMemo, useRef } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { locationsCopy as words } from "../locations-copy.ts";
import {
  type LocationsState,
  moveRows,
  type NodeId,
} from "../locations-model.ts";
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
  const { edit, load } = locations.state;
  if (edit.kind !== "moving" || load.kind !== "loaded") return null;
  return (
    <MovePlace
      key={edit.id}
      locations={locations}
      siteName={siteName}
      moving={edit}
      tree={load.tree}
    />
  );
}

function MovePlace({
  locations,
  siteName,
  moving,
  tree,
}: {
  locations: Locations;
  siteName: string;
  moving: Extract<LocationsState["edit"], { kind: "moving" }>;
  tree: Extract<LocationsState["load"], { kind: "loaded" }>["tree"];
}) {
  const { dispatch, online, submit } = locations;
  const findRef = useRef<HTMLInputElement>(null);
  const { id, query, problem } = moving;
  const choice = moving.choice ? moving.choice.parent : undefined;
  const rows = useMemo(
    () => moveRows(tree, siteName, id, choice, query),
    [tree, siteName, id, choice, query],
  );
  const self = tree.get(id);
  if (!self) return null;
  const saving = moving.phase === "saving";
  const search = (next: string) =>
    dispatch({ type: "move_query_changed", query: next });

  const choiceName =
    choice === undefined
      ? null
      : choice === null
        ? siteName
        : (tree.get(choice)?.name ?? null);
  const preview =
    choice === undefined
      ? null
      : [
          siteName,
          ...(choice === null
            ? []
            : [...tree.path(choice), tree.get(choice)].map(
                (r) => r?.name ?? "",
              )),
        ];
  const here = rows.find((r) => r.here)?.parent;
  const unchanged = choice === undefined || choice === here;
  const offline = !online || problem?.kind === "no_connection";

  return (
    <Modal
      width={480}
      title={words.moveTitle(self.name)}
      intro={words.moveIntro(self.name, tree.countBelow(self.id))}
      busy={saving}
      onClose={() => dispatch({ type: "cancelled" })}
      onSubmit={submit}
      body={
        <>
          <InputGroup>
            <InputGroupAddon>
              <Icon id="search" size={14} />
            </InputGroupAddon>
            <InputGroupInput
              ref={findRef}
              type="search"
              aria-label={words.findMoveTarget}
              placeholder={words.findMoveTarget}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </InputGroup>
          {rows.length === 0 ? (
            <div className="loc-move-none">
              <p>{words.noMoveMatches(query.trim())}</p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  search("");
                  findRef.current?.focus();
                }}
              >
                {words.resetSearch}
              </button>
            </div>
          ) : (
            <fieldset className="hum-pick-list" aria-label={words.moveTargets}>
              {rows.map((row) => {
                const chosen = row.parent === choice;
                const blocked = row.blocked !== null;
                const note =
                  row.blocked === "self"
                    ? words.cannotMoveIntoItself
                    : row.blocked === "inside"
                      ? words.insideItself(self.name)
                      : row.here
                        ? words.nowHere
                        : null;
                return (
                  <button
                    key={row.parent ?? ""}
                    type="button"
                    aria-pressed={chosen}
                    aria-disabled={blocked || saving || undefined}
                    className="hum-pick-row"
                    style={{ paddingInlineStart: 12 + 20 * row.indent }}
                    title={row.code ? `${row.code} · ${row.name}` : row.name}
                    onClick={() => {
                      if (!blocked && !saving)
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
                    <span className="hum-pick-name">{row.name}</span>
                    {row.code ? (
                      <span className="loc-code">{row.code}</span>
                    ) : null}
                    {note ? (
                      <span className="hum-pick-note">{note}</span>
                    ) : null}
                    {chosen ? (
                      <span className="hum-pick-tick">
                        <Icon id="check" size={16} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </fieldset>
          )}
          {preview ? (
            <div className="loc-move-preview">
              <p className="loc-move-label">{words.afterMove}</p>
              <p>
                {words.fullPath(preview)} › <strong>{self.name}</strong>
              </p>
            </div>
          ) : null}
        </>
      }
      note={
        offline ? (
          <>
            <strong>{words.noConnection}</strong> {words.moveOffline}
          </>
        ) : problem?.kind === "cycle" ? (
          <span className="hum-field-error">{words.cycle(self.name)}</span>
        ) : problem?.kind === "server_error" ? (
          <>
            <strong>{words.serverErrorTitle}.</strong> {words.serverErrorBody}
          </>
        ) : (
          words.historyStays(self.name)
        )
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={saving}
            onClick={() => dispatch({ type: "cancelled" })}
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
        </>
      }
    />
  );
}
