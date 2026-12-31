import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import { assetCopy } from "../src/assets/copy.ts";
import { locations, rowPill } from "../src/locations/copy.ts";
import { screenMargin } from "../src/shell/layout.ts";
import {
  recordBarControls,
  recordBarFit,
} from "../src/work-orders/record-view.ts";
import { type Look, type Part, platforms, styleOf } from "./draw-part.ts";
import { asset, does, shows } from "./phone-assets-scene.ts";
import { at, NOW, placeRecord, TZ } from "./phone-record-scene.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How an asset's page behaves on phones (#1354): DESIGN.md "Records › Phones"
// and "Asset and meters".

mock.timers.enable({ apis: ["Date"], now: NOW });

const none = () => {};
const press = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Press");
const button = (drawn: Drawn, label: string): Part => {
  const found = press(drawn).find((p) => p.props.label === label);
  assert.ok(found, `no ${label} in ${does(drawn).join(" | ")}`);
  return found;
};
const tap = (drawn: Drawn, label: string) =>
  (button(drawn, label).props.onPress as () => void)();
const partOf = (drawn: Drawn, name: string) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );

describe("the top of an asset's page (#1354)", () => {
  const type = { id: "t1", name: "Tank", drawing: null };
  const path = {
    short: "Wash line",
    full: "Lakeside Plant › Packing hall › Wash line",
  };
  const head = (
    props: Record<string, unknown> = {},
    look: Look = {},
    lost: () => boolean = () => false,
  ) => {
    const show = placeRecord(
      "assets/AssetHead.tsx",
      "AssetHead",
      {
        ...look,
        more: ["work-orders/RecordTop.tsx", "work-orders/RecordBar.tsx"],
      },
      {
        screenMargin,
        unbroken: (text: string) => text,
        LargeTitle: (p: { text: string }) =>
          h("HumText", { type: "body", children: p.text }),
        AssetPicture: function AssetPicture(p: {
          onStatus: (status: string) => void;
        }) {
          if (lost()) p.onStatus("failed");
          return h("View", { style: { width: 72, height: 72 } });
        },
      },
    );
    return () =>
      show({
        asset: asset({ asset_type_id: "t1" }),
        type,
        path,
        codeHere: false,
        onPhoto: null,
        onMessage: none,
        ...props,
      });
  };

  for (const platform of platforms)
    it(`${platform}: the name, how it is, then what it is and where`, () => {
      const drawn = head(
        {
          asset: asset({
            asset_type_id: "t1",
            state: "out_of_service",
            criticality: {
              safety: 5,
              production: 5,
              quality: 5,
              repairCost: 5,
            },
            downtime: { restarted_at: null },
          } as never),
          onPhoto: none,
        },
        { platform },
      )();
      assert.deepEqual(shows(drawn), [
        "Wash tank",
        "Out of service",
        "Stopped",
        "Crit A",
        "Tank",
        "Wash line",
        assetCopy.chooseMainPhoto,
      ]);
      assert.deepEqual(does(drawn), ["Wash line", assetCopy.chooseMainPhoto]);
    });

  it("has no Stopped once the machine runs again", () => {
    const drawn = head({
      asset: asset({ downtime: { restarted_at: at(18) } } as never),
    })();
    assert.ok(!shows(drawn).includes("Stopped"));
  });

  it("shows the ID over the name only where the bar can't hold it", () => {
    assert.equal(shows(head({ codeHere: true })())[0], "AST-0001");
    assert.ok(!shows(head()()).includes("AST-0001"));
    const waiting = head({ codeHere: true, asset: asset({ code: null }) })();
    assert.equal(shows(waiting)[0], locations.codeLater);
  });

  it("says what waits on the phone, and why when it was refused", () => {
    const said: string[] = [];
    const show = (sync: string) =>
      head({
        asset: asset({ sync } as never),
        onMessage: (text: string) => said.push(text),
      })();
    assert.ok(shows(show("queued")).includes(rowPill.queued));
    assert.ok(!does(show("queued")).some((d) => d.startsWith(rowPill.queued)));
    const refused = show("needs_review");
    const pill = press(refused).find((p) =>
      String(p.props.label).startsWith(rowPill.needs_review),
    );
    assert.ok(pill);
    (pill.props.onPress as () => void)();
    assert.equal(said.length, 1);
    assert.ok(said[0]);
  });

  it("opens the whole place path and closes it again", () => {
    const show = head();
    assert.equal(button(show(), path.short).props.hint, locations.showPath);
    tap(show(), path.short);
    const open = button(show(), path.full);
    assert.deepEqual(open.props.state, { expanded: true });
    assert.equal(open.props.hint, locations.hidePath);
    const words = show().parts.find(
      (p) => p.type === "HumText" && p.props.children === path.full,
    );
    assert.equal(words?.props.lines, undefined);
    tap(show(), path.full);
    assert.ok(shows(show()).includes(path.short));
  });

  it("opens the picture, and quiets a retired machine's", () => {
    const picture = (state: string) =>
      partOf(
        head({ asset: asset({ asset_type_id: "t1", state } as never) })(),
        "AssetPicture",
      )[0]?.props;
    assert.equal(picture("in_service")?.openable, true);
    assert.equal(picture("in_service")?.muted, false);
    assert.equal(picture("retired")?.muted, true);
  });

  it("keeps the picture for a machine that has one to show", () => {
    const pictures = (props: Record<string, unknown>) =>
      partOf(head(props)(), "AssetPicture").length;
    assert.equal(pictures({}), 1);
    const photo = asset({ main_photo: { id: "p1" } } as never);
    assert.equal(pictures({ asset: photo, type: null }), 1);
    assert.equal(pictures({ asset: asset(), type: null }), 0);
  });

  it("holds the words to the card's width under a picture at large text", () => {
    const words = (fontScale: number) =>
      styleOf(
        head({}, { fontScale })().parts.find((p) =>
          [p.props.children]
            .flat(3)
            .some(
              (c) =>
                (c as { type?: { name?: string } } | null)?.type?.name ===
                "PlacePath",
            ),
        ),
      ).alignSelf;
    assert.equal(words(3), "stretch");
    assert.equal(words(1), undefined);
  });

  it("names a type the phone doesn't know, and draws no empty panel", () => {
    const unknown = head({ type: null })();
    assert.ok(shows(unknown).includes(assetCopy.unknownType));
    const bare = head({ asset: asset(), type: null, path: null })();
    assert.equal(partOf(bare, "PicturePanel").length, 0);
    assert.deepEqual(shows(bare).slice(0, 2), ["Wash tank", "In service"]);
  });

  it("offers a photo that didn't load once more", () => {
    let lost = true;
    const show = head(
      { asset: asset({ main_photo: { id: "p1" } } as never) },
      {},
      () => lost,
    );
    show();
    const again = `${assetCopy.photoFailed}. ${assetCopy.photoRetry}`;
    const [before] = partOf(show(), "AssetPicture");
    assert.equal(before?.props.attempt, 0);
    lost = false;
    tap(show(), again);
    const [after] = partOf(show(), "AssetPicture");
    assert.equal(after?.props.attempt, 1);
  });

  it("lets only someone who may choose the main photo do so", () => {
    let chosen = 0;
    const onPhoto = () => {
      chosen++;
    };
    const photo = asset({ main_photo: { id: "p1" } } as never);
    tap(head({ onPhoto })(), assetCopy.chooseMainPhoto);
    tap(head({ onPhoto, asset: photo })(), assetCopy.changeMainPhoto);
    assert.equal(chosen, 2);
    assert.deepEqual(does(head({ asset: photo })()), ["Wash line"]);
  });
});

