import { parseStart } from "@tests/helpers/parse-start";
import { describe, expect, it } from "vitest";
import { ParseError, parseArguments, readyCheckText } from "@/parser";

describe("readyCheckText", () => {
  it.each([
    "tcp:5432",
    "http://localhost:3000/health",
    "log:Listening on",
    "cmd:pg_isready -h localhost",
    "file:dist/index.js",
  ])("gives back %s as typed", (typed) => {
    const [command] = parseStart(["-c", "npm run dev", "--ready", typed]).commands;
    expect(command?.ready && readyCheckText(command.ready)).toBe(typed);
  });
});

describe("Parser", () => {
  describe("parseArguments", () => {
    it("should parse basic commands", () => {
      const result = parseStart(["cmd1", "cmd2"]);
      expect(result.commands).toEqual([
        { command: "cmd1", type: "command" },
        { command: "cmd2", type: "command" },
      ]);
    });

    it("should parse -c flag commands", () => {
      const result = parseStart(["-c", "cmd1", "-c", "cmd2"]);
      expect(result.commands).toEqual([
        { command: "cmd1", type: "command" },
        { command: "cmd2", type: "command" },
      ]);
    });

    it("should parse -c with optional names", () => {
      const result = parseStart(["-c", "cmd1", "api", "-c", "cmd2", "web"]);
      expect(result.commands).toEqual([
        { command: "cmd1", type: "command", name: "api" },
        { command: "cmd2", type: "command", name: "web" },
      ]);
    });

    it("should parse -w workspace commands", () => {
      const result = parseStart(["-w", "backend", "npm run dev"]);
      expect(result.commands).toEqual([
        { command: "npm run dev", target: "backend", type: "workspace" },
      ]);
    });

    it("should parse -w with optional name", () => {
      const result = parseStart(["-w", "backend", "npm run dev", "api"]);
      expect(result.commands).toEqual([
        { command: "npm run dev", target: "backend", type: "workspace", name: "api" },
      ]);
    });

    it("should parse -s script commands", () => {
      const result = parseStart(["-s", "backend", "dev"]);
      expect(result.commands).toEqual([{ target: "backend", script: "dev", type: "script" }]);
    });

    it("should parse -s with optional name", () => {
      const result = parseStart(["-s", "backend", "dev", "api"]);
      expect(result.commands).toEqual([
        { target: "backend", script: "dev", type: "script", name: "api" },
      ]);
    });

    it("should parse mixed flags", () => {
      const result = parseStart([
        "-s",
        "backend",
        "dev",
        "api",
        "-w",
        "mobile",
        "npx expo start",
        "expo",
        "-c",
        "docker-compose up",
        "db",
      ]);
      expect(result.commands).toHaveLength(3);
      expect(result.commands[0]?.type).toBe("script");
      expect(result.commands[1]?.type).toBe("workspace");
      expect(result.commands[2]?.type).toBe("command");
    });

    it("should reject an unknown option", () => {
      expect(() => parseArguments(["--proc-list-title", "Dev", "-c", "cmd1"])).toThrow(
        "Unknown option '--proc-list-title'",
      );
      expect(() => parseArguments(["-c", "cmd1", "--hide-help"])).toThrow(
        "Unknown option '--hide-help'",
      );
    });

    it("should parse special commands", () => {
      expect(parseArguments(["--help"])).toEqual({ kind: "help" });
      expect(parseArguments(["-h"])).toEqual({ kind: "help" });
      expect(parseArguments(["--version"])).toEqual({ kind: "version" });
      expect(parseArguments(["-V"])).toEqual({ kind: "version" });
      expect(parseArguments(["workspaces"])).toEqual({ kind: "workspaces" });
      expect(parseArguments(["ws"])).toEqual({ kind: "workspaces" });
    });

    it("should parse migration commands", () => {
      const migrate = (dryRun: boolean, yes: boolean) => ({ kind: "migrate", dryRun, yes });
      expect(parseArguments(["check"])).toEqual(migrate(true, false));
      expect(parseArguments(["migrate"])).toEqual(migrate(false, false));
      expect(parseArguments(["migrate", "--dry-run"])).toEqual(migrate(true, false));
      expect(parseArguments(["migrate", "--yes"])).toEqual(migrate(false, true));
      expect(parseArguments(["migrate", "-y", "--dry-run"])).toEqual(migrate(true, true));
    });

    it("parses clean with -y or --yes", () => {
      expect(parseArguments(["clean"])).toEqual({ kind: "clean", yes: false });
      expect(parseArguments(["clean", "-y"])).toEqual({ kind: "clean", yes: true });
      expect(parseArguments(["clean", "--yes"])).toEqual({ kind: "clean", yes: true });
    });

    it("parses a verb with its process", () => {
      expect(parseArguments(["logs", "web"])).toEqual({
        kind: "verb",
        verb: "logs",
        process: "web",
        follow: false,
      });
      expect(parseArguments(["logs", "-f", "web"])).toEqual({
        kind: "verb",
        verb: "logs",
        process: "web",
        follow: true,
      });
      for (const verb of ["restart", "stop", "start"]) {
        expect(parseArguments([verb, "api"])).toEqual({
          kind: "verb",
          verb,
          process: "api",
          follow: false,
        });
      }
    });

    it("gives help for a line with no process", () => {
      expect(parseArguments([])).toEqual({ kind: "help" });
      expect(parseArguments(["", ""])).toEqual({ kind: "help" });
    });

    it("gives a start its commands and -k", () => {
      expect(parseArguments(["cmd1"])).toEqual({
        kind: "start",
        commands: [{ command: "cmd1", type: "command" }],
        killOthers: false,
        dryRun: false,
      });
    });

    it("rejects an argument that migrate and check do not take", () => {
      expect(() => parseArguments(["migrate", "--force"])).toThrow("Unknown option '--force'");
      expect(() => parseArguments(["migrate", "dev"])).toThrow("Unexpected argument: dev");
      expect(() => parseArguments(["check", "--yes"])).toThrow("Unknown option '--yes'");
    });

    it("should throw on mixing basic and advanced", () => {
      expect(() => parseArguments(["cmd1", "-c", "cmd2"])).toThrow(ParseError);
      expect(() => parseArguments(["cmd1", "-c", "cmd2"])).toThrow(
        "Cannot mix basic and advanced arguments",
      );
    });

    it("should throw on missing required arguments", () => {
      expect(() => parseArguments(["-c"])).toThrow("Option -c requires a command");
      expect(() => parseArguments(["-w"])).toThrow("Option -w requires a package identifier");
      expect(() => parseArguments(["-w", "backend"])).toThrow(
        "Option -w requires a command after package identifier",
      );
      expect(() => parseArguments(["-s"])).toThrow("Option -s requires a package identifier");
      expect(() => parseArguments(["-s", "backend"])).toThrow(
        "Option -s requires a script name after package identifier",
      );
    });

    it("should handle null or empty arguments", () => {
      // Test null/empty in argv array
      const result = parseStart(["", "cmd1", "", "cmd2"]);
      expect(result.commands).toEqual([
        { command: "cmd1", type: "command" },
        { command: "cmd2", type: "command" },
      ]);
    });

    it("should throw on null command with -c flag", () => {
      // Create an array with null by type assertion
      const argvWithNull = ["-c", null as unknown as string];
      expect(() => parseArguments(argvWithNull)).toThrow("Option -c requires a command");
    });

    it("should throw on null package with -s flag", () => {
      // Create an array with null by type assertion
      const argvWithNull = ["-s", null as unknown as string];
      expect(() => parseArguments(argvWithNull)).toThrow("Option -s requires a package identifier");

      const argvWithNullScript = ["-s", "backend", null as unknown as string];
      expect(() => parseArguments(argvWithNullScript)).toThrow(
        "Option -s requires a script name after package identifier",
      );
    });

    it("should throw on null package with -w flag", () => {
      // Create an array with null by type assertion
      const argvWithNull = ["-w", null as unknown as string];
      expect(() => parseArguments(argvWithNull)).toThrow("Option -w requires a package identifier");

      const argvWithNullCommand = ["-w", "backend", null as unknown as string];
      expect(() => parseArguments(argvWithNullCommand)).toThrow(
        "Option -w requires a command after package identifier",
      );
    });

    it("should allow non-flag arguments in basic mode", () => {
      // In basic mode, any non-flag argument is treated as a command
      const result = parseStart(["cmd1", "cmd2", "cmd3"]);
      expect(result.commands).toHaveLength(3);
    });

    it("should handle all flag variations", () => {
      // Test long forms
      const result1 = parseStart(["--command", "cmd1"]);
      expect(result1.commands[0]?.type).toBe("command");

      const result2 = parseStart(["--script", "backend", "dev"]);
      expect(result2.commands[0]?.type).toBe("script");

      const result3 = parseStart(["--workspace", "backend", "npm test"]);
      expect(result3.commands[0]?.type).toBe("workspace");
    });

    it("should throw on mixing modes with all flag types", () => {
      // Test mixing with -s flag
      expect(() => parseArguments(["cmd1", "-s", "backend", "dev"])).toThrow(
        "Cannot mix basic and advanced arguments",
      );

      // Test mixing with -w flag
      expect(() => parseArguments(["cmd1", "-w", "backend", "npm test"])).toThrow(
        "Cannot mix basic and advanced arguments",
      );
    });

    it("rejects an unknown option or an extra argument after advanced arguments", () => {
      expect(() => parseArguments(["-c", "cmd1", "-x"])).toThrow("Unknown option '-x'");
      expect(() => parseArguments(["-c", "cmd1", "-z", "value"])).toThrow("Unknown option '-z'");

      expect(() => parseArguments(["-c", "cmd1", "name", "unexpected"])).toThrow(
        "Unexpected argument: unexpected",
      );

      // Non-flag after parsing all expected arguments
      expect(() => parseArguments(["-w", "pkg", "cmd", "name", "extra"])).toThrow(
        "Unexpected argument: extra",
      );
    });
  });

  describe("-k, --kill-others", () => {
    it("sets killOthers before basic commands, and is not a command", () => {
      for (const flag of ["-k", "--kill-others"]) {
        const result = parseStart([flag, "cmd1", "cmd2"]);
        expect(result.killOthers).toBe(true);
        expect(result.commands).toEqual([
          { command: "cmd1", type: "command" },
          { command: "cmd2", type: "command" },
        ]);
      }
    });

    it("sets killOthers between and after flagged commands", () => {
      expect(parseStart(["-c", "cmd1", "api", "-k", "-s", "web", "dev"])).toMatchObject({
        killOthers: true,
        commands: [
          { command: "cmd1", name: "api" },
          { target: "web", script: "dev" },
        ],
      });
      expect(parseStart(["-c", "cmd1", "-k"]).killOthers).toBe(true);
    });

    it("sets killOthers to false without the flag", () => {
      expect(parseStart(["cmd1"]).killOthers).toBe(false);
    });

    it("needs a process to stop", () => {
      expect(() => parseArguments(["-k"])).toThrow("-k needs at least one process to run");
    });
  });

  describe("-d, --docker-compose", () => {
    it("runs each named Compose service, beside other processes", () => {
      for (const flag of ["-d", "--docker-compose"]) {
        const result = parseStart([flag, "postgres", flag, "redis", "-s", "backend", "dev"]);
        expect(result.commands).toEqual([
          { service: "postgres", type: "compose" },
          { service: "redis", type: "compose" },
          { target: "backend", script: "dev", type: "script" },
        ]);
      }
    });

    it("needs a service", () => {
      expect(() => parseArguments(["-d"])).toThrow("Option -d requires a Compose service");
    });

    it("takes an optional name after the service", () => {
      expect(parseStart(["-d", "postgres", "db", "-d", "redis"]).commands).toEqual([
        { service: "postgres", type: "compose", name: "db" },
        { service: "redis", type: "compose" },
      ]);
    });

    it("cannot follow a basic command", () => {
      expect(() => parseArguments(["cmd1", "-d", "postgres"])).toThrow(
        "Cannot mix basic and advanced arguments",
      );
    });
  });

  describe("-i, --image", () => {
    it("runs each image, beside other processes", () => {
      for (const flag of ["-i", "--image"]) {
        const result = parseStart([flag, "postgres:16", flag, "redis", "-s", "backend", "dev"]);
        expect(result.commands).toEqual([
          { image: "postgres:16", env: [], type: "image" },
          { image: "redis", env: [], type: "image" },
          { target: "backend", script: "dev", type: "script" },
        ]);
      }
    });

    it("takes env values before the image and an optional name after it", () => {
      expect(
        parseStart(["-i", "POSTGRES_PASSWORD=password", "PGPORT=5433", "postgres:16", "db"])
          .commands,
      ).toEqual([
        {
          image: "postgres:16",
          env: ["POSTGRES_PASSWORD=password", "PGPORT=5433"],
          type: "image",
          name: "db",
        },
      ]);
    });

    it("needs an image, also after env values", () => {
      expect(() => parseArguments(["-i"])).toThrow("Option -i requires an image");
      expect(() => parseArguments(["-i", "POSTGRES_PASSWORD=password"])).toThrow(
        "Option -i requires an image after the env values",
      );
    });

    it("cannot follow a basic command", () => {
      expect(() => parseArguments(["cmd1", "-i", "postgres"])).toThrow(
        "Cannot mix basic and advanced arguments",
      );
    });
  });
});

