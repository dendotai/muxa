import { deleteLeftoverDirs } from "@tests/helpers/fixture-helpers";
import { afterAll } from "vitest";

// A test that fails, or that never deletes its own, leaves its temporary directories; this
// deletes what the test file left when the file ends
afterAll(deleteLeftoverDirs);