describe("the bar of an asset's page (#1354)", () => {
  const bar = (props: Record<string, unknown> = {}, look: Look = {}) => {
    const { platform = "ios", fontScale = 1 } = look;
    const code = "AST-0001";
    const fit = recordBarFit({
      platform,
      fontScale,
      width: 390,
      code,
      pill: null,
      ask: true,
      sections: props.onSections !== null,
      more: props.onMore !== null,
    });
    return placeRecord("work-orders/RecordBar.tsx", "RecordBar", look, {
      recordBarControls,
    })({
      code,
      fit,
      back: { label: "Wash line", onPress: none },
      ask: h("Press", { label: "Ask Hum", onPress: none }),
      onSections: none,
      onMore: none,
      moreLabel: assetCopy.actions,
      ...props,
    });
  };
  const go = t("mobile.assetSections.go");

  for (const platform of platforms)
    it(`${platform}: Back, the ID, Ask Hum, the sections, then More`, () => {
      const drawn = bar({}, { platform });
      assert.ok(shows(drawn).includes("AST-0001"));
      const at = (label: string) => {
        const found = press(drawn).find((p) =>
          String(p.props.label).includes(label),
        );
        assert.ok(found, `no ${label} in ${does(drawn).join(" | ")}`);
        return frame(found.node).x;
      };
      const order = ["Wash line", "Ask Hum", go, assetCopy.actions].map(at);
      assert.deepEqual(
        order,
        [...order].sort((a, b) => a - b),
      );
    });

  it("has no way to the sections where the page has none", () => {
    assert.ok(!does(bar({ onSections: null })).includes(go));
  });

  it("has no More for someone who can change nothing", () => {
    assert.ok(!does(bar({ onMore: null })).includes(assetCopy.actions));
  });

  it("gives the ID the room the sections button leaves", () => {
    const holds = (sections: boolean, width: number) =>
      recordBarFit({
        platform: "android",
        fontScale: 1,
        width,
        code: "AST-0001",
        pill: null,
        ask: true,
        sections,
        more: true,
      }).id === "bar";
    const narrowest = (sections: boolean) => {
      let width = 200;
      while (!holds(sections, width)) width++;
      return width;
    };
    assert.equal(
      narrowest(true) - narrowest(false),
      recordBarControls.sections,
    );
  });
});

