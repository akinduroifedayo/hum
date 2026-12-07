import { createTranslator } from "./index.ts";
import { web } from "./messages/en/web.ts";

export const t = createTranslator(web);
