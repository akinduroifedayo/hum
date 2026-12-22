import type { ReportFilterField } from "@hum/session";
import { useEffect, useMemo, useState } from "react";
import { createAssetTypesApi } from "../../asset-types-api.ts";
import { createAssetsApi } from "../../assets-api.ts";
import { createLocationsApi } from "../../locations-api.ts";
import { createPartsApi } from "../../parts-api.ts";
import { createScheduleApi } from "../../schedule-api.ts";

export interface RecordOption {
  id: string;
  code?: string | null;
  name: string;
}
export type RecordFilterField =
  | Exclude<ReportFilterField, "priority">
  | "asset_type";
export type RecordList =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; options: RecordOption[] };

type Loaded = Promise<RecordOption[] | null>;
type Source = "assets" | "types" | "locations" | "people" | "crews" | "parts";
/** Reads one kind of record; null when Hum couldn't. */
export type RecordLoaders = Record<
  Source | "storerooms",
  (site: string) => Loaded
>;

const sourceOf: Record<RecordFilterField, keyof RecordLoaders> = {
  asset: "assets",
  asset_type: "types",
  location: "locations",
  assignee: "people",
  crew: "crews",
  part: "parts",
  storeroom: "storerooms",
};

const optionOf = ({ id, code, name }: RecordOption): RecordOption => ({
  id,
  code: code ?? null,
  name,
});

export function createRecordLoaders(): RecordLoaders {
  const parts = createPartsApi();
  const schedule = createScheduleApi();
  return {
    async assets(site) {
      const answer = await createAssetsApi().list(site);
      return answer.ok ? answer.value.assets.map(optionOf) : null;
    },
    async types(site) {
      const answer = await createAssetTypesApi().list(site);
      return answer.ok ? answer.value.types.map(optionOf) : null;
    },
    async locations(site) {
      const answer = await createLocationsApi().list(site);
      return answer.ok ? answer.value.locations.map(optionOf) : null;
    },
    async people(site) {
      const answer = await schedule.setup(site);
      return answer.ok ? answer.value.people.map(optionOf) : null;
    },
    async crews(site) {
      const answer = await schedule.setup(site);
      return answer.ok ? answer.value.crews.map(optionOf) : null;
    },
    async parts(site) {
      const answer = await parts.listParts(site);
      return answer.ok ? answer.value.parts.map(optionOf) : null;
    },
    async storerooms(site) {
      const answer = await parts.listStorerooms(site);
      return answer.ok ? answer.value.storerooms.map(optionOf) : null;
    },
  };
}

export interface ReportRecords {
  current: (field: RecordFilterField) => RecordList;
  /** Reads the list once; a failed one is read again. */
  load: (field: RecordFilterField) => void;
  subscribe: (listener: () => void) => () => void;
}

const LOADING: RecordList = { state: "loading" };

export function createReportRecords(
  site: string,
  loaders: RecordLoaders,
): ReportRecords {
  const lists = new Map<keyof RecordLoaders, RecordList>();
  const listeners = new Set<() => void>();
  const set = (source: keyof RecordLoaders, list: RecordList) => {
    lists.set(source, list);
    for (const listener of listeners) listener();
  };
  return {
    current: (field) => lists.get(sourceOf[field]) ?? LOADING,
    load(field) {
      const source = sourceOf[field];
      const known = lists.get(source);
      if (known && known.state !== "failed") return;
      set(source, LOADING);
      void loaders[source](site).then((options) =>
        set(
          source,
          options ? { state: "ready", options } : { state: "failed" },
        ),
      );
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useReportRecords(
  site: string,
  loaders?: RecordLoaders,
): ReportRecords {
  return useMemo(
    () => createReportRecords(site, loaders ?? createRecordLoaders()),
    [site, loaders],
  );
}

export function useRecordList(
  records: ReportRecords,
  field: RecordFilterField,
): RecordList {
  const [list, setList] = useState(() => records.current(field));
  useEffect(() => {
    const read = () => setList(records.current(field));
    const stop = records.subscribe(read);
    records.load(field);
    read();
    return stop;
  }, [records, field]);
  return list;
}