describe("--dep and --ready", () => {
  it("give the process before them its dependencies and its ready check, in any order", () => {
    const result = parseStart([
      "-d",
      "db",
      "--ready",
      "tcp:5432",
      "-s",
      "backend",
      "dev",
      "api",
      "--dep",
      "db",
      "--ready",
      "http://localhost:3000/health",
      "--dep",
      "cache",
      "-c",
      "npm run web",
      "web",
      "--dep",
      "api",
    ]);
    expect(result.commands).toEqual([
      { service: "db", type: "compose", ready: { tcp: "5432" } },
      {
        target: "backend",
        script: "dev",
        name: "api",
        type: "script",
        deps: ["db", "cache"],
        ready: { http: "http://localhost:3000/health" },
      },
      { command: "npm run web", name: "web", type: "command", deps: ["api"] },
    ]);
  });

  it("reads each form of a ready check", () => {
    const readyOf = (check: string) => parseStart(["-c", "x", "--ready", check]).commands[0]?.ready;
    expect(readyOf("tcp:db:5432")).toEqual({ tcp: "db:5432" });
    expect(readyOf("tcp:[::1]:5432")).toEqual({ tcp: "[::1]:5432" });
    expect(readyOf("log:Listening on: 3000")).toEqual({ log: "Listening on: 3000" });
    expect(readyOf("cmd:pg_isready -h localhost")).toEqual({ cmd: "pg_isready -h localhost" });
    expect(readyOf("file:tmp/ready")).toEqual({ file: "tmp/ready" });
  });

  it("rejects a ready check in no form it knows", () => {
    expect(() => parseArguments(["-c", "x", "--ready", "5432"])).toThrow(
      "Unknown ready check '5432'. Use tcp:<port>, http://<url>, log:<text>, cmd:<command>, or file:<path>",
    );
    expect(() => parseArguments(["-c", "x", "--ready", "http://"])).toThrow(
      "Unknown ready check 'http://'",
    );
    expect(() => parseArguments(["-c", "x", "--ready", "https://"])).toThrow(
      "Unknown ready check 'https://'",
    );
    expect(() => parseArguments(["-c", "x", "--ready", "https://localhost"])).toThrow(
      "Unknown ready check 'https://localhost'",
    );
  });

  it.each(["db", "0", "65536", "db:", "::1:5432"])(
    "rejects tcp:%s, which names no port",
    (target) => {
      expect(() => parseArguments(["-c", "x", "--ready", `tcp:${target}`])).toThrow(
        `Unknown ready check 'tcp:${target}'. Use tcp:<port>`,
      );
    },
  );

  it("needs a value", () => {
    expect(() => parseArguments(["-c", "x", "--dep"])).toThrow("Option --dep requires a tab name");
    expect(() => parseArguments(["-c", "x", "--ready"])).toThrow(
      "Option --ready requires a ready check",
    );
  });

  it("takes one ready check per process", () => {
    expect(() => parseArguments(["-c", "x", "--ready", "tcp:1", "--ready", "tcp:2"])).toThrow(
      "Option --ready is given twice for one process",
    );
  });

  it("must follow a process", () => {
    expect(() => parseArguments(["--dep", "db", "-c", "x"])).toThrow(
      "Option --dep must follow a process",
    );
    expect(() => parseArguments(["-k", "--ready", "tcp:1", "-c", "x"])).toThrow(
      "Option --ready must follow a process",
    );
  });

  it("are not taken in basic mode", () => {
    expect(() => parseArguments(["npm run dev", "--dep", "db"])).toThrow(
      "Cannot mix basic and advanced arguments",
    );
  });

  it("point a near spelling at --dep", () => {
    for (const option of ["--deps", "--depends-on"]) {
      expect(() => parseArguments(["-c", "x", option, "db"])).toThrow(
        `Unknown option '${option}'. Did you mean '--dep'?`,
      );
    }
  });
});

