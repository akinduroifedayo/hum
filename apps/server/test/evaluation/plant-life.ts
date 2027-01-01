import { plannedChoices } from "@hum/session";
import { type ProfileName, profiles } from "./profiles.ts";
import type { SeededJob, SeededPart } from "./seed.ts";
import { EVALUATION_NOW, idOf, type SiteKey } from "./world.ts";

/**
 * Ordinary records around the planted ones: numbered machines, old jobs, stops
 * and stock, the same for the same profile. Each name carries a number from
 * 100 up, which no planted record uses, and nothing here touches one.
 */
const DAY = 86_400_000;
const HOUR = 3_600_000;

/** The same numbers every time (mulberry32). */
function dice(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * below);
  };
}

const words = {
  quillhaven: {
    places: ["filling-hall", "kettle-room", "packing-hall", "boiler-house"],
    machines: ["Pump", "Gearmotor", "Conveyor", "Mixer", "Valve", "Blower"],
    faults: [
      ["Noisy in service", "Dry bearing", "Greased the bearing"],
      ["Leaking at the flange", "Perished gasket", "Changed the gasket"],
      ["Tripping on start", "Loose terminal", "Tightened the terminal"],
      ["Running hot", "Blocked cooling fins", "Cleaned the fins"],
      ["Slipping under load", "Stretched belt", "Changed the belt"],
    ],
    part: "Spare",
  },
  solvarena: {
    places: ["envasado", "calderas", "almacen"],
    machines: ["Bomba", "Motorreductor", "Cinta", "Agitador", "Válvula"],
    faults: [
      ["Ruido en marcha", "Rodamiento seco", "Se engrasó el rodamiento"],
      ["Fuga en la brida", "Junta deteriorada", "Se cambió la junta"],
      ["Salta al arrancar", "Borne flojo", "Se apretó el borne"],
      ["Se calienta", "Aletas obstruidas", "Se limpiaron las aletas"],
    ],
    part: "Repuesto",
  },
} as const;

/** Starter asset type keys, in the order of `machines`. */
const TYPES = ["02", "03", "04", "17", "07", "06"];

export function plantLife(
  profile: ProfileName,
  types: ReadonlyMap<string, string>,
) {
  const size = profiles[profile];
  const roll = dice(1808);
  const pick = <T>(from: readonly T[]): T => from[roll(from.length)] as T;
  const siteFor = (n: number): SiteKey =>
    n % 3 === 2 ? "solvarena" : "quillhaven";

  const assets = Array.from({ length: size.assets }, (_, n) => {
    const site = siteFor(n);
    const { places, machines } = words[site];
    const kind = roll(machines.length);
    return {
      site,
      id: idOf(`plain-asset-${n}`),
      name: `${machines[kind]} ${100 + n}`,
      location_id: idOf(pick<string>(places)),
      // Some nameplates were never read, and some machines never typed.
      asset_type_id:
        roll(5) === 0 ? null : (types.get(TYPES[kind] ?? "") ?? null),
      serial_number: roll(4) === 0 ? null : `SN-${10_000 + n * 7}`,
    };
  });

  const jobs: Record<SiteKey, SeededJob[]> = { quillhaven: [], solvarena: [] };
  const from = Date.parse(size.from);
  const days = Math.floor((Date.parse(EVALUATION_NOW) - from) / DAY) - 1;
  for (let n = 0; n < size.jobs; n += 1) {
    const asset = pick(assets);
    // The plants share people, so one in ten is written in the other language.
    const other = asset.site === "solvarena" ? "quillhaven" : "solvarena";
    const [problem, cause, remedy] = pick<readonly [string, string, string]>(
      words[roll(10) === 0 ? other : asset.site].faults,
    );
    const day = new Date(from + Math.floor((n / (size.jobs - 1)) * days) * DAY)
      .toISOString()
      .slice(0, 10);
    jobs[asset.site].push({
      asset_id: asset.id,
      location_id: asset.location_id,
      title: `${asset.name}: ${problem}`,
      problem,
      remedy,
      ...(roll(6) === 0 ? {} : { cause }),
      created_on: day,
      ...(roll(40) === 0 ? {} : { closed_on: day }),
    });
  }

  const stops = Array.from({ length: size.stops }, () => {
    const { id: asset_id, site } = pick(assets);
    const stopped = from + roll(days) * DAY + roll(24) * HOUR;
    return {
      site,
      asset_id,
      stopped_at: new Date(stopped),
      restarted_at: new Date(stopped + (1 + roll(8)) * HOUR),
      planned: pick(plannedChoices),
    };
  });

  const parts = Array.from({ length: size.parts }, (_, n): SeededPart => {
    const site = siteFor(n);
    return {
      site,
      id: idOf(`plain-part-${n}`),
      name: `${words[site].part} ${100 + n}`,
      number: roll(8) === 0 ? null : `ZZ-${1000 + n}`,
      on_hand: 1 + roll(20),
      unit_cost: `${1 + roll(90)}.${10 + roll(90)}`,
    };
  });

  return { assets, jobs, stops, parts };
}
