import * as fs from "node:fs";
import { createTempWorkspace } from "@tests/helpers/fixture-helpers";

// muxa adds each Log directory it opens to the list in XDG_STATE_HOME that `muxa clean` reads, and test files run at the same time, so each has a list of its own. The muxa processes a test starts inherit it.
// It is the resolved path, because `cleanupFixture` stops the runners whose root is inside it by comparing resolved paths (`/private/var`, not `/var`).
process.env.XDG_STATE_HOME = fs.realpathSync(createTempWorkspace("muxa-state"));
