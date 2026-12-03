import type { CSSProperties } from "react";
import { assetsCopy } from "../assets-copy.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import type { LocationsState } from "../locations-model.ts";

export function Rail({
  state,
  siteName,
  siteCode,
  assetCount,
}: {
  state: LocationsState;
  siteName: string;
  siteCode: string;
  assetCount: number;
}) {
  const { load } = state;
  return (
    <aside className="shell-rail" aria-label={words.detailsLabel}>
      <div className="rail-head">
        <h2 className="loc-rail-heading">{words.details}</h2>
      </div>
      <div className="rail-body">
        {load.kind === "loaded" ? (
          <Details
            state={state}
            siteName={siteName}
            siteCode={siteCode}
            assetCount={assetCount}
          />
        ) : load.kind === "loading" ? (
          <div className="loc-rail-skeleton" aria-hidden="true">
            {[60, 200, 180, 190, 170].map((w) => (
              <span key={w} className="skeleton" style={{ width: w }} />
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function Details({
  state,
  siteName,
  siteCode,
  assetCount,
}: {
  state: LocationsState;
  siteName: string;
  siteCode: string;
  assetCount: number;
}) {
  const { load, selected } = state;
  if (load.kind !== "loaded") return null;
  const { tree, rows } = load;
  const self = selected === null ? undefined : tree.get(selected);
  const path = self ? tree.path(self.id) : [];
  const items: [string, string][] = [
    [words.rows.code, self ? self.code : siteCode],
  ];
  if (self) items.push([words.rows.inside, path.at(-1)?.name ?? siteName]);
  items.push(
    [words.rows.directlyInside, words.number(tree.children(selected).length)],
    [
      words.rows.inAll,
      words.number(self ? tree.countBelow(self.id) : rows.length),
    ],
  );
  items.push([assetsCopy.inAll, words.number(assetCount)]);
  const full = self ? [siteName, ...path.map((p) => p.name), self.name] : [];

  return (
    <>
      <dl className="rail-rows loc-rail-rows">
        {items.map(([label, value]) => (
          <div key={label} className="rail-row">
            <dt>{label}</dt>
            <dd className={label === words.rows.code ? "loc-code" : undefined}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {full.length > 2 ? (
        <section className="loc-path">
          <h3 className="loc-rail-heading">{words.fullPathHeading}</h3>
          <ol>
            {full.map((name, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: a path's places are positional
                key={i}
                style={{ "--level": i } as CSSProperties}
                aria-current={i === full.length - 1 ? "location" : undefined}
                title={name}
              >
                {name}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