describe("recording when a machine stopped and ran again (#1354)", () => {
  const say = t as (key: string, given?: Record<string, string>) => string;
  const words = (key: string, given?: Record<string, string>) =>
    say(`mobile.assets.DowntimePanel.DowntimeForm.${key}`, given);
  const stopped = {
    id: "dt1",
    site_id: "s1",
    asset_id: "a1",
    work_order_id: "w1",
    stopped_at: "2026-12-19T09:41:27.350Z",
    restarted_at: null,
    version: 2,
  };
  const form = (mode: string, interval: object | null = stopped) => {
    const sent: unknown[] = [];
    let closed = 0;
    const show = placeRecord("assets/DowntimePanel.tsx", "DowntimeForm");
    return {
      sent,
      closed: () => closed,
      show: () =>
        show({
          mode,
          asset: { id: "a1", name: "Wash tank" },
          interval,
          orderId: "w1",
          timeZone: TZ,
          actions: {
            record: (what: unknown) => sent.push(what),
            change: (id: string, what: unknown) => sent.push([id, what]),
          },
          onClose: () => {
            closed++;
          },
        }),
    };
  };
  const write = (drawn: Drawn, label: string, text: string) => {
    const box = partOf(drawn, "TextInput").find(
      (p) => p.props.accessibilityLabel === label,
    );
    assert.ok(box, `no box ${label}`);
    (box.props.onChangeText as (text: string) => void)(text);
  };
  const save = words("label.2");
  const now = (drawn: Drawn) =>
    does(drawn).find((d) =>
      d.startsWith(words("label", { siteClock: "" }).trim().slice(0, 10)),
    ) as string;

  it("sends the moment itself, not the minute the box shows", () => {
    const stop = form("stop", null);
    tap(stop.show(), save);
    assert.deepEqual(stop.sent, [
      {
        asset_id: "a1",
        work_order_id: "w1",
        stopped_at: new Date(NOW).toISOString(),
        restarted_at: null,
        planned: "unknown",
        start_uncertain: false,
      },
    ]);
    const restart = form("restart");
    // The box holds minutes; what is sent keeps the seconds.
    const later = NOW + 27_350;
    mock.timers.setTime(later);
    tap(restart.show(), now(restart.show()));
    tap(restart.show(), save);
    mock.timers.setTime(NOW);
    assert.deepEqual(restart.sent, [
      [
        "dt1",
        {
          kind: "downtime_restart",
          restarted_at: new Date(later).toISOString(),
        },
      ],
    ]);
    assert.equal(restart.closed(), 1);
  });

  it("takes the time a person writes over the one it filled in", () => {
    const { show, sent } = form("restart");
    tap(show(), now(show()));
    write(show(), say("mobile.stops.restartClock"), "06:15");
    tap(show(), save);
    assert.deepEqual(sent, [
      [
        "dt1",
        { kind: "downtime_restart", restarted_at: "2026-12-20T12:15:00.000Z" },
      ],
    ]);
  });

  it("keeps the recorded stop out of reach when only the restart is asked", () => {
    const { show } = form("restart");
    assert.deepEqual(
      partOf(show(), "TextInput").map((p) => p.props.accessibilityLabel),
      [say("mobile.stops.restartClock")],
    );
    assert.ok(shows(show()).includes("Sat 19 Dec, 03:41"));
  });

  it("sends nothing without a restart time, or a correction without a reason", () => {
    const restart = form("restart");
    tap(restart.show(), save);
    assert.ok(shows(restart.show()).includes(words("save")));
    const correct = form("correct");
    tap(correct.show(), save);
    assert.ok(shows(correct.show()).includes(words("save.2")));
    assert.deepEqual([...restart.sent, ...correct.sent], []);
    assert.equal(restart.closed() + correct.closed(), 0);
    write(correct.show(), words("5"), "Wrong day");
    tap(correct.show(), save);
    assert.deepEqual(correct.sent, [
      [
        "dt1",
        {
          kind: "downtime_correct",
          from_version: 2,
          stopped_at: stopped.stopped_at,
          restarted_at: null,
          planned: "unknown",
          start_uncertain: false,
          reason: "Wrong day",
        },
      ],
    ]);
  });

  it("goes back to the top, where it says what is missing", () => {
    for (const mode of ["restart", "correct"]) {
      const { show } = form(mode);
      const [sheet] = partOf(show(), "FormSheet");
      assert.ok(sheet);
      const went: unknown[] = [];
      (sheet.props.scroll as { current: unknown }).current = {
        scrollTo: (to: { y: number }) => went.push(to.y),
      };
      tap(show(), save);
      assert.deepEqual(went, [0], mode);
      const body = show().parts.find((p) => p.props.ref === sheet.props.scroll);
      assert.ok(body, "it is the sheet's own scroll");
    }
  });
});

