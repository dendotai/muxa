import * as fs from "node:fs";
import { createTempWorkspace } from "@tests/helpers/fixture-helpers";

// muxa adds each Log directory it opens to the list in XDG_STATE_HOME that `muxa clean` reads, so
// a test file that shares the list of the run's home reads the directories of the test files beside it. The muxa processes a test starts inherit this one; the directory goes
// with the run's temporary directory. It is the resolved path, because the deletion stops the
// runners whose root is inside it by comparing resolved paths (`/private/var`, not `/var`)
process.env.XDG_STATE_HOME = fs.realpathSync(createTempWorkspace("muxa-state"));
