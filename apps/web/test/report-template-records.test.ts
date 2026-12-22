import assert from "node:assert/strict";
import { it } from "node:test";
import {
  filterReportChart,
  newReportChart,
  reportFromTemplate,
  reportRecordFilters,
  reportTemplateOf,
} from "@hum/session";
import {
  createRecordLoaders,
  createReportRecords,
  type RecordOption,
} from "../src/reports/builder/report-records.ts";
import {
  templateRecordChoices,
  templateRecordKey,
} from "../src/reports/library/template-records.ts";

const original = "00000000-0000-4000-8000-000000000001";
const local = "00000000-0000-4000-8000-000000000002";
const asset = (id: string): RecordOption => ({ id, name: `Asset ${id}` });

it("starts a portable template with a permitted local replacement and only clears an explicit All", async () => {
  const newId = () => crypto.randomUUID();
  const template = reportTemplateOf(
    {
      charts: [
        filterReportChart(newReportChart(newId(), "downtime"), {
          asset: original,
        }),
        filterReportChart(newReportChart(newId(), "downtime"), {
          asset: original,
        }),
      ],
    },
    newId,
  );
  assert.ok(!JSON.stringify(template).includes(original));
  const [first, second] = template.choose;
  assert.ok(first && second);
  const records = createReportRecords("destination", {
    ...createRecordLoaders(),
    async assets(site) {
      assert.equal(site, "destination");
      return [asset(local)];
    },
  });
  records.load("asset");
  await Promise.resolve();

  const firstKey = templateRecordKey(first);
  const secondKey = templateRecordKey(second);
  assert.equal(
    templateRecordChoices(template.choose, { [firstKey]: local }, records),
    null,
  );
  assert.equal(
    templateRecordChoices(
      template.choose,
      { [firstKey]: original, [secondKey]: null },
      records,
    ),
    null,
  );
  const picked = { [firstKey]: local, [secondKey]: null };
  assert.equal(templateRecordChoices(template.choose, picked, null), null);
  const choices = templateRecordChoices(template.choose, picked, records);
  assert.ok(choices);
  const result = reportFromTemplate(template, choices, newId);
  assert.ok("definition" in result);
  assert.deepEqual(result.definition.charts.map(reportRecordFilters), [
    [{ field: "asset", id: local }],
    [],
  ]);
});

it("keeps a late source-site response out of the destination picker and allows retry", async () => {
  let finishSource!: (records: RecordOption[]) => void;
  const from = new Promise<RecordOption[]>((resolve) => {
    finishSource = resolve;
  });
  let requests = 0;
  const loaders = {
    ...createRecordLoaders(),
    async assets(site: string) {
      if (site === "source") return from;
      assert.equal(site, "destination");
      return ++requests === 1 ? null : [];
    },
  };
  const source = createReportRecords("source", loaders);
  const destination = createReportRecords("destination", loaders);
  const wanted = [{ chart: "chart", field: "asset" }] as const;
  const key = templateRecordKey(wanted[0]);
  source.load("asset");
  destination.load("asset");
  assert.equal(
    templateRecordChoices(wanted, { [key]: null }, destination),
    null,
  );
  finishSource([asset(original)]);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(source.current("asset"), {
    state: "ready",
    options: [asset(original)],
  });
  assert.deepEqual(destination.current("asset"), { state: "failed" });
  assert.equal(
    templateRecordChoices(wanted, { [key]: null }, destination),
    null,
  );

  destination.load("asset");
  await Promise.resolve();
  assert.equal(
    templateRecordChoices(wanted, { [key]: original }, destination),
    null,
  );
  assert.equal(templateRecordChoices(wanted, {}, destination), null);
  assert.deepEqual(
    templateRecordChoices(wanted, { [key]: null }, destination),
    [{ ...wanted[0], id: null }],
  );
});