describe("--dep and --ready values", () => {
  it("take no value that starts with -, which is the next flag", () => {
    expect(() => parseArguments(["-c", "x", "--dep", "-c", "y"])).toThrow(
      "Option --dep requires a tab name",
    );
    expect(() => parseArguments(["-c", "x", "--ready", "-c", "y"])).toThrow(
      "Option --ready requires a ready check",
    );
  });
});

describe("an argument that starts with -", () => {
  it("never runs as a command in basic mode", () => {
    expect(() => parseArguments(["-x"])).toThrow("Unknown option '-x'");
    expect(() => parseArguments(["npm run dev", "-x"])).toThrow("Unknown option '-x'");
    expect(() => parseArguments(["-"])).toThrow("Unknown option '-'");
  });

  it("is no command or package for -c, -w, and -s", () => {
    expect(() => parseArguments(["-c", "-x"])).toThrow("Option -c requires a command");
    expect(() => parseArguments(["-c", "-k"])).toThrow("Option -c requires a command");
    expect(() => parseArguments(["-w", "-x", "npm test"])).toThrow(
      "Option -w requires a package identifier",
    );
    expect(() => parseArguments(["-w", "backend", "-x"])).toThrow(
      "Option -w requires a command after package identifier",
    );
    expect(() => parseArguments(["-s", "-x", "dev"])).toThrow(
      "Option -s requires a package identifier",
    );
    expect(() => parseArguments(["-s", "backend", "-x"])).toThrow(
      "Option -s requires a script name after package identifier",
    );
  });
});

