import * as net from "node:net";
import * as path from "node:path";
import { createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it } from "vitest";
import { watchRunnerTasks } from "./events";

/** A frame of dekit's protocol: its length, its kind, and the text */
function frame(text: string, kind = 0): Buffer {
  const header = Buffer.alloc(5);
  header.writeUInt32BE(Buffer.byteLength(text) + 1, 0);
  header[4] = kind;
  return Buffer.concat([header, Buffer.from(text)]);
}

let closeAll: (() => void)[] = [];
afterEach(() => {
  for (const close of closeAll) close();
  closeAll = [];
  deleteCreatedDirs();
});

/** A runner's socket that keeps each request it gets and sends what the test gives */
async function runnerSocket() {
  // Short, because the path of a socket holds about 100 characters
  const socket = path.join(createTempDir("ev"), "s");
  const connections: net.Socket[] = [];
  const requests: string[] = [];
  const server = net.createServer((connection) => {
    connections.push(connection);
    let buffer = Buffer.alloc(0);
    connection.on("error", () => {});
    connection.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32BE(0)) {
        const end = 4 + buffer.readUInt32BE(0);
        const { type, method } = JSON.parse(buffer.subarray(5, end).toString());
        requests.push(method ?? type);
        buffer = buffer.subarray(end);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  closeAll.push(() => {
    server.close();
    for (const connection of connections) connection.destroy();
  });
  return {
    socket,
    connections,
    requests,
    send: (...messages: object[]) =>
      connections.at(-1)?.write(Buffer.concat(messages.map((each) => frame(JSON.stringify(each))))),
    write: (bytes: Buffer) => connections.at(-1)?.write(bytes),
  };
}

const task = (id: number, state: string) => ({ id, path: `task-${id}`, state, spec: {} });
const tasks = (...list: object[]) => ({ type: "event", name: "tasks", params: { tasks: list } });

/** A watch, with the states of the tasks at each change and the errors */
function watch(socketOf: () => string | undefined) {
  const changes: string[] = [];
  const errors: string[] = [];
  const end = watchRunnerTasks(socketOf, {
    onChange: (all) => changes.push(all.map(({ path, state }) => `${path} ${state}`).join(", ")),
    onError: (message) => errors.push(message),
  });
  closeAll.push(end);
  return { changes, errors, end };
}

async function watchedRunner() {
  const runner = await runnerSocket();
  const watched = watch(() => runner.socket);
  await waitUntil(() => runner.requests.length === 1, "the watch says hello");
  runner.send({ type: "hello" });
  await waitUntil(() => runner.requests.length === 2, "the watch asks for the tasks");
  return { runner, ...watched };
}

describe("watchRunnerTasks", () => {
  it("gives every task at each change, and nothing for an event that changes none", async () => {
    const { runner, changes } = await watchedRunner();
    expect(runner.requests).toEqual(["hello", "watch"]);

    runner.send(
      { type: "response", id: 1 },
      tasks(task(1, "ready"), task(2, "idle")),
      { type: "event", name: "task", params: task(2, "starting") },
      { type: "event", name: "folder" },
      { type: "event", name: "task-removed", params: { id: 7 } },
      { type: "event", name: "task-removed", params: { id: 1 } },
    );

    await waitUntil(() => changes.length === 3, "three changes");
    expect(changes).toEqual([
      "task-1 ready, task-2 idle",
      "task-1 ready, task-2 starting",
      "task-2 starting",
    ]);
  });

  it("reads a message that comes in parts, and passes over a screen's frame and a broken one", async () => {
    const { runner, changes } = await watchedRunner();
    const message = frame(JSON.stringify(tasks(task(1, "ready"))));

    runner.write(
      Buffer.concat([
        frame(JSON.stringify(tasks()), 1),
        frame("{ broken"),
        message.subarray(0, 20),
      ]),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(changes).toEqual([]);
    runner.write(message.subarray(20));

    await waitUntil(() => changes.length === 1, "the change");
    expect(changes).toEqual(["task-1 ready"]);
  });

  it("asks again on the same connection when the runner hands it to a new version", async () => {
    const { runner, errors } = await watchedRunner();
    runner.send({ type: "bye", code: "upgrade" });
    await waitUntil(() => runner.requests.length === 3, "the watch asks again");
    expect(runner.requests.at(-1)).toBe("watch");
    expect(runner.connections).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it.each([
    [
      { type: "bye", code: "version", message: "speaks protocol 2" },
      "dekit version: speaks protocol 2",
    ],
    [{ type: "bye", code: "version" }, "dekit version"],
  ])("gives the reason of a refusal, and connects no more: %j", async (bye, reason) => {
    const { runner, errors } = await watchedRunner();
    runner.send(bye);
    runner.connections[0]?.end();
    await waitUntil(() => errors.length > 0, "the refusal");
    expect(errors).toEqual([reason]);
    // Longer than the wait before a reconnect
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(runner.connections).toHaveLength(1);
  });

  it("connects again after the runner quits, and once a runner is there", async () => {
    const runner = await runnerSocket();
    const sockets = [undefined, path.join(path.dirname(runner.socket), "gone"), runner.socket];
    const { errors } = watch(() => (sockets.length > 1 ? sockets.shift() : sockets[0]));
    await waitUntil(() => runner.requests.length === 1, "the first connection");

    runner.send({ type: "bye", code: "quit" });
    runner.connections[0]?.end();

    await waitUntil(() => runner.connections.length === 2, "the second connection");
    expect(errors).toEqual([]);
  });

  it("gives no change and connects no more once ended, also from the handler of a change", async () => {
    const runner = await runnerSocket();
    const changes: number[] = [];
    const end = watchRunnerTasks(() => runner.socket, {
      onChange: (all) => {
        changes.push(all.length);
        end();
      },
      onError: () => {},
    });
    await waitUntil(() => runner.requests.length === 1, "the watch says hello");
    runner.send(tasks(task(1, "ready")), tasks(task(1, "idle")));
    await waitUntil(() => changes.length > 0, "the change");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(changes).toEqual([1]);
    expect(runner.connections).toHaveLength(1);
  });
});