describe("a machine's stops, on its page and a work order (#1354)", () => {
  const say = t as (key: string) => string;
  const words = (key: string) =>
    say(`mobile.assets.DowntimePanel.AssetDowntimePanel.${key}`);
  const recordStop = words("label.3");
  const correct = words("label.4");
  const open = {
    id: "dt1",
    site_id: "s1",
    asset_id: "a1",
    work_order_id: "w1",
    stopped_at: at(18),
    restarted_at: null,
    version: 2,
  };
  const panel = (props: Record<string, unknown>) =>
    placeRecord(
      "assets/DowntimePanel.tsx",
      "AssetDowntimePanel",
    )({
      asset: { id: "a1", name: "Wash tank" },
      interval: null,
      timeZone: TZ,
      orderId: "w1",
      mayRecord: true,
      mayCorrect: true,
      actions: { record: none, change: none },
      onOpenOrder: none,
      ...props,
    });

  it("hears that it hasn't restarted, where a dash is shown", () => {
    const drawn = panel({ interval: open });
    const line = drawn.parts.find(
      (p) => p.type === "HumText" && p.props.accessibilityLabel,
    );
    assert.ok(line);
    assert.match(String(line.props.accessibilityLabel), /not yet/);
    const shown = shows(drawn).find((said) => said.includes("–"));
    assert.ok(shown, shows(drawn).join(" | "));
    assert.doesNotMatch(shown, /not yet/);
  });

  for (const platform of ["ios", "android"] as const)
    it(`${platform}: stands in the one card of its work order`, () => {
      const drawn = placeRecord(
        "work-orders/WorkOrdersScreen.tsx",
        "PhoneWorkOrderDowntime",
        { platform, more: ["assets/DowntimePanel.tsx"] },
        { mayRecordDowntimeOn: () => true },
      )({
        data: {
          roles: [],
          personId: "p1",
          schedule: { crews: [] },
          timeZone: TZ,
          may: () => true,
          downtime: { record: none, change: none },
        },
        asset: { id: "a1", name: "Wash tank", downtime: open },
        order: { id: "w1" },
        onOpenOrder: none,
      });
      assert.ok(does(drawn).includes(words("label.2")));
      const [card, ...more] = partOf(drawn, "Panel");
      assert.ok(card);
      assert.equal(more.length, 0);
      // The work order's page already keeps the side margin.
      assert.equal(frame(card.node).x, 0);
    });

  it("records a stop only on a work order", () => {
    assert.ok(does(panel({})).includes(recordStop));
    assert.ok(!does(panel({ orderId: undefined })).includes(recordStop));
  });

  it("is restarted on the work order it was stopped on, and leads there from another", () => {
    const [restart, toOrder] = [words("label.2"), words("label")];
    const here = does(panel({ interval: open }));
    assert.ok(here.includes(restart));
    assert.ok(!here.includes(toOrder));
    for (const orderId of ["w2", undefined]) {
      const opened: string[] = [];
      const drawn = panel({
        interval: open,
        orderId,
        onOpenOrder: (id: string) => opened.push(id),
      });
      assert.ok(!does(drawn).includes(restart), `on ${orderId}`);
      tap(drawn, toOrder);
      assert.deepEqual(opened, ["w1"]);
    }
  });

  it("corrects a stop once it has reached the server", () => {
    assert.ok(does(panel({ interval: open })).includes(correct));
    const waiting = { ...open, version: 0 };
    assert.ok(!does(panel({ interval: waiting })).includes(correct));
  });
});