describe("--help and --version", () => {
  it("work anywhere on the line", () => {
    for (const flag of ["--help", "-h"]) {
      expect(parseArguments(["npm run dev", flag])).toEqual({ kind: "help" });
      expect(parseArguments(["-c", flag])).toEqual({ kind: "help" });
      expect(parseArguments(["-c", "x", "web", flag])).toEqual({ kind: "help" });
      expect(parseArguments(["-x", flag])).toEqual({ kind: "help" });
    }
    for (const flag of ["--version", "-V"]) {
      expect(parseArguments(["npm run dev", flag])).toEqual({ kind: "version" });
      expect(parseArguments(["-c", flag])).toEqual({ kind: "version" });
    }
  });

  it("work after a subcommand", () => {
    expect(parseArguments(["logs", "web", "--help"])).toEqual({ kind: "help" });
    expect(parseArguments(["migrate", "-h"])).toEqual({ kind: "help" });
    expect(parseArguments(["clean", "-V"])).toEqual({ kind: "version" });
  });
});

describe("--dry-run of a start", () => {
  it("is read before, between, and after the processes, in both modes", () => {
    for (const args of [
      ["--dry-run", "cmd1", "cmd2"],
      ["cmd1", "--dry-run", "cmd2"],
      ["-c", "cmd1", "-c", "cmd2", "--dry-run"],
    ]) {
      const result = parseStart(args);
      expect(result.dryRun).toBe(true);
      expect(result.commands.map((command) => "command" in command && command.command)).toEqual([
        "cmd1",
        "cmd2",
      ]);
    }
    expect(parseStart(["cmd1"]).dryRun).toBe(false);
  });

  it("needs a process", () => {
    expect(() => parseArguments(["--dry-run"])).toThrow(
      "--dry-run needs at least one process to run",
    );
  });
});

describe("--yes", () => {
  it("stops a call that runs processes", () => {
    for (const flag of ["--yes", "-y"]) {
      expect(() => parseArguments(["npm run dev", flag])).toThrow(
        `Option ${flag} works only with muxa migrate and muxa clean`,
      );
      expect(() => parseArguments(["-c", "x", flag])).toThrow(
        `Option ${flag} works only with muxa migrate and muxa clean`,
      );
    }
  });
});

describe("workspaces", () => {
  it("takes no option and no argument", () => {
    expect(() => parseArguments(["ws", "-x"])).toThrow("Unknown option '-x'");
    expect(() => parseArguments(["workspaces", "--yes"])).toThrow("Unknown option '--yes'");
    expect(() => parseArguments(["ws", "api"])).toThrow("Unexpected argument: api");
  });
});
