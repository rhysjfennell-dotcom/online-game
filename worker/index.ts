import { DurableObject } from "cloudflare:workers";
import type { FighterId, FrameInput, GameState, PlayerSlot, RulesPreset, StageId } from "../src/game/types";

interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<GameRoom>;
}

interface StoredPlayer {
  token: string;
  name: string;
  fighter: FighterId;
  ready: boolean;
  lastSeen: number;
}

interface RoomData {
  room: string;
  createdAt: number;
  touchedAt: number;
  host: PlayerSlot;
  stage: StageId;
  rules: RulesPreset;
  players: [StoredPlayer | null, StoredPlayer | null];
  disconnectedAt: [number | null, number | null];
  rematch: [boolean, boolean];
  inMatch: boolean;
  matchNumber: number;
}

type ClientMessage =
  | { type: "lobby-update"; fighter?: FighterId; stage?: StageId; rules?: RulesPreset; ready?: boolean }
  | { type: "input"; frame: number; input: FrameInput }
  | { type: "snapshot"; frame: number; state: GameState }
  | { type: "rematch"; ready: boolean }
  | { type: "ping"; at: number };

const FIGHTERS = new Set<FighterId>(["jett", "rook", "nyx", "kora"]);
const STAGES = new Set<StageId>(["neon-apex", "scrapworks", "null-shrine", "storm-spire"]);
const RULES = new Set<RulesPreset>(["casual", "competitive"]);
const ROOM_LIFETIME_MS = 6 * 60 * 60 * 1000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "blastbound-rooms", now: Date.now() });
    }
    const match = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{5})$/i);
    if (match) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "WebSocket upgrade required." }, 426);
      const room = match[1]!.toUpperCase();
      const id = env.ROOMS.idFromName(room);
      const headers = new Headers(request.headers);
      headers.set("x-blastbound-room", room);
      return env.ROOMS.get(id).fetch(new Request(request, { headers }));
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
} satisfies ExportedHandler<Env>;

