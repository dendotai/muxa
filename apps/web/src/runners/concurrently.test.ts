import { describe, expect, it } from "vitest";
import { createSimulatedScreen, requestLine, rowText } from "../simulated-screen";
import {
  concurrentlyCommand,
  entered,
  interrupted,
  prefixOf,
  printed,
  startedStream,
  streamLineText,
} from "./concurrently";
import { createProjectRunner } from "./store";

describe("the stream of concurrently", () => {
  it("names each program in square brackets, as the -n of its command does", () => {
    expect(concurrentlyCommand).toBe(
      "concurrently -n api,web,db -c blue,green,yellow 'bun run --cwd api dev' 'bun run --cwd web dev' 'docker compose up postgres'",
    );
    expect([prefixOf("api"), prefixOf("web"), prefixOf("database")]).toEqual([
      "[api]",
      "[web]",
      "[db]",
    ]);
  });

  it("starts with the typed command and the first lines of the three programs, mixed", () => {
    expect(startedStream().lines.map(streamLineText)).toEqual([
      "$ bun run dev",
      "[db] Attaching to postgres-1",
      "[api] $ tsx watch src/server.ts",
      "[web] $ vite",
      "[db] postgres-1  | 2026-01-31 09:30:00.410 UTC [1] LOG:  starting PostgreSQL 18.1",
      "[web]   VITE  ready in 312 ms",
      '[db] postgres-1  | 2026-01-31 09:30:00.418 UTC [1] LOG:  listening on IPv4 address "0.0.0.0", port 5432',
      "[web] ",
      "[web]   ➜  Local:   http://localhost:5173/",
      "[db] postgres-1  | 2026-01-31 09:30:00.430 UTC [1] LOG:  database system is ready to accept connections",
      "[api] ready  api listening on http://localhost:3000",
      "[api] db     connected to postgres://localhost:5432/shop",
      "[web] GET / 200 in 12ms",
      "[api] GET /api/products 200",
      "[api] GET /api/cart 200",
    ]);
  });

  it("adds every line in the order printed, each with its program's prefix", () => {
    const stream = printed(
      startedStream(),
      [
        { program: "database", row: [{ text: "ERROR:  no" }] },
        { program: "api", row: requestLine("POST", "/api/cart", 500) },
        { program: "web", row: [{ text: "GET / 200 in 4ms" }] },
      ],
      6504,
    );
    expect(stream.lines.slice(-3).map(streamLineText)).toEqual([
      "[db] postgres-1  | 2026-01-31 09:30:06.902 UTC [72] ERROR:  no",
      "[api] POST /api/cart 500",
      "[web] GET / 200 in 4ms",
    ]);
    // A line keeps the colours its program prints it in
    expect(stream.lines.at(-2)?.row.at(-1)).toMatchObject({ text: "500", color: "#ffa198" });
  });

  it("gets ^C and the prompt at Ctrl-C, with no line of concurrently, and then the typed command", () => {
    const stopped = interrupted(startedStream());
    expect(stopped.lines.at(-1)).toEqual({ row: [{ text: "^C" }] });
    expect(stopped.prompt).toBe(true);
    const again = entered(stopped, "bun run dev");
    expect(again.lines.slice(-2).map(streamLineText)).toEqual(["^C", "$ bun run dev"]);
    expect(again.prompt).toBe(false);
  });
});

describe("the runner of the sample project", () => {
  const page = () => {
    let now = 0;
    const screen = createSimulatedScreen();
    const runner = createProjectRunner({ screen, now: () => now });
    const apiLines = () => (screen.get().processes[0]?.output ?? []).map(rowText);
    return {
      screen,
      runner,
      apiLines,
      wait(milliseconds: number) {
        now += milliseconds;
      },
    };
  };
  const request = [{ program: "api" as const, row: requestLine("GET", "/api/cart", 200) }];

  it("is muxa at a visit: the programs are the processes of the screen, and print there", () => {
    const { screen, runner, apiLines } = page();
    expect(runner.get()).toEqual({ runner: "muxa" });
    expect(runner.isFirst()).toBe(true);
    const before = apiLines().length;
    runner.print(request);
    expect(apiLines()).toHaveLength(before + 1);
    screen.dispatch({ type: "stop" });
    expect(runner.running()).toEqual({ api: false, web: true, database: true });
  });

  it("runs all three programs under concurrently, whatever the screen holds, and prints into the stream", () => {
    const { screen, runner, apiLines, wait } = page();
    screen.dispatch({ type: "stop" });
    const before = apiLines().length;
    runner.startConcurrently();
    expect(runner.isFirst()).toBe(false);
    expect(runner.running()).toEqual({ api: true, web: true, database: true });
    wait(1000);
    runner.print([{ program: "database", row: [{ text: "LOG:  checkpoint starting: time" }] }]);
    runner.print(request);
    expect(runner.get().stream?.lines.slice(-2).map(streamLineText)).toEqual([
      "[db] postgres-1  | 2026-01-31 09:30:01.398 UTC [1] LOG:  checkpoint starting: time",
      "[api] GET /api/cart 200",
    ]);
    expect(apiLines()).toHaveLength(before);
  });

  it("opens a terminal that waits at its prompt, with every program stopped and nothing printed", () => {
    const { runner, apiLines } = page();
    const before = apiLines().length;
    runner.startConcurrently();
    runner.openTerminal();
    expect(runner.get()).toEqual({ runner: "concurrently", stream: { lines: [], prompt: true } });
    expect(runner.isFirst()).toBe(false);
    expect(runner.running()).toEqual({ api: false, web: false, database: false });
    runner.print(request);
    runner.interrupt();
    expect(runner.get().stream).toEqual({ lines: [], prompt: true });
    expect(apiLines()).toHaveLength(before);
  });

  it("starts concurrently in a terminal that waited, from the typed command on", () => {
    const { runner } = page();
    runner.openTerminal();
    runner.startConcurrently();
    expect(runner.get().stream?.prompt).toBe(false);
    expect(runner.get().stream?.lines.map(streamLineText)[0]).toBe("$ bun run dev");
    expect(runner.running()).toEqual({ api: true, web: true, database: true });
  });

  it("stops every program at Ctrl-C, and a stopped program prints nothing", () => {
    const { runner } = page();
    runner.startConcurrently();
    runner.interrupt();
    expect(runner.running()).toEqual({ api: false, web: false, database: false });
    const lineCount = runner.get().stream?.lines.length;
    runner.print(request);
    expect(runner.get().stream?.lines).toHaveLength(lineCount ?? 0);
  });

  it("starts muxa anew in the terminal's place, and a reset leaves the screen to its own reset", () => {
    const { screen, runner } = page();
    screen.dispatch({ type: "stop" });
    runner.startConcurrently();
    let changes = 0;
    runner.subscribe(() => changes++);
    runner.startMuxa();
    expect(runner.get()).toEqual({ runner: "muxa" });
    expect(runner.running()).toEqual({ api: true, web: true, database: true });
    expect(changes).toBe(1);
    runner.startConcurrently();
    screen.dispatch({ type: "stop" });
    runner.reset();
    expect(runner.isFirst()).toBe(true);
    expect(runner.running().api).toBe(false);
  });
});
