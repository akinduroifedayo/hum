import { parseArgs } from "node:util";
import { isProfile, type ProfileName } from "./profiles.ts";
import { type Client, databaseName, type Target } from "./site.ts";
import { type PersonKey, people } from "./world.ts";

/** The server `pnpm dev` starts, unless told of another on this computer. */
const DEV_SERVER = "postgres://hum@127.0.0.1:54329/hum_dev";

export interface Options {
  command: string | undefined;
  profile: ProfileName;
  target: Target;
  key: string | undefined;
  as: PersonKey | undefined;
  client: Client;
}

export function readOptions(args: string[]): Options {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      profile: { type: "string", default: "small" },
      database: { type: "string" },
      case: { type: "string" },
      as: { type: "string" },
      client: { type: "string", default: "web" },
    },
  });
  const { profile, client, as } = values;
  if (!isProfile(profile)) throw new Error("--profile: small or multi-year");
  if (client !== "web" && client !== "phone")
    throw new Error("--client: web or phone");
  if (as !== undefined && !Object.hasOwn(people, as))
    throw new Error(`--as: ${Object.keys(people).join(", ")}`);
  return {
    command: positionals[0],
    profile,
    client,
    key: values.case,
    as: as as PersonKey | undefined,
    target: {
      serverUrl: process.env.DATABASE_URL ?? DEV_SERVER,
      name: values.database ?? databaseName(profile),
    },
  };
}
