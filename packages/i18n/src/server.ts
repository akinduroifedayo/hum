import { createTranslator } from "./index.ts";
import { server } from "./messages/en/server.ts";

export const t = createTranslator(server);
