import { expect, it } from "vitest";
import { startLines } from "./sample-project";
import { rowText } from "./styled-text";

it.each([
  { tabName: "build", command: "make" },
  // The same command as the database, in a package of its own
  { tabName: "db", command: "docker compose up postgres", dir: "api" },
])("a program the project does not know shows its command alone: %j", (process) => {
  expect(startLines(process, true).map(rowText)).toEqual([`$ ${process.command}`]);
});
