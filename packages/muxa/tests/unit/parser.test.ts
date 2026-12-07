import { describe, expect, it } from "vitest";
import { ParseError, parseArguments } from "@/parser";

describe("Parser", () => {
  describe("parseArguments", () => {
    it("should parse basic commands", () => {
      const result = parseArguments(["cmd1", "cmd2"]);
      expect(result.mode).toBe("basic");
      expect(result.commands).toEqual([
        { command: "cmd1", type: "command" },
        { command: "cmd2", type: "command" },
      ]);
    });

    it("should parse -c flag commands", () => {
      const result = parseArguments(["-c", "cmd1", "-c", "cmd2"]);
      expect(result.mode).toBe("advanced");
      expect(result.commands).toEqual([
        { command: "cmd1", type: "command" },
        { command: "cmd2", type: "command" },
      ]);
    });

    it("should parse -c with optional names", () => {
      const result = parseArguments(["-c", "cmd1", "api", "-c", "cmd2", "web"]);
      expect(result.mode).toBe("advanced");
      expect(result.commands).toEqual([
        { command: "cmd1", type: "command", name: "api" },
        { command: "cmd2", type: "command", name: "web" },
      ]);
    });

    it("should parse -w workspace commands", () => {
      const result = parseArguments(["-w", "backend", "npm run dev"]);
      expect(result.mode).toBe("advanced");
      expect(result.commands).toEqual([
        { command: "npm run dev", target: "backend", type: "workspace" },
      ]);
    });

    it("should parse -w with optional name", () => {
      const result = parseArguments(["-w", "backend", "npm run dev", "api"]);
      expect(result.mode).toBe("advanced");
      expect(result.commands).toEqual([
        { command: "npm run dev", target: "backend", type: "workspace", name: "api" },
      ]);
    });

    it("should parse -s script commands", () => {
      const result = parseArguments(["-s", "backend", "dev"]);
      expect(result.mode).toBe("advanced");
      expect(result.commands).toEqual([{ target: "backend", script: "dev", type: "script" }]);
    });

    it("should parse -s with optional name", () => {
      const result = parseArguments(["-s", "backend", "dev", "api"]);
      expect(result.mode).toBe("advanced");
      expect(result.commands).toEqual([
        { target: "backend", script: "dev", type: "script", name: "api" },
      ]);
    });

    it("should parse mixed flags", () => {
      const result = parseArguments([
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
      expect(result.mode).toBe("advanced");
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
      expect(parseArguments(["--help"]).help).toBe(true);
      expect(parseArguments(["-h"]).help).toBe(true);
      expect(parseArguments(["--version"]).version).toBe(true);
      expect(parseArguments(["-V"]).version).toBe(true);
      expect(parseArguments(["workspaces"]).workspaces).toBe(true);
      expect(parseArguments(["ws"]).workspaces).toBe(true);
    });

    it("should parse migration commands", () => {
      expect(parseArguments(["check"]).migrate).toBe(true);
      expect(parseArguments(["check"]).dryRun).toBe(true);

      expect(parseArguments(["migrate"]).migrate).toBe(true);
      expect(parseArguments(["migrate"]).dryRun).toBeFalsy();

      expect(parseArguments(["migrate", "--dry-run"]).dryRun).toBe(true);
      expect(parseArguments(["migrate", "--yes"]).yes).toBe(true);
      expect(parseArguments(["migrate", "-y"]).yes).toBe(true);
    });

    it("parses clean with -y or --yes", () => {
      expect(parseArguments(["clean"]).yes).toBeFalsy();
      expect(parseArguments(["clean", "-y"])).toMatchObject({ clean: true, yes: true });
      expect(parseArguments(["clean", "--yes"])).toMatchObject({ clean: true, yes: true });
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
      const result = parseArguments(["", "cmd1", "", "cmd2"]);
      expect(result.mode).toBe("basic");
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
      const result = parseArguments(["cmd1", "cmd2", "cmd3"]);
      expect(result.mode).toBe("basic");
      expect(result.commands).toHaveLength(3);
    });

    it("should handle all flag variations", () => {
      // Test long forms
      const result1 = parseArguments(["--command", "cmd1"]);
      expect(result1.commands[0]?.type).toBe("command");

      const result2 = parseArguments(["--script", "backend", "dev"]);
      expect(result2.commands[0]?.type).toBe("script");

      const result3 = parseArguments(["--workspace", "backend", "npm test"]);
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
        const result = parseArguments([flag, "cmd1", "cmd2"]);
        expect(result.killOthers).toBe(true);
        expect(result.mode).toBe("basic");
        expect(result.commands).toEqual([
          { command: "cmd1", type: "command" },
          { command: "cmd2", type: "command" },
        ]);
      }
    });

    it("sets killOthers between and after flagged commands", () => {
      expect(parseArguments(["-c", "cmd1", "api", "-k", "-s", "web", "dev"])).toMatchObject({
        killOthers: true,
        commands: [
          { command: "cmd1", name: "api" },
          { target: "web", script: "dev" },
        ],
      });
      expect(parseArguments(["-c", "cmd1", "-k"]).killOthers).toBe(true);
    });

    it("leaves killOthers unset without the flag", () => {
      expect(parseArguments(["cmd1"]).killOthers).toBeUndefined();
    });

    it("needs a process to stop", () => {
      expect(() => parseArguments(["-k"])).toThrow("-k needs at least one process to run");
    });
  });

  describe("-d, --docker-compose", () => {
    it("runs each named Compose service, beside other processes", () => {
      for (const flag of ["-d", "--docker-compose"]) {
        const result = parseArguments([flag, "postgres", flag, "redis", "-s", "backend", "dev"]);
        expect(result.mode).toBe("advanced");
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
      expect(parseArguments(["-d", "postgres", "db", "-d", "redis"]).commands).toEqual([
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
        const result = parseArguments([flag, "postgres:16", flag, "redis", "-s", "backend", "dev"]);
        expect(result.mode).toBe("advanced");
        expect(result.commands).toEqual([
          { image: "postgres:16", env: [], type: "image" },
          { image: "redis", env: [], type: "image" },
          { target: "backend", script: "dev", type: "script" },
        ]);
      }
    });

    it("takes env values before the image and an optional name after it", () => {
      expect(
        parseArguments(["-i", "POSTGRES_PASSWORD=password", "PGPORT=5433", "postgres:16", "db"])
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
    const result = parseArguments([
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
    const readyOf = (check: string) =>
      parseArguments(["-c", "x", "--ready", check]).commands[0]?.ready;
    expect(readyOf("tcp:db:5432")).toEqual({ tcp: "db:5432" });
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
      expect(parseArguments(["npm run dev", flag])).toEqual({
        mode: "basic",
        commands: [],
        help: true,
      });
      expect(parseArguments(["-c", flag]).help).toBe(true);
      expect(parseArguments(["-c", "x", "web", flag]).help).toBe(true);
      expect(parseArguments(["-x", flag]).help).toBe(true);
    }
    for (const flag of ["--version", "-V"]) {
      expect(parseArguments(["npm run dev", flag]).version).toBe(true);
      expect(parseArguments(["-c", flag]).version).toBe(true);
    }
  });

  it("work after a subcommand", () => {
    expect(parseArguments(["logs", "web", "--help"]).help).toBe(true);
    expect(parseArguments(["migrate", "-h"]).help).toBe(true);
    expect(parseArguments(["clean", "-V"]).version).toBe(true);
  });
});

describe("--yes and --dry-run", () => {
  it("stop a call that runs processes", () => {
    for (const flag of ["--yes", "-y"]) {
      expect(() => parseArguments(["npm run dev", flag])).toThrow(
        `Option ${flag} works only with muxa migrate and muxa clean`,
      );
      expect(() => parseArguments(["-c", "x", flag])).toThrow(
        `Option ${flag} works only with muxa migrate and muxa clean`,
      );
    }
    expect(() => parseArguments(["--dry-run", "npm run dev"])).toThrow(
      "Option --dry-run works only with muxa migrate",
    );
  });
});

describe("workspaces", () => {
  it("takes no option and no argument", () => {
    expect(() => parseArguments(["ws", "-x"])).toThrow("Unknown option '-x'");
    expect(() => parseArguments(["workspaces", "--yes"])).toThrow("Unknown option '--yes'");
    expect(() => parseArguments(["ws", "api"])).toThrow("Unexpected argument: api");
  });
});
