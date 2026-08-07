import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { Miniflare, NoOpLog } from "miniflare";

let miniflare: Miniflare;
let baseUrl: URL;

beforeAll(async () => {
  const result = await build({
    entryPoints: ["worker/index.ts"],
    absWorkingDir: process.cwd(),
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    external: ["cloudflare:workers"],
  });
  const script = new TextDecoder().decode(result.outputFiles[0]!.contents);
  miniflare = new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2026-08-07",
    durableObjects: { ROOMS: { className: "GameRoom", useSQLite: true } },
    serviceBindings: { ASSETS: () => new Response("asset") },
    log: new NoOpLog(),
  });
  baseUrl = await miniflare.ready;
}, 20_000);

afterAll(async () => {
  await miniflare?.dispose();
});

function connect(path: string): Promise<{ socket: WebSocket; messages: unknown[] }> {
  const url = new URL(path, baseUrl);
  url.protocol = "ws:";
  const socket = new WebSocket(url);
  const messages: unknown[] = [];
  socket.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data)) as unknown));
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("WebSocket did not open")), 5_000);
    socket.addEventListener("open", () => { clearTimeout(timeout); resolve({ socket, messages }); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timeout); reject(new Error("WebSocket connection failed")); }, { once: true });
  });
}

async function waitFor<T extends { type?: string }>(messages: unknown[], type: string): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < 5_000) {
    const found = messages.find((message) => (message as { type?: string }).type === type);
    if (found) return found as T;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${type}`);
}

describe("private room Durable Object", () => {
  it("serves a health response", async () => {
    const response = await miniflare.dispatchFetch("http://blastbound.test/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, service: "blastbound-rooms" });
  });

  it("hosts, joins, readies, starts, and relays inputs", async () => {
    const host = await connect("/api/rooms/TST42?create=1&name=HOST");
    const hostWelcome = await waitFor<{ type: "welcome"; slot: number; token: string }>(host.messages, "welcome");
    expect(hostWelcome.slot).toBe(0);
    expect(hostWelcome.token).toBeTruthy();

    const guest = await connect("/api/rooms/TST42?create=0&name=GUEST");
    const guestWelcome = await waitFor<{ type: "welcome"; slot: number; token: string }>(guest.messages, "welcome");
    expect(guestWelcome.slot).toBe(1);

    host.socket.send(JSON.stringify({ type: "lobby-update", fighter: "nyx", stage: "null-shrine", rules: "competitive", ready: true }));
    guest.socket.send(JSON.stringify({ type: "lobby-update", fighter: "kora", ready: true }));
    const start = await waitFor<{ type: "start"; match: { fighters: string[]; stage: string; rules: string } }>(guest.messages, "start");
    expect(start.match).toMatchObject({ fighters: ["nyx", "kora"], stage: "null-shrine", rules: "competitive" });

    host.socket.send(JSON.stringify({ type: "input", frame: 12, input: { bits: 34, pressed: 32 } }));
    const relayed = await waitFor<{ type: "input"; slot: number; frame: number; input: { bits: number } }>(guest.messages, "input");
    expect(relayed).toMatchObject({ slot: 0, frame: 12, input: { bits: 34 } });

    guest.socket.close();
    await waitFor(host.messages, "opponent-left");
    const returned = await connect(`/api/rooms/TST42?create=0&name=GUEST&token=${encodeURIComponent(guestWelcome.token)}`);
    const returnWelcome = await waitFor<{ type: "welcome"; slot: number }>(returned.messages, "welcome");
    expect(returnWelcome.slot).toBe(1);
    await waitFor(host.messages, "opponent-returned");

    host.socket.close();
    returned.socket.close();
  }, 15_000);
});
