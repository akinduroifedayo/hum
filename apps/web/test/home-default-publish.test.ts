import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import {
  type HomeDefault,
  type HomeDefaultWidget,
  type HomeLayout,
  homeStartOf,
  type MonitorPin,
  openingBacklogView,
  openingPmComplianceView,
  parseBacklogViewSettings,
  parseHomePin,
  plainHomeDesign,
  type SaveHomeDefault,
  type SiteCrew,
} from "@hum/session";
import ts from "typescript";
import {
  createDefaultAuthor,
  type DefaultAuthor,
  type DefaultAuthorApi,
  type DefaultSource,
  defaultSourceOf,
  MAX_DEFAULT_SUMMARY,
  tiedDefaults,
} from "../src/home/home-default-author.ts";
import { reopensHome } from "../src/home/useHome.ts";
import { choices, deep, unmountAll } from "./drive-component.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { HomeDefaultsEditor } = await import(
  "../src/home/HomeDefaultsPanel.tsx"
);
const { LayoutMenu } = await import("../src/home/HomeBar.tsx");

const uuid = (n: number) =>
  `80000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line3 = uuid(33);

const pm = (name: string): HomeDefaultWidget => ({
  kind: "pm_compliance",
  name,
  size: "medium",
  settings: openingPmComplianceView,
});
const layoutOf = (n: number, over: Partial<HomeDefault> = {}): HomeDefault => ({
  id: uuid(n),
  revision: 1,
  name: `Layout ${n}`,
  summary: "PMs first",
  audience: { level: "site" },
  widgets: [pm("PM compliance")],
  ...over,
});

function server(...start: HomeDefault[]) {
  const kept = new Map(start.map((each) => [each.id, each]));
  const sent: SaveHomeDefault[] = [];
  const refusals: string[] = [];
  const world = { listRefusal: null as string | null };
  const no = (error: string) => ({ ok: false, error: { error } });
  const yes = (value: unknown) => ({ ok: true, value });
  const keep = (id: string, body: SaveHomeDefault) => {
    const now = kept.get(id);
    if (!now && body.revision > 0) return no("not_found");
    if ((now?.revision ?? 0) !== body.revision)
      return no("home_default_changed");
    const next = { id, ...body, revision: body.revision + 1 };
    kept.set(id, next);
    return yes(next);
  };
  const api = {
    list: async () =>
      world.listRefusal ? no(world.listRefusal) : yes([...kept.values()]),
    publish: async (_site: string, id: string, body: SaveHomeDefault) => {
      sent.push(body);
      const refusal = refusals.shift();
      if (refusal === "lost") keep(id, body);
      if (refusal) return no(refusal === "lost" ? "no_connection" : refusal);
      return keep(id, body);
    },
    withdraw: async (_site: string, id: string, revision: number) => {
      const refusal = refusals.shift();
      if (refusal === "lost") kept.delete(id);
      if (refusal) return no(refusal === "lost" ? "no_connection" : refusal);
      if (kept.get(id)?.revision !== revision)
        return no("home_default_changed");
      kept.delete(id);
      return yes(undefined);
    },
  } as unknown as DefaultAuthorApi;
  return { api, kept, sent, refusals, world };
}

async function open(desk: ReturnType<typeof server>) {
  let ids = 100;
  const author = createDefaultAuthor({
    site: "site-1",
    api: desk.api,
    newId: () => {
      ids += 1;
      return uuid(ids);
    },
  });
  await author.load();
  return author;
}

afterEach(unmountAll);

function fill(author: DefaultAuthor) {
  author.open(undefined, "Day shift");
  author.edit({ summary: "PMs first", audience: { level: "site" } });
}

describe("what a layout publishes", () => {
  const viewPin = (n: number, name: string, over: object = {}): MonitorPin => ({
    pin: parseHomePin({
      id: uuid(n),
      kind: "backlog",
      view_id: uuid(50),
      link: "copy",
      state: "available",
      name,
      settings: parseBacklogViewSettings({
        measure: openingBacklogView.measure,
        presentation: openingBacklogView.presentation,
        filters: openingBacklogView.filters,
        sort: openingBacklogView.sort,
        columns: openingBacklogView.columns,
      }),
      ...over,
    }),
    home: { location: line3 },
    backlog: null,
    compliance: null,
  });
  const slot = (n: number, data: MonitorPin | null) => ({
    id: uuid(n),
    slot: {
      value: data && {
        site_id: "site-1",
        as_of: "2026-12-22T15:00:00.000Z",
        filters: openingBacklogView.filters,
        data,
      },
    },
  });
  const layout: HomeLayout = {
    surface: "web",
    layout_id: null,
    revision: 1,
    to_add: [],
    inherited: false,
    has_draft: false,
    placements: [
      { pin_id: uuid(1), size: "small" },
      { pin_id: uuid(2), size: "large" },
    ],
    design: {
      ...plainHomeDesign,
      tabs: [
        { id: uuid(60), name: "First" },
        { id: uuid(61), name: "Second" },
      ],
      sections: [
        { id: uuid(62), tab_id: uuid(61), heading: "More", fold: "closed" },
      ],
      widgets: [
        {
          pin_id: uuid(1),
          title: "Renamed",
          color: "teal",
          section_id: uuid(62),
        },
      ],
    },
  };

  it("takes saved views from every tab, folded sections included, in reading order", () => {
    const { widgets, left, unread } = defaultSourceOf(
      "",
      [slot(1, viewPin(1, "One")), slot(2, viewPin(2, "Two"))],
      layout,
    );
    assert.deepEqual(
      widgets.map(({ name, size }) => [name, size]),
      [
        ["Two", "large"],
        ["Renamed", "small"],
      ],
    );
    assert.deepEqual([left, unread], [0, 0]);
  });

  it("fixes a filter that follows Home at what Home shows now", () => {
    const following = viewPin(1, "One", {
      filters: { location: { from: "home" } },
    });
    const { widgets } = defaultSourceOf("", [slot(1, following)], layout);
    assert.equal(widgets[0]?.settings.filters.location, line3);
  });

  it("counts a widget it can't publish, and one it can't read, apart", () => {
    const removed = viewPin(1, "One", {
      link: "linked",
      state: "source_removed",
    });
    const source = defaultSourceOf(
      "Mine",
      [slot(1, removed), slot(2, null)],
      layout,
    );
    assert.deepEqual(source, { name: "Mine", widgets: [], left: 1, unread: 1 });
  });
});

describe("publishing", () => {
  it("sends nothing until asked, then publishes to the audience chosen", async () => {
    const desk = server();
    const author = await open(desk);
    author.open(undefined, "Day shift");
    author.edit({ summary: "PMs first" });
    assert.equal(await author.publish([pm("PMs")]), null);
    assert.equal(author.current().problem, "audience");
    assert.equal(desk.sent.length, 0);
    author.edit({ audience: { level: "role", role: "Planner" } });
    assert.ok(await author.publish([pm("PMs")]));
    assert.partialDeepStrictEqual(desk.sent[0], {
      revision: 0,
      name: "Day shift",
      audience: { level: "role", role: "Planner" },
    });
    assert.equal(author.current().draft, null);
    assert.equal(author.current().defaults?.length, 1);
  });

  it("names the field to fix before anything is sent", async () => {
    const desk = server();
    const author = await open(desk);
    fill(author);
    author.edit({ name: " " });
    await author.publish([pm("PMs")]);
    assert.equal(author.current().problem, "name");
    author.edit({ name: "Day", summary: "x".repeat(MAX_DEFAULT_SUMMARY + 1) });
    await author.publish([pm("PMs")]);
    assert.equal(author.current().problem, "summary");
    author.edit({ summary: "x".repeat(MAX_DEFAULT_SUMMARY) });
    await author.publish([]);
    assert.equal(author.current().problem, "widgets");
    assert.equal(desk.sent.length, 0);
    assert.ok(await author.publish([pm("PMs")]));
  });

  it("keeps a published layout's widgets unless told to replace them", async () => {
    const desk = server(layoutOf(1));
    const author = await open(desk);
    author.open(layoutOf(1));
    author.edit({ name: "Renamed" });
    const renamed = await author.publish([pm("Other")]);
    assert.partialDeepStrictEqual(renamed, {
      name: "Renamed",
      widgets: [{ name: "PM compliance" }],
    });
    assert.ok(renamed);
    author.open(renamed);
    author.edit({ replace: true });
    assert.partialDeepStrictEqual(await author.publish([pm("Other")]), {
      revision: 3,
      widgets: [{ name: "Other" }],
    });
  });

  it("counts a publication whose answer was lost, without a second one", async () => {
    const desk = server();
    const author = await open(desk);
    fill(author);
    desk.refusals.push("lost");
    assert.equal((await author.publish([pm("PMs")]))?.revision, 1);
    assert.equal(desk.kept.size, 1);
    assert.equal(author.current().problem, null);
  });

  it("goes on from a lost publication edited since, with its audience fixed", async () => {
    const desk = server();
    const author = await open(desk);
    fill(author);
    desk.refusals.push("lost");
    desk.world.listRefusal = "no_connection";
    assert.equal(await author.publish([pm("PMs")]), null);
    assert.equal(author.current().problem, "no_connection");
    desk.world.listRefusal = null;
    author.edit({
      name: "Night shift",
      audience: { level: "role", role: "Planner" },
    });
    assert.equal(await author.publish([pm("PMs")]), null);
    assert.equal(author.current().problem, "landed");
    assert.deepEqual(author.current().draft?.audience, { level: "site" });
    assert.equal((await author.publish([pm("PMs")]))?.name, "Night shift");
    assert.equal(desk.kept.size, 1);
  });

  it("never writes over a change made somewhere else", async () => {
    const desk = server(layoutOf(1, { revision: 2, name: "Theirs" }));
    const author = await open(desk);
    author.open(layoutOf(1));
    author.edit({ name: "Mine" });
    assert.equal(await author.publish([]), null);
    assert.equal(author.current().problem, "changed");
    author.edit({ name: "Mine again" });
    assert.equal(await author.publish([]), null);
    assert.equal(desk.sent.length, 1);
    assert.equal(desk.kept.get(uuid(1))?.name, "Theirs");
  });

  it("tells a layout withdrawn elsewhere from access that ended", async () => {
    const desk = server(layoutOf(1));
    const author = await open(desk);
    author.open(layoutOf(1));
    desk.kept.clear();
    await author.publish([]);
    assert.equal(author.current().problem, "gone");
    assert.equal(author.current().closed, false);

    const other = server(layoutOf(1));
    const ended = await open(other);
    ended.open(layoutOf(1));
    other.refusals.push("role_refused");
    other.world.listRefusal = "role_refused";
    assert.equal(await ended.publish([]), null);
    const { closed, defaults, draft } = ended.current();
    assert.deepEqual([closed, defaults, draft], [true, null, null]);
  });
});

describe("withdrawing", () => {
  it("takes the layout off the site, also when the answer was lost", async () => {
    for (const refusals of [[], ["lost"]]) {
      const desk = server(layoutOf(1), layoutOf(2));
      const author = await open(desk);
      desk.refusals.push(...refusals);
      assert.equal(await author.withdraw(layoutOf(1)), true);
      assert.deepEqual(
        author.current().defaults?.map(({ id }) => id),
        [uuid(2)],
      );
    }
  });

  it("leaves a layout that changed elsewhere, and shows the latest", async () => {
    const desk = server(layoutOf(1));
    const author = await open(desk);
    desk.kept.set(uuid(1), layoutOf(1, { revision: 2, name: "Theirs" }));
    assert.equal(await author.withdraw(layoutOf(1)), false);
    assert.equal(author.current().problem, "withdraw_changed");
    assert.equal(author.current().defaults?.[0]?.name, "Theirs");
  });
});

describe("ties", () => {
  const crew = { level: "team", crew_id: uuid(70) } as const;

  it("names the layouts a person would have to choose between", () => {
    const all = [
      layoutOf(1, { audience: crew }),
      layoutOf(2, { audience: crew }),
      layoutOf(3, { audience: { level: "team", crew_id: uuid(71) } }),
      layoutOf(4),
    ];
    assert.deepEqual(
      tiedDefaults(all, crew, uuid(1)).map(({ id }) => id),
      [uuid(2)],
    );
    assert.deepEqual(tiedDefaults(all, { level: "site" }, uuid(4)), []);
    const start = homeStartOf({
      preference: null,
      hasOwn: false,
      defaults: all.slice(0, 2),
    });
    assert.equal(start.kind, "choose");
  });

  it("opens Home again only for a tie, or for the layout withdrawn", () => {
    const onDefault = { kind: "default", id: uuid(1) } as const;
    assert.equal(reopensHome({ kind: "choose" }, null), true);
    assert.equal(reopensHome(onDefault, uuid(1)), true);
    assert.equal(reopensHome(onDefault, uuid(2)), false);
    assert.equal(reopensHome(onDefault, null), false);
    assert.equal(reopensHome(null, uuid(1)), false);
  });
});

const buttonNamed = (html: string, words: string) =>
  html
    .match(/<button[^>]*>.*?<\/button>/gs)
    ?.find((button) => button.replace(/<[^>]*>/g, "").trim() === words) ?? "";
const isOff = (button: string) => /<button[^>]* disabled=""/.test(button);

describe("the panel", () => {
  const crews: SiteCrew[] = [
    {
      id: uuid(70),
      site_id: "site-1",
      name: "Fixture crew",
      shift_id: null,
      member_ids: [],
      archived_at: null,
      version: 1,
    },
  ];
  const source: DefaultSource = {
    name: "Mine",
    widgets: [pm("PMs")],
    left: 0,
    unread: 0,
  };
  const given = (author: DefaultAuthor) => ({
    author,
    now: author.current(),
    source,
    crews,
    online: true,
    onChanged: () => {},
    onClose: () => {},
  });
  const draw = (author: DefaultAuthor, over: object = {}) =>
    renderToStaticMarkup(
      createElement(HomeDefaultsEditor, { ...given(author), ...over }),
    );

  it("lists each layout with who gets it, and marks a tie", async () => {
    const audience = { level: "team", crew_id: uuid(70) } as const;
    const author = await open(
      server(layoutOf(1, { audience }), layoutOf(2, { audience })),
    );
    const html = draw(author);
    assert.match(html, /Layout 1.*Crew: Fixture crew.*PMs first/s);
    assert.match(html, /Shares its audience with Layout 2/);
    assert.match(html, /aria-label="Withdraw Layout 1"/);
    assert.doesNotMatch(draw(author, { crews: null }), /no longer listed/);
  });

  it("offers site, roles and crews, and warns of a tie before publishing", async () => {
    const author = await open(server(layoutOf(1)));
    fill(author);
    const html = draw(author);
    assert.match(html, /Everyone at this site/);
    const offered = choices(
      deep(HomeDefaultsEditor, given(author)),
      "Who gets it",
    ).map(({ words }) => words);
    assert.ok(offered.includes("Everyone at this site"), offered.join());
    assert.ok(offered.includes("Role: Planner"), offered.join());
    assert.ok(offered.includes("Crew: Fixture crew"), offered.join());
    assert.ok(!offered.includes("Role: Requester"), offered.join());
    assert.match(html, /Shares its audience with Layout 1/);
    assert.equal(isOff(buttonNamed(html, "Publish")), false);
  });

  it("holds Publish while offline, unread or with nothing to publish", async () => {
    const author = await open(server());
    fill(author);
    for (const over of [
      { online: false },
      { source: null },
      { source: { ...source, widgets: [] } },
      { source: { ...source, unread: 1 } },
    ])
      assert.ok(isOff(buttonNamed(draw(author, over), "Publish")));
  });

  it("can rename a published layout with none of the person's own open", async () => {
    const author = await open(server(layoutOf(1)));
    author.open(layoutOf(1));
    const html = draw(author, { source: null });
    assert.equal(isOff(buttonNamed(html, "Publish")), false);
    assert.doesNotMatch(html, /<select/);
  });

  it("shows no layouts once access ends", async () => {
    const desk = server(layoutOf(1));
    desk.world.listRefusal = "role_refused";
    const html = draw(await open(desk));
    assert.match(html, /You can no longer publish layouts at this site/);
    assert.doesNotMatch(html, /Layout 1/);
    assert.equal(buttonNamed(html, "Publish this layout"), "");
  });
});

describe("the way in", () => {
  const menu = (onPublish?: () => void) =>
    renderToStaticMarkup(
      createElement(LayoutMenu, {
        layouts: {
          opened: {
            start: { start: { kind: "role" }, defaults: [], has_own: false },
            names: { layouts: [], starting: null, phone_starting: null },
          },
          shown: {
            kind: "own",
            view: { layout_id: null, tab_id: null, folded: {} },
          },
        },
        online: true,
        onSay: () => {},
        onPublish,
      }),
    );

  it("is in the layout menu only when Home gives it", () => {
    const given = menu(() => {});
    assert.ok(buttonNamed(given, "Published layouts"));
    assert.equal(buttonNamed(menu(), "Published layouts"), "");
  });

  it("is given only to someone who may edit the site", () => {
    const page = readFileSync(new URL("home/HomePage.tsx", src), "utf8");
    assert.match(page, /const mayPublish = mayHere\(session, "editSites"\);/);
    assert.match(page, /onPublish=\{\s*mayPublish && !presenting/);
    assert.match(page, /\{publishing && mayPublish \? \(\s*<HomeDefaultsPanel/);
  });
});
