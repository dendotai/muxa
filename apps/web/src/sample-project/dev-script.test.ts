import { afterEach, describe, expect, it } from "vitest";
import { commandLine, firstCommandLine } from "../command-line";
import { devScriptJson, readDevScript, writeDevScript } from "./dev-script";
import { linkDevScript } from "./dev-script-link";
import { createSampleProjectEdits } from "./edits";
import { sampleFiles } from "./files";

const rootPackageJson = sampleFiles.find(({ path }) => path === "package.json")?.text ?? "";

describe("the dev script of a package.json text", () => {
  it("is the first command line, with single quotes for its double quotes", () => {
    expect(readDevScript(rootPackageJson)).toBe(firstCommandLine.replaceAll('"', "'"));
    expect(writeDevScript(rootPackageJson, firstCommandLine)).toBe(rootPackageJson);
  });

  it("is read as a shell gets it, with no escapes", () => {
    expect(readDevScript('{"scripts":{"dev":"muxa -c \\"echo it\'s\\" a\\\\b"}}')).toBe(
      'muxa -c "echo it\'s" a\\b',
    );
  });

  it("is nothing for a text that is no JSON or has no dev script string", () => {
    for (const text of [
      "",
      '{ "scripts": { "dev": "vite" }',
      "[]",
      "null",
      '{ "name": "shop" }',
      '{ "scripts": [] }',
      '{ "scripts": { "build": "vite build" } }',
      '{ "scripts": { "dev": 1 } }',
      '{ "scripts": { "dev": "vite", "dev": 1 } }',
      '{ "dev": "vite" }',
      '{ "nested": { "scripts": { "dev": "vite" } } }',
    ]) {
      expect(readDevScript(text), text).toBeUndefined();
      expect(writeDevScript(text, "muxa"), text).toBeUndefined();
    }
  });

  it("changes only the value on a rewrite", () => {
    const text = `{\t"dev": "no", "list": [{ "scripts": { "dev": "no" } }, "dev"],
  "scripts"  :{"build":"tsc \\"}\\"" ,   "dev"
     :   "vite"  , "test": "vitest" },
  "dev": "no"   }\n\n`;
    expect(writeDevScript(text, "muxa -s api dev")).toBe(
      text.replace(':   "vite"', ':   "muxa -s api dev"'),
    );
  });

  it("rewrites the last of two dev scripts, the one a JSON parser reads", () => {
    expect(writeDevScript('{"scripts":{"dev":"a","dev":"b"}}', "c")).toBe(
      '{"scripts":{"dev":"a","dev":"c"}}',
    );
  });

  it("writes double quotes as single quotes", () => {
    expect(devScriptJson('muxa -c "bun test" unit')).toBe(`"muxa -c 'bun test' unit"`);
  });

  it("escapes the double quotes of a command with a single quote or a backslash", () => {
    expect(devScriptJson(`muxa -c "echo it's"`)).toBe(`"muxa -c \\"echo it's\\""`);
    expect(devScriptJson('muxa -c "echo \\$HOME"')).toBe('"muxa -c \\"echo \\\\$HOME\\""');
  });

  it("is stable over a round trip", () => {
    for (const command of [
      firstCommandLine,
      `muxa -c "echo it's" a`,
      "muxa -c 'echo \"hi\"'",
      'muxa -c "a\\"b"',
      "vite",
      "",
    ]) {
      const written = writeDevScript(rootPackageJson, command) ?? "";
      const script = readDevScript(written) ?? "";
      expect(JSON.parse(written), command).toMatchObject({ name: "shop" });
      expect(writeDevScript(written, script), command).toBe(written);
      if (/['\\]/.test(command)) expect(script).toBe(command);
    }
  });
});

describe("the link of the command line and the dev script", () => {
  let unlink = () => {};
  const link = () => {
    const edits = createSampleProjectEdits();
    unlink = linkDevScript(commandLine, edits);
    return edits;
  };
  afterEach(() => {
    unlink();
    commandLine.set(firstCommandLine);
  });

  it("sets the command line from a save of the dev script, and not as the visitor types", () => {
    const edits = link();
    edits.setText("package.json", rootPackageJson.replace("-s web dev ", ""));
    expect(commandLine.get().text).toBe(firstCommandLine);
    edits.save("package.json");
    expect(commandLine.get().text).toBe("muxa -s api dev -c 'docker compose up postgres' db");
    expect(commandLine.get().started.processes.map(({ tabName }) => tabName)).toEqual([
      "api:dev",
      "db",
    ]);
  });

  it("writes an edit of the command line into the dev script and keeps the command line", () => {
    const edits = link();
    const text = firstCommandLine.replace("web dev", "web dev shop");
    commandLine.set(text);
    expect(commandLine.get().text).toBe(text);
    expect(edits.text("package.json")).toBe(rootPackageJson.replace("web dev", "web dev shop"));
    expect(edits.isModified("package.json")).toBe(true);
    expect(edits.isUnsaved("package.json")).toBe(false);
  });

  it("writes the script into the unsaved text of the file, and saves the file", () => {
    const edits = link();
    edits.setText("package.json", rootPackageJson.replace('"name": "shop"', '"name": "store"'));
    commandLine.set("muxa -s api dev");
    const text = rootPackageJson
      .replace('"name": "shop"', '"name": "store"')
      .replace(/"dev": ".*"/, '"dev": "muxa -s api dev"');
    expect(edits.text("package.json")).toBe(text);
    expect(edits.savedText("package.json")).toBe(text);
    expect(commandLine.get().text).toBe("muxa -s api dev");
  });

  it("keeps the quotes of the command line at an edit elsewhere in the file", () => {
    const edits = link();
    edits.writeFile("package.json", rootPackageJson.replace('"name": "shop"', '"name": "store"'));
    expect(commandLine.get().text).toBe(firstCommandLine);
  });

  it("pauses while the file is no JSON and resumes from the file", () => {
    const edits = link();
    const broken = rootPackageJson.slice(0, -1);
    edits.writeFile("package.json", broken);
    expect(commandLine.get().text).toBe(firstCommandLine);
    commandLine.set("muxa -s api dev");
    expect(edits.text("package.json")).toBe(broken);
    edits.writeFile("package.json", rootPackageJson.replace("-s api dev ", ""));
    expect(commandLine.get().text).toBe("muxa -s web dev -c 'docker compose up postgres' db");
  });

  it("keeps its text while the dev script starts no muxa, and resumes from the file", () => {
    const edits = link();
    edits.writeFile("package.json", rootPackageJson.replace(/"dev": ".*"/, '"dev": "vite"'));
    expect(commandLine.get().text).toBe(firstCommandLine);
    edits.writeFile("package.json", rootPackageJson.replace("-s api dev ", ""));
    expect(commandLine.get().text).toBe("muxa -s web dev -c 'docker compose up postgres' db");
  });
});
