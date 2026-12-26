import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setImmediate as settled } from "node:timers/promises";
import type { SiteRequest, TriageDecision } from "@hum/session";
import type { ReactElement } from "react";
import type { TriageApi } from "../src/triage-api.ts";
import { asksNobody } from "./approval-asker.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";

// Where the keyboard goes when a form it was in leaves (#1358): on to the next
// request after a decision, and back to the send button after one that failed.

const { renderToStaticMarkup } = await import("react-dom/server");
const { TriagePage } = await import("../src/requests/TriagePage.tsx");

const waiting = (id: string, minute: number): SiteRequest => ({
  id,
  site_id: "s1",
  asset_id: null,
  location_id: "l1",
  description: `Request ${id}`,
  state: "sent",
  work_order_id: null,
  reject_reason: null,
  decided_at: null,
  decided_by: null,
  decided_by_name: null,
  created_at: `2026-12-21T14:${minute}:00.000Z`,
  created_by: null,
  photos: [],
});
const approve: TriageDecision = {
  kind: "approve",
  work_order_id: "w1",
  title: "Repair dock leveler",
  work_type: "corrective",
  urgency: "normal",
};

/** Whether this markup holds `selector`: classes, tags and attributes, nested. */
function holds(html: string, selector: string): boolean {
  let from = 0;
  for (const part of selector.split(" ")) {
    const [, tag = "", name, attribute] =
      /^(\w*)(?:\.([\w-]+))?(?:\[(.+)\])?$/.exec(part) ?? [];
    const at = html
      .slice(from)
      .search(
        new RegExp(
          `<${tag || "\\w+"}\\b(?=[^>]*${name ? `class="[^"]*\\b${name}\\b` : ""})(?=[^>]*${attribute ?? ""})`,
        ),
      );
    if (at < 0) return false;
    from += at + 1;
  }
  return true;
}

const kept = new Map<string, PropertyDescriptor | undefined>();
const setGlobal = (name: string, value: unknown) => {
  kept.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, value });
};

describe("focus after a decision on a request (#1358)", () => {
  beforeEach(() => {
    // The form that held focus is gone or switched off, so the page has it.
    const body = {};
    setGlobal("document", {
      body,
      activeElement: body,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    setGlobal("HTMLButtonElement", class {});
  });
  afterEach(() => {
    unmountAll();
    for (const [name, was] of kept)
      if (was) Object.defineProperty(globalThis, name, was);
      else Reflect.deleteProperty(globalThis, name);
    kept.clear();
  });

  async function decide(
    requests: SiteRequest[],
    answer: "saved" | "failed",
    compact = false,
  ) {
    const focused: string[] = [];
    const api: TriageApi = {
      list: async () => ({ ok: true, value: requests }),
      decide: async (id) => {
        const request = requests.find((r) => r.id === id);
        assert.ok(request);
        return answer === "saved"
          ? {
              ok: true,
              value: {
                request: { ...request, state: "rejected" },
                work_order: null,
              },
            }
          : { ok: false, error: { error: "no_connection" } };
      },
    };
    let tree: unknown;
    const found = (selector: string, html: string) =>
      holds(html, selector)
        ? {
            focus: () => focused.push(selector),
            scrollIntoView: () => {},
            querySelector: (inner: string) =>
              found(`${selector} ${inner}`, html),
          }
        : null;
    const drawnAs = (name: string) =>
      elements(tree)
        .filter((element) => nameOf(element) === name)
        .map((element) => renderToStaticMarkup(element as ReactElement))
        .join("");
    const page = mount(
      TriagePage as Drawn["type"],
      {
        board: "requests",
        asker: asksNobody,
        api,
        siteId: "s1",
        siteName: "Dallas Plant 02",
        timeZone: "America/Chicago",
        orders: [],
        setting: null,
        assets: [],
        places: [{ id: "l1", name: "Dock 3", path: null }],
        online: true,
        layout: compact ? "compact" : "wide",
        narrow: compact,
        filterRef: { current: null },
        drawer: { open: false, onOpen: () => {}, onClose: () => {} },
        notify: () => {},
        onDecided: () => {},
        onOpenOrder: () => {},
      },
      (element) => {
        const of = (name: string) => (selector: string) =>
          found(selector, drawnAs(name));
        if (element.type === "main")
          return {
            focus: () => focused.push("the page"),
            querySelector: of("RequestSheet"),
          };
        return { focus: () => {}, querySelector: of("RequestCard") };
      },
    );
    const draw = () => {
      tree = page.tree();
    };
    draw();
    await settled();
    draw();
    one(tree, "RequestSheet").props.onPanel("approve");
    draw();
    draw();
    focused.length = 0;
    one(tree, "RequestSheet").props.onDecide(approve);
    await settled();
    draw();
    return focused;
  }

  it("goes to the next request in the list", async () => {
    assert.deepEqual(
      await decide([waiting("r1", 12), waiting("r2", 20)], "saved"),
      ['[data-request="r2"]'],
    );
  });

  it("goes to the page when no request is left, or the list is in its drawer", async () => {
    assert.deepEqual(await decide([waiting("r1", 12)], "saved"), ["the page"]);
    assert.deepEqual(
      await decide([waiting("r1", 12), waiting("r2", 20)], "saved", true),
      ["the page"],
    );
  });

  it("goes back to the send button when the decision wasn't saved", async () => {
    assert.deepEqual(await decide([waiting("r1", 12)], "failed"), [
      '.triage-panel [type="submit"]',
    ]);
  });
});
