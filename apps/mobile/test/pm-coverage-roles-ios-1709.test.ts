import { it } from "node:test";
import { exceptionFormAndRoles } from "./pm-coverage-roles-1709.ts";
import { shellKeepsThePage } from "./signed-in-coverage.ts";

it("PhoneShell keeps the report through a change of roles (#1709)", () => {
  shellKeepsThePage();
});

exceptionFormAndRoles("ios");
