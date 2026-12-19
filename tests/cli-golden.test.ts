import { test } from "node:test";
import { cliGoldens } from "../tools/testing/refresh-cli-golden.js";

test("CLI stdout, stderr and exit codes match the offline golden fixtures", () => cliGoldens());