export class GameRoom extends DurableObject<Env> {
  private readonly state: DurableObjectState;
  private data: RoomData | null = null;
  private sockets = new Map<WebSocket, PlayerSlot>();
  private loading: Promise<void>;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    this.state = state;
    this.loading = this.state.blockConcurrencyWhile(async () => {
      this.data = await this.state.storage.get<RoomData>("room") ?? null;
      if (this.data && !this.data.disconnectedAt) this.data.disconnectedAt = [null, null];
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.loading;
    const url = new URL(request.url);
    const room = request.headers.get("x-blastbound-room") ?? "ROOM";
    const create = url.searchParams.get("create") === "1";
    const name = cleanName(url.searchParams.get("name") ?? "PLAYER");
    const token = cleanToken(url.searchParams.get("token") ?? "");

    if (!this.data) {
      if (!create) return new Response("Room not found.", { status: 404 });
      this.data = {
        room,
        createdAt: Date.now(),
        touchedAt: Date.now(),
        host: 0,
        stage: "neon-apex",
        rules: "casual",
        players: [null, null],
        disconnectedAt: [null, null],
        rematch: [false, false],
        inMatch: false,
        matchNumber: 0,
      };
    }

    let slot = this.slotForToken(token);
    if (create && slot === null && this.data.players.some(Boolean)) return new Response("Room code collision. Try another code.", { status: 409 });
    const reconnecting = slot !== null;
    if (slot === null) slot = this.data.players[0] ? this.data.players[1] ? null : 1 : 0;
    if (slot === null) return new Response("Room is full.", { status: 409 });

    const playerToken = reconnecting ? this.data.players[slot]!.token : crypto.randomUUID();
    const oldSocket = this.socketForSlot(slot);
    if (oldSocket) {
      this.sockets.delete(oldSocket);
      try { oldSocket.close(4001, "Reconnected elsewhere"); } catch { /* already closed */ }
    }
    this.data.players[slot] = {
      token: playerToken,
      name,
      fighter: this.data.players[slot]?.fighter ?? (slot === 0 ? "jett" : "rook"),
      ready: reconnecting ? this.data.players[slot]!.ready : false,
      lastSeen: Date.now(),
    };
    this.data.disconnectedAt[slot] = null;
    this.data.touchedAt = Date.now();
    await this.persist();

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    this.sockets.set(server, slot);
    server.addEventListener("message", (event) => void this.onMessage(server, event));
    server.addEventListener("close", () => void this.onClose(server));
    server.addEventListener("error", () => void this.onClose(server));
    server.send(JSON.stringify({ type: "welcome", slot, token: playerToken, room: this.data.room, lobby: this.publicLobby() }));
    this.broadcast({ type: reconnecting ? "opponent-returned" : "lobby", ...(reconnecting ? {} : { lobby: this.publicLobby() }) }, server);
    this.broadcastLobby();
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm(): Promise<void> {
    await this.loading;
    if (!this.data) return;
    const now = Date.now();
    for (const slot of [0, 1] as const) {
      const disconnectedAt = this.data.disconnectedAt[slot];
      if (disconnectedAt && now - disconnectedAt >= 20_000 && !this.socketForSlot(slot)) {
        this.data.players[slot] = null;
        this.data.disconnectedAt[slot] = null;
        this.data.rematch[slot] = false;
        this.data.inMatch = false;
      }
    }
    if (!this.data.players[0] && this.data.players[1]) this.data.host = 1;
    else if (this.data.players[0] && !this.data.players[1]) this.data.host = 0;
    if ((!this.data.players[0] && !this.data.players[1]) || (now - this.data.touchedAt >= ROOM_LIFETIME_MS && this.sockets.size === 0)) {
      await this.state.storage.deleteAll();
      this.data = null;
      return;
    }
    await this.persist();
    this.broadcastLobby();
  }

  private async onMessage(socket: WebSocket, event: MessageEvent): Promise<void> {
    const slot = this.sockets.get(socket);
    if (slot === undefined || !this.data || typeof event.data !== "string" || event.data.length > 70_000) return;
    let message: ClientMessage;
    try { message = JSON.parse(event.data) as ClientMessage; }
    catch { return this.send(socket, { type: "error", message: "Invalid room message." }); }

    const player = this.data.players[slot];
    if (!player) return;
    player.lastSeen = Date.now();
    this.data.touchedAt = Date.now();

    if (message.type === "lobby-update") {
      if (message.fighter && FIGHTERS.has(message.fighter)) player.fighter = message.fighter;
      if (typeof message.ready === "boolean") player.ready = message.ready;
      if (slot === this.data.host && message.stage && STAGES.has(message.stage)) this.data.stage = message.stage;
      if (slot === this.data.host && message.rules && RULES.has(message.rules)) this.data.rules = message.rules;
      this.data.inMatch = false;
      this.data.rematch = [false, false];
      await this.persist();
      this.broadcastLobby();
      if (this.bothReady()) await this.startMatch();
    } else if (message.type === "input") {
      if (!Number.isInteger(message.frame) || message.frame < 0 || !validInput(message.input)) return;
      this.broadcast({ type: "input", slot, frame: message.frame, input: message.input }, socket);
    } else if (message.type === "snapshot") {
      if (slot !== this.data.host || !Number.isInteger(message.frame) || !message.state || message.state.version !== 1) return;
      this.broadcast({ type: "snapshot", slot, frame: message.frame, state: message.state }, socket);
    } else if (message.type === "rematch") {
      this.data.rematch[slot] = Boolean(message.ready);
      await this.persist();
      this.broadcast({ type: "rematch", ready: this.data.rematch });
      if (this.data.rematch[0] && this.data.rematch[1] && this.data.players[0] && this.data.players[1]) await this.startMatch();
    } else if (message.type === "ping") {
      this.send(socket, { type: "pong" });
    }
  }

  private async startMatch(): Promise<void> {
    if (!this.data?.players[0] || !this.data.players[1]) return;
    this.data.inMatch = true;
    this.data.matchNumber += 1;
    this.data.rematch = [false, false];
    this.data.players[0].ready = false;
    this.data.players[1].ready = false;
    const seedArray = crypto.getRandomValues(new Uint32Array(1));
    const seed = (seedArray[0] ?? Date.now()) ^ this.data.matchNumber;
    await this.persist();
    this.broadcast({
      type: "start",
      match: {
        seed: seed >>> 0,
        stage: this.data.stage,
        rules: this.data.rules,
        fighters: [this.data.players[0].fighter, this.data.players[1].fighter],
        playerNames: [this.data.players[0].name, this.data.players[1].name],
      },
    });
  }

  private async onClose(socket: WebSocket): Promise<void> {
    const slot = this.sockets.get(socket);
    if (slot === undefined || !this.data) return;
    this.sockets.delete(socket);
    const player = this.data.players[slot];
    if (player) player.lastSeen = Date.now();
    this.data.disconnectedAt[slot] = Date.now();
    this.data.touchedAt = Date.now();
    await this.persist();
    this.broadcast({ type: "opponent-left", graceSeconds: 20 });
    this.broadcastLobby();
  }

  private bothReady(): boolean {
    return Boolean(this.data?.players[0]?.ready && this.data.players[1]?.ready && this.socketForSlot(0) && this.socketForSlot(1));
  }

  private publicLobby() {
    if (!this.data) throw new Error("Room not initialized");
    return {
      room: this.data.room,
      host: this.data.host,
      stage: this.data.stage,
      rules: this.data.rules,
      players: this.data.players.map((player, slot) => player ? {
        slot,
        name: player.name,
        fighter: player.fighter,
        ready: player.ready,
        connected: Boolean(this.socketForSlot(slot as PlayerSlot)),
      } : null),
    };
  }

  private broadcastLobby(): void {
    this.broadcast({ type: "lobby", lobby: this.publicLobby() });
  }

  private broadcast(message: unknown, except?: WebSocket): void {
    const payload = JSON.stringify(message);
    for (const socket of this.sockets.keys()) {
      if (socket === except || socket.readyState !== WebSocket.OPEN) continue;
      try { socket.send(payload); } catch { this.sockets.delete(socket); }
    }
  }

  private send(socket: WebSocket, message: unknown): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  private slotForToken(token: string): PlayerSlot | null {
    if (!token || !this.data) return null;
    if (this.data.players[0]?.token === token) return 0;
    if (this.data.players[1]?.token === token) return 1;
    return null;
  }

  private socketForSlot(slot: PlayerSlot): WebSocket | null {
    for (const [socket, socketSlot] of this.sockets) if (socketSlot === slot && socket.readyState === WebSocket.OPEN) return socket;
    return null;
  }

  private async persist(): Promise<void> {
    if (!this.data) return;
    await this.state.storage.put("room", this.data);
    const disconnectAlarms = this.data.disconnectedAt.filter((value): value is number => value !== null).map((value) => value + 20_000);
    const nextAlarm = Math.min(this.data.touchedAt + ROOM_LIFETIME_MS, ...disconnectAlarms);
    await this.state.storage.setAlarm(nextAlarm);
  }
}

function validInput(input: FrameInput): boolean {
  return Boolean(input && Number.isInteger(input.bits) && input.bits >= 0 && input.bits <= 255 && Number.isInteger(input.pressed) && input.pressed >= 0 && input.pressed <= 255);
}

function cleanName(value: string): string {
  return value.replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, 18) || "PLAYER";
}

function cleanToken(value: string): string {
  return value.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
