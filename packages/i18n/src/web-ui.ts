import { createTranslator } from "./index.ts";
import { webUi } from "./messages/en/web-ui.ts";

export const t = createTranslator(webUi);
