import { createTranslator } from "./index.ts";
import { mobile } from "./messages/en/mobile.ts";
import { keepPhoneStatusWord } from "./session.ts";

keepPhoneStatusWord();

export const t = createTranslator(mobile);
