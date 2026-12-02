import { spawnSync } from "node:child_process";
import * as net from "node:net";
import type { RunnerTask } from "./runner";

/** dekit's wire protocol version; the runner answers a hello of another version with `bye` */
const PROTOCOL = 1;
const CONTROL_FRAME = 0;
const RECONNECT_MS = 1000;

type WatchedTask = RunnerTask & { id: number };

/** The control messages of dekit's protocol that the `watch` request uses */
type ControlMessage =
  | { type: "hello" }
  | { type: "bye"; code: string; message?: string }
  | { type: "response"; id: number }
  | { type: "event"; name: "tasks"; params: { tasks: WatchedTask[] } }
  | { type: "event"; name: "task"; params: WatchedTask }
  | { type: "event"; name: "task-removed"; params: { id: number } }
  | { type: "event"; name: "folder" | "config-changed" };

export interface RunnerTaskHandlers {
  /** Every task of the runner, each time one changes */
  onChange(tasks: RunnerTask[]): void;
  /** The runner refused the watch, so no change comes again */
  onError(message: string): void;
  /** No connection: the runner stopped, or restarts and takes a reconnect */
  onClose?(): void;
}

/**
 * Report every task of the runner in `root` each time one changes, through the `watch` request on
 * the runner's socket, as dekit's screen gets them (ADR 0011). The runner sends the full list first,
 * at each connect too, so a change during a reconnect is not lost.
 */
export function watchRunnerTasks(dekit: string, root: string, handlers: RunnerTaskHandlers): void {
  let refused = false;

  const connect = () => {
    const socket = runnerSocket(dekit, root);
    if (!socket) {
      handlers.onClose?.();
      setTimeout(connect, RECONNECT_MS);
      return;
    }
    const tasks = new Map<number, WatchedTask>();
    let requestId = 0;
    let buffer = Buffer.alloc(0);
    const conn = net.connect(socket);
    const send = (message: object) => conn.write(frame(message));
    const watch = () => send({ type: "request", id: ++requestId, method: "watch" });

    const receive = (message: ControlMessage) => {
      if (message.type === "hello") watch();
      else if (message.type === "bye" && message.code === "upgrade") {
        // The runner hands this connection to its new image
        watch();
      } else if (message.type === "bye" && message.code !== "quit") {
        refused = true;
        handlers.onError(`dekit ${message.code}${message.message ? `: ${message.message}` : ""}`);
      } else if (message.type === "event" && apply(tasks, message)) {
        handlers.onChange([...tasks.values()]);
      }
    };

    conn.on("connect", () =>
      send({ type: "hello", protocol: PROTOCOL, version: "0", app: "muxad", features: [] }),
    );
    conn.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      // A frame is a big-endian u32 length, then a kind byte and the payload it counts
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32BE(0)) {
        const length = buffer.readUInt32BE(0);
        const kind = buffer[4];
        const payload = buffer.subarray(5, 4 + length).toString("utf8");
        buffer = buffer.subarray(4 + length);
        if (kind !== CONTROL_FRAME) continue;
        let message: ControlMessage;
        try {
          message = JSON.parse(payload) as ControlMessage;
        } catch {
          continue;
        }
        receive(message);
      }
    });
    conn.on("error", () => conn.destroy());
    conn.on("close", () => {
      handlers.onClose?.();
      if (!refused) setTimeout(connect, RECONNECT_MS);
    });
  };
  connect();
}

/** Apply a `watch` event; false for one that changes no task */
function apply(
  tasks: Map<number, WatchedTask>,
  event: Extract<ControlMessage, { type: "event" }>,
): boolean {
  switch (event.name) {
    case "tasks":
      tasks.clear();
      for (const task of event.params.tasks) tasks.set(task.id, task);
      return true;
    case "task":
      tasks.set(event.params.id, event.params);
      return true;
    case "task-removed":
      return tasks.delete(event.params.id);
    default:
      return false;
  }
}

function frame(message: object): Buffer {
  const payload = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(5);
  header.writeUInt32BE(payload.length + 1, 0);
  header[4] = CONTROL_FRAME;
  return Buffer.concat([header, payload]);
}

/** The socket of the runner in `root`, as `dekit runner status` names it, while the runner runs */
function runnerSocket(dekit: string, root: string): string | undefined {
  const result = spawnSync(dekit, ["-C", root, "runner", "status", "--json"], { encoding: "utf8" });
  try {
    return (JSON.parse(result.stdout) as { socket?: string }).socket;
  } catch {
    return undefined;
  }
}