describe("a nameplate value to check (#1354)", () => {
  it("is in the text font, beside its mark", () => {
    const drawn = placeRecord(
      "assets/AssetDetails.tsx",
      "AssetDetails",
    )({
      asset: asset({ make: "Halden" }),
      mark: (field: string) =>
        field === "make" ? h("View", { testID: "mark" }) : null,
    });
    assert.equal(
      drawn.parts.filter((p) => p.props.testID === "mark").length,
      1,
    );
    const value = drawn.parts.find(
      (p) => p.type === "HumText" && p.props.children === "Halden",
    );
    assert.ok(value);
    assert.ok(!value.props.mono);
  });

  it("is in the code font when it is a serial number, checked or not", () => {
    // Large text puts the value under its name.
    for (const fontScale of [1, 2])
      for (const checked of [false, true]) {
        const drawn = placeRecord("assets/AssetDetails.tsx", "AssetDetails", {
          fontScale,
        })({
          asset: asset({ make: "Halden", serial_number: "HX-0O1I" }),
          mark: (field: string) =>
            checked && field === "serial_number" ? h("View", {}) : null,
        });
        const font = (text: string) => {
          const value = drawn.parts.find(
            (p) => p.type === "HumText" && p.props.children === text,
          );
          assert.ok(value, text);
          return Boolean(value.props.mono);
        };
        assert.equal(font("HX-0O1I"), true);
        assert.equal(font("Halden"), false);
      }
  });
});

describe("a group that folds, on phones (#1354)", () => {
  const card = "card";
  const group = (props: Record<string, unknown>, look: Look) =>
    placeRecord(
      "asset-types/ui.tsx",
      "Section",
      look,
    )({
      foldable: true,
      title: "Work history",
      count: 1240,
      children: h("View", { testID: card, style: { height: 40 } }),
      ...props,
    });

  for (const platform of platforms)
    for (const flush of [false, true])
      it(`${platform}: its name starts where its card does${flush ? ", flush" : ""}`, () => {
        const drawn = group({ flush }, { platform });
        const name = drawn.parts.find((p) => p.type === "HumText");
        assert.equal(shows(drawn)[0], "Work history · 1,240");
        assert.equal(name?.props.accessibilityRole, "header");
        const inside = drawn.parts.find((p) => p.props.testID === card);
        assert.ok(name && inside);
        const panel = partOf(drawn, "Panel")[0];
        assert.ok(panel);
        assert.equal(frame(name.node).x, frame(panel.node).x);
      });

  it("folds and says so", () => {
    const show = placeRecord("asset-types/ui.tsx", "Section");
    const drawn = () =>
      show({ foldable: true, title: "Parts", children: h("View", {}) });
    assert.deepEqual(button(drawn(), "Parts").props.state, { expanded: true });
    tap(drawn(), "Parts");
    assert.deepEqual(button(drawn(), "Parts").props.state, { expanded: false });
  });
});
