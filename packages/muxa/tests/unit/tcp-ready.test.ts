import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { tcpAnswers } from "@/tcp-ready";

let servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  servers = [];
});

/** The port of a server on `host` that does `onConnection` with each connection */
async function listen(host: string, onConnection: (socket: Socket) => void): Promise<number> {
  const server = createServer(onConnection);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  return (server.address() as AddressInfo).port;
}

describe("tcpAnswers", () => {
  it("is true for a server that keeps the connection open and sends nothing", async () => {
    const port = await listen("127.0.0.1", () => {});
    expect(await tcpAnswers(`${port}`)).toBe(true);
    expect(await tcpAnswers(`127.0.0.1:${port}`)).toBe(true);
  });

  it("is true for a server on the IPv6 loopback alone", async () => {
    const port = await listen("::1", () => {});
    expect(await tcpAnswers(`${port}`)).toBe(true);
    expect(await tcpAnswers(`[::1]:${port}`)).toBe(true);
  });

  it("is true for a server that sends data and closes the connection", async () => {
    const port = await listen("127.0.0.1", (socket) => socket.end("hello"));
    expect(await tcpAnswers(`${port}`)).toBe(true);
  });

  it("is false for a port that accepts the connection and closes it at once", async () => {
    const port = await listen("127.0.0.1", (socket) => socket.end());
    expect(await tcpAnswers(`${port}`)).toBe(false);
  });

  it("is false for text that names no port", async () => {
    expect(await tcpAnswers("localhost")).toBe(false);
  });

  it("is false for a port where nothing listens", async () => {
    const port = await listen("127.0.0.1", () => {});
    await new Promise((resolve) => servers.pop()?.close(resolve));
    expect(await tcpAnswers(`${port}`)).toBe(false);
  });
});
