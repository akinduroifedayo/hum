// Writes tokens.css from src/tokens.ts. `test/css.test.ts` fails if the file is stale.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generateCss } from "../src/css.ts";

const target = fileURLToPath(new URL("../tokens.css", import.meta.url));
writeFileSync(target, generateCss());
console.log(`wrote ${target}`);
