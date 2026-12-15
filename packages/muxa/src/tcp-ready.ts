import * as net from "node:net";
import { type ReadyCheck, type TcpTarget, tcpTarget } from "./parser";

/**
 * muxa's own program runs the check under this option, which is in no help text. dekit's own `tcp`
 * check passes at the first accepted connection, and Docker accepts connections on a published port
 * before the container listens, then closes them at once (#365).
 */
export const TCP_READY_OPTION = "--tcp-ready-check";

/** Docker closed every early connection within 45 ms; dekit ends a check that runs for 1 s */
const STAYS_OPEN_MS = 200;

/** The ready check dekit runs for a `tcp` one, where `program` starts muxa */
export function tcpReadyCheck(program: string[], target: string | number): { cmd: string[] } {
  return { cmd: [...program, TCP_READY_OPTION, String(target)] };
}

/** The `tcp` check as typed, when `check` is the command that `tcpReadyCheck` made of it */
export function typedTcpCheck(check: ReadyCheck): ReadyCheck {
  if (!("cmd" in check) || !Array.isArray(check.cmd)) return check;
  const [option, target] = check.cmd.slice(-2);
  return option === TCP_READY_OPTION && target !== undefined ? { tcp: target } : check;
}

/** Whether the server at `target`, as `--ready tcp:` takes it, keeps a connection open or sends data */
export async function tcpAnswers(target: string): Promise<boolean> {
  const parsed = tcpTarget(target);
  if (!parsed) return false;
  const { host = "localhost", port } = parsed;
  // A server can listen on one of the two alone, and another program on the other
  const hosts = host === "localhost" ? ["127.0.0.1", "::1"] : [host];
  const answers = hosts.map(async (address) => {
    if (!(await connectionHolds({ host: address, port }))) throw new Error("closed");
  });
  return Promise.any(answers).then(
    () => true,
    () => false,
  );
}

function connectionHolds({ host, port }: Required<TcpTarget>): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const end = (holds: boolean) => {
      resolve(holds);
      socket.destroy();
    };
    socket.on("connect", () => setTimeout(end, STAYS_OPEN_MS, true));
    socket.on("data", () => end(true));
    socket.on("error", () => end(false));
    socket.on("close", () => end(false));
  });
}
