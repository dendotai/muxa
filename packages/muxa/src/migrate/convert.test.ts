import { describe, expect, it } from "vitest";
import { type ConvertContext, convertScript } from "./convert";

const ctx: ConvertContext = {
  packagePaths: ["apps/web", "packages/api"],
  scripts: {
    "dev:web": "vite",
    "dev:api": "node api.js",
    "dev:api:watch": "node --watch api.js",
    lint: "eslint .",
  },
  runCommand: "yarn run",
};

const convert = (command: string) => convertScript(command, ctx);

describe("convertScript", () => {
  it("leaves a script that starts one process", () => {
    expect(convert("vite")).toBeUndefined();
    expect(convert("tsc && vite build")).toBeUndefined();
    expect(convert("muxa 'npm run web' 'npm run api'")).toBeUndefined();
    expect(convert("")).toBeUndefined();
  });

  it.each([
    "concurrently 'a b",
    'concurrently "a b',
    "concurrently $(cat list)",
    "concurrently `x`",
  ])("leaves a script whose words only the shell knows: %s", (script) => {
    expect(convert(script)).toBeUndefined();
  });

  it.each([
    [String.raw`concurrently "echo \"hi\"" "a\b"`, String.raw`muxa 'echo "hi"' 'a\b'`],
    ["concurrently npm\\ test b\\", "muxa 'npm test' b"],
  ])("reads the backslashes of %s as the shell does", (script, command) => {
    expect(convert(script)).toEqual({ command, patterns: [] });
  });

  describe("concurrently", () => {
    it("converts plain commands to basic mode", () => {
      expect(convert("concurrently 'npm run dev' 'npm test'")).toEqual({
        command: "muxa 'npm run dev' 'npm test'",
        patterns: [],
      });
    });

    it("converts double-quoted commands and an npx prefix", () => {
      expect(convert('npx concurrently "npm run dev" "tsc -w"')).toEqual({
        command: "muxa 'npm run dev' 'tsc -w'",
        patterns: [],
      });
    });

    it("puts each -n name after its command", () => {
      expect(convert("concurrently -n web,api 'npm run web' 'npm run api'")).toEqual({
        command: "muxa -c 'npm run web' web -c 'npm run api' api",
        patterns: [],
      });
      expect(convert("concurrently --names=web 'npm run web' 'npm run api'")).toEqual({
        command: "muxa -c 'npm run web' web -c 'npm run api'",
        patterns: [],
      });
    });

    it("splits -n names on --name-separator, wherever the separator stands", () => {
      const expected = { command: "muxa -c x a -c y b", patterns: [] };
      expect(convert(`concurrently -n "a|b" --name-separator "|" x y`)).toEqual(expected);
      expect(convert(`concurrently --name-separator "|" -n "a|b" x y`)).toEqual(expected);
    });

    it("splits -n names on a comma when --name-separator has no value", () => {
      expect(convert("concurrently -n a,b x y --name-separator")).toEqual({
        command: "muxa -c x a -c y b",
        patterns: [],
      });
    });

    it("gives no name to a script that a pattern matches with an empty part", () => {
      const scripts = { dev: "vite", "dev:api": "node ." };
      expect(convertScript("concurrently 'npm:dev*'", { ...ctx, scripts })).toEqual({
        command: "muxa -c 'npm run dev' -c 'npm run dev:api' :api",
        patterns: [{ pattern: "npm:dev*", scripts: ["dev", "dev:api"] }],
      });
    });

    it("puts -c before a first command that is a reserved word", () => {
      expect(convert("concurrently stop serve")).toEqual({
        command: "muxa -c stop -c serve",
        patterns: [],
      });
      expect(convert("concurrently serve stop")).toEqual({
        command: "muxa serve stop",
        patterns: [],
      });
    });

    it("drops the options that only change how output looks", () => {
      expect(
        convert("concurrently -c blue,green -p name -r -t HH:mm 'npm run a' 'npm run b'"),
      ).toEqual({ command: "muxa 'npm run a' 'npm run b'", patterns: [] });
    });

    it("converts the npm:<script> short form", () => {
      expect(convert("concurrently npm:lint 'yarn:dev:web'")).toEqual({
        command: "muxa 'npm run lint' 'yarn run dev:web'",
        patterns: [],
      });
    });

    it("expands a pattern to the scripts that match, named by the matched part", () => {
      expect(convert("concurrently 'npm:dev:*'")).toEqual({
        command:
          "muxa -c 'npm run dev:web' web -c 'npm run dev:api' api -c 'npm run dev:api:watch' api:watch",
        patterns: [{ pattern: "npm:dev:*", scripts: ["dev:web", "dev:api", "dev:api:watch"] }],
      });
    });

    it("turns cd into a workspace package into -w", () => {
      expect(
        convert(
          `concurrently -n web "cd apps/web && npm start" "cd ./packages/api/ && npm run dev"`,
        ),
      ).toEqual({
        command: "muxa -w apps/web 'npm start' web -w packages/api 'npm run dev'",
        patterns: [],
      });
    });

    it("keeps cd into a directory that is not a workspace package as a command", () => {
      expect(convert(`concurrently "cd docs && npm start" "npm run api"`)).toEqual({
        command: "muxa 'cd docs && npm start' 'npm run api'",
        patterns: [],
      });
    });

    it("quotes a single quote in a command", () => {
      expect(convert(`concurrently "echo 'hi'" "npm run api"`)).toEqual({
        command: `muxa 'echo '\\''hi'\\''' 'npm run api'`,
        patterns: [],
      });
    });

    it("converts -k and --kill-others to muxa -k", () => {
      for (const option of ["-k", "--kill-others"]) {
        expect(convert(`concurrently ${option} -n api,web 'npm run a' 'npm run b'`)).toEqual({
          command: "muxa -k -c 'npm run a' api -c 'npm run b' web",
          patterns: [],
        });
      }
      expect(convert("concurrently -k 'npm run a' 'npm run b'")).toEqual({
        command: "muxa -k 'npm run a' 'npm run b'",
        patterns: [],
      });
    });

    it("skips the options that stop the other processes only on a failure or pick the exit code, with the reason", () => {
      for (const option of ["--kill-others-on-fail", "--success=first"]) {
        expect(convert(`concurrently ${option} 'npm run a' 'npm run b'`)).toEqual({
          skip: `${option.split("=")[0]} decides by how a process exits, and muxa -k stops the other processes on any exit`,
        });
      }
    });

    it("skips the restart options", () => {
      expect(convert("concurrently --restart-tries 3 'npm run a' 'npm run b'")).toEqual({
        skip: "muxa has no option to restart a process that exits (--restart-tries)",
      });
    });

    it("skips an option it does not know", () => {
      expect(convert("concurrently --max-processes 2 'npm run a' 'npm run b'")).toEqual({
        skip: "migrate does not know the concurrently option --max-processes",
      });
    });

    it("skips a pattern that matches no script", () => {
      expect(convert("concurrently 'npm:test:*' 'npm run a'")).toEqual({
        skip: "npm:test:* matches no script",
      });
    });
  });

  describe("npm-run-all and run-p", () => {
    it("converts run-p to named scripts with the project's package manager", () => {
      expect(convert("run-p dev:web lint")).toEqual({
        command: "muxa -c 'yarn run dev:web' dev:web -c 'yarn run lint' lint",
        patterns: [],
      });
    });

    it("converts npm-run-all --parallel and -p, and drops --print-label", () => {
      const expected = {
        command: "muxa -c 'yarn run dev:web' dev:web -c 'yarn run lint' lint",
        patterns: [],
      };
      expect(convert("npm-run-all --parallel dev:web lint")).toEqual(expected);
      expect(convert("npm-run-all -l -p dev:web lint")).toEqual(expected);
      expect(convert("npm-run-all --print-label -p dev:web lint")).toEqual(expected);
    });

    it("expands * within one part of a name, and ** across parts", () => {
      expect(convert("run-p dev:*")).toEqual({
        command: "muxa -c 'yarn run dev:web' dev:web -c 'yarn run dev:api' dev:api",
        patterns: [{ pattern: "dev:*", scripts: ["dev:web", "dev:api"] }],
      });
      expect(convert("run-p 'dev:**'")).toMatchObject({
        patterns: [{ pattern: "dev:**", scripts: ["dev:web", "dev:api", "dev:api:watch"] }],
      });
    });

    it("quotes a script name with a space that a pattern matches", () => {
      const scripts = { "dev:my web": "vite" };
      expect(convertScript("run-p dev:*", { ...ctx, scripts })).toEqual({
        command: `muxa -c 'yarn run '\\''dev:my web'\\''' 'dev:my web'`,
        patterns: [{ pattern: "dev:*", scripts: ["dev:my web"] }],
      });
    });

    it("leaves the script itself out of a pattern", () => {
      const scripts = { "dev:all": "run-p dev:*", "dev:web": "vite" };
      expect(convertScript("run-p dev:*", { ...ctx, scripts, self: "dev:all" })).toEqual({
        command: "muxa -c 'yarn run dev:web' dev:web",
        patterns: [{ pattern: "dev:*", scripts: ["dev:web"] }],
      });
      expect(convertScript("concurrently npm:dev:*", { ...ctx, scripts, self: "dev:all" })).toEqual(
        {
          command: "muxa -c 'npm run dev:web' web",
          patterns: [{ pattern: "npm:dev:*", scripts: ["dev:web"] }],
        },
      );
    });

    it("skips the scripts that run one after another", () => {
      const skip = {
        skip: "it runs the scripts one after another, and muxa starts every process at the same time",
      };
      expect(convert("run-s lint dev:web")).toEqual(skip);
      expect(convert("npm-run-all lint dev:web")).toEqual(skip);
      expect(convert("npm-run-all lint -p dev:web dev:api")).toEqual(skip);
      expect(convert("npm-run-all -p dev:web -p lint")).toEqual(skip);
      for (const option of ["-s", "--sequential", "--serial"]) {
        expect(convert(`npm-run-all -p dev:web ${option} lint`)).toEqual(skip);
      }
    });

    it("skips an option it does not know, and -p on run-p, which has none", () => {
      expect(convert("npm-run-all --max-parallel=2 -p dev:web lint")).toEqual({
        skip: "migrate does not know the npm-run-all option --max-parallel=2",
      });
      expect(convert("run-p -p dev:web lint")).toEqual({
        skip: "migrate does not know the run-p option -p",
      });
    });

    it("skips a script that gets arguments", () => {
      expect(convert('run-p "lint -- --fix" dev:web')).toEqual({
        skip: "it uses shell syntax that migrate does not convert",
      });
    });

    it("skips a pattern that matches no script", () => {
      expect(convert("run-p 'test:*' lint")).toEqual({ skip: "test:* matches no script" });
    });

    it("skips --race and --bail", () => {
      for (const option of ["-r", "--race", "--bail"]) {
        expect(convert(`run-p ${option} dev:web lint`)).toEqual({
          skip: `${option} decides by how a process exits, and muxa -k stops the other processes on any exit`,
        });
      }
      expect(convert("concurrently --bail 'npm run a' 'npm run b'")).toEqual({
        skip: "--bail decides by how a process exits, and muxa -k stops the other processes on any exit",
      });
    });
  });

  describe("a & b & wait", () => {
    it("converts the commands before wait", () => {
      expect(convert("vite & node api.js & wait")).toEqual({
        command: "muxa vite 'node api.js'",
        patterns: [],
      });
    });

    it("turns cd into a workspace package into -w", () => {
      expect(convert("(cd apps/web && vite) & node api.js & wait")).toEqual({
        skip: "it uses shell syntax that migrate does not convert",
      });
      expect(convert("cd apps/web && vite & node api.js & wait")).toEqual({
        command: "muxa -w apps/web vite -c 'node api.js'",
        patterns: [],
      });
    });

    it("skips & with no wait at the end", () => {
      expect(convert("vite & node api.js")).toEqual({
        skip: "it uses shell syntax that migrate does not convert",
      });
    });
  });

  it("leaves a script with 2>&1, which is one redirect and no &", () => {
    expect(convert("tsc 2>&1 | tee x")).toBeUndefined();
  });

  it("skips a pipe or other shell around a parallel command", () => {
    const skip = { skip: "it uses shell syntax that migrate does not convert" };
    expect(convert("concurrently 'npm run a' 'npm run b' | tee out.log")).toEqual(skip);
    expect(convert("tsc && concurrently 'npm run a' 'npm run b'")).toEqual(skip);
  });

  describe("a tool behind cross-env or variables", () => {
    it("keeps cross-env and the variables in front of muxa", () => {
      expect(convert("cross-env NODE_ENV=dev concurrently a b")).toEqual({
        command: "cross-env NODE_ENV=dev muxa a b",
        patterns: [],
      });
      expect(convert("npx cross-env A=1 'B=two words' run-p dev:web lint")).toEqual({
        command:
          "cross-env A=1 'B=two words' muxa -c 'yarn run dev:web' dev:web -c 'yarn run lint' lint",
        patterns: [],
      });
      expect(convert("cross-env A=1 npx concurrently a b")).toEqual({
        command: "cross-env A=1 muxa a b",
        patterns: [],
      });
      expect(convert("NODE_ENV=dev concurrently a b")).toEqual({
        command: "NODE_ENV=dev muxa a b",
        patterns: [],
      });
    });

    it("skips a tool behind another program, and names the program", () => {
      expect(convert("dotenv -e .env -- concurrently a b")).toEqual({
        skip: "migrate does not convert concurrently behind dotenv",
      });
    });
  });
});
