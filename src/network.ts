import type { FighterId, FrameInput, GameState, PlayerSlot, RulesPreset, StageId } from "./game/types";

export interface LobbyPlayer {
  slot: PlayerSlot;
  name: string;
  fighter: FighterId;
  ready: boolean;
  connected: boolean;
}

export interface LobbyState {
  room: string;
  host: PlayerSlot;
  stage: StageId;
  rules: RulesPreset;
  players: Array<LobbyPlayer | null>;
}

export interface MatchStart {
  seed: number;
  stage: StageId;
  rules: RulesPreset;
  fighters: [FighterId, FighterId];
  playerNames: [string, string];
}

type ServerMessage =
  | { type: "welcome"; slot: PlayerSlot; token: string; room: string; lobby: LobbyState }
  | { type: "lobby"; lobby: LobbyState }
  | { type: "start"; match: MatchStart }
  | { type: "input"; slot: PlayerSlot; frame: number; input: FrameInput }
  | { type: "snapshot"; slot: PlayerSlot; frame: number; state: GameState }
  | { type: "opponent-left"; graceSeconds: number }
  | { type: "opponent-returned" }
  | { type: "rematch"; ready: [boolean, boolean] }
  | { type: "error"; message: string }
  | { type: "pong" };

export interface RoomHandlers {
  onLobby?: (lobby: LobbyState) => void;
  onStart?: (match: MatchStart) => void;
  onDisconnect?: (graceSeconds: number) => void;
  onReconnect?: () => void;
  onRematch?: (ready: [boolean, boolean]) => void;
  onError?: (message: string) => void;
}

function socketUrl(path: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${path}`;
}

function cleanCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 5);
}

export class OnlineRoom {
  readonly room: string;
  slot: PlayerSlot = 0;
  token = "";
  lobby: LobbyState | null = null;
  handlers: RoomHandlers = {};
  private socket: WebSocket | null = null;
  private remoteInputs = new Map<number, FrameInput>();
  private lastRemote: FrameInput = { bits: 0, pressed: 0 };
  private pendingSnapshot: GameState | null = null;
  private lastSnapshotFrame = -1;
  private pingTimer = 0;
  private intentionallyClosed = false;
  private reconnecting = false;
  private name = "PLAYER";

  private constructor(room: string) {
    this.room = cleanCode(room);
  }

  static async connect(room: string, name: string, create: boolean): Promise<OnlineRoom> {
    const session = new OnlineRoom(room);
    await session.open(name, create);
    return session;
  }

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  updateLobby(update: { fighter?: FighterId; stage?: StageId; rules?: RulesPreset; ready?: boolean }): void {
    this.send({ type: "lobby-update", ...update });
  }

  sendInput(frame: number, input: FrameInput): void {
    this.send({ type: "input", frame, input });
  }

  inputForFrame(frame: number): FrameInput {
    const exact = this.remoteInputs.get(frame);
    if (exact) {
      this.lastRemote = exact;
      this.remoteInputs.delete(frame);
      return exact;
    }
    let latestFrame = -1;
    let latest: FrameInput | null = null;
    for (const [candidateFrame, candidate] of this.remoteInputs) {
      if (candidateFrame <= frame && candidateFrame > latestFrame) {
        latestFrame = candidateFrame;
        latest = candidate;
      }
    }
    if (latest) {
      for (const candidateFrame of this.remoteInputs.keys()) if (candidateFrame <= latestFrame) this.remoteInputs.delete(candidateFrame);
      this.lastRemote = latest;
      return latest;
    }
    return { bits: this.lastRemote.bits, pressed: 0 };
  }

  sendSnapshot(state: GameState): void {
    if (this.slot !== 0 || (state.phase !== "finished" && state.frame % 20 !== 0)) return;
    if (this.lastSnapshotFrame === state.frame) return;
    this.lastSnapshotFrame = state.frame;
    this.send({ type: "snapshot", frame: state.frame, state });
  }

  takeSnapshot(maxFrame = Number.MAX_SAFE_INTEGER): GameState | null {
    if (this.pendingSnapshot && this.pendingSnapshot.frame > maxFrame) return null;
    const snapshot = this.pendingSnapshot;
    this.pendingSnapshot = null;
    return snapshot;
  }

  requestRematch(ready: boolean): void {
    this.send({ type: "rematch", ready });
  }

  close(): void {
    this.intentionallyClosed = true;
    window.clearInterval(this.pingTimer);
    this.socket?.close(1000, "leaving");
    this.socket = null;
  }

  private async open(name: string, create: boolean): Promise<void> {
    this.name = name;
    const key = `blastbound-token-${this.room}`;
    const previousToken = localStorage.getItem(key) ?? "";
    const params = new URLSearchParams({
      name: name.trim().slice(0, 18) || "PLAYER",
      create: create ? "1" : "0",
      token: previousToken,
    });
    const socket = new WebSocket(socketUrl(`/api/rooms/${this.room}?${params}`));
    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      let welcomed = false;
      const timeout = window.setTimeout(() => {
        socket.close();
        reject(new Error("The room server did not answer."));
      }, 9000);
      socket.addEventListener("open", () => undefined, { once: true });
      socket.addEventListener("error", () => {
        window.clearTimeout(timeout);
        reject(new Error("Online rooms are unavailable in this preview."));
      }, { once: true });
      socket.addEventListener("close", (event) => {
        if (!welcomed) {
          window.clearTimeout(timeout);
          reject(new Error(event.reason || "Room not found or unavailable."));
        }
      }, { once: true });
      socket.addEventListener("message", (event) => {
        let message: ServerMessage;
        try { message = JSON.parse(String(event.data)) as ServerMessage; }
        catch { return; }
        if (message.type === "welcome") {
          welcomed = true;
          window.clearTimeout(timeout);
          this.slot = message.slot;
          this.token = message.token;
          this.lobby = message.lobby;
          localStorage.setItem(key, message.token);
          resolve();
        }
      });
    });

    socket.addEventListener("message", this.onMessage);
    socket.addEventListener("close", () => {
      window.clearInterval(this.pingTimer);
      if (!this.intentionallyClosed) void this.tryReconnect();
    });
    this.pingTimer = window.setInterval(() => this.send({ type: "ping", at: Date.now() }), 15_000);
  }

  private onMessage = (event: MessageEvent): void => {
    let message: ServerMessage;
    try { message = JSON.parse(String(event.data)) as ServerMessage; }
    catch { return; }
    if (message.type === "lobby") {
      this.lobby = message.lobby;
      this.handlers.onLobby?.(message.lobby);
    } else if (message.type === "start") {
      this.remoteInputs.clear();
      this.lastRemote = { bits: 0, pressed: 0 };
      this.pendingSnapshot = null;
      this.lastSnapshotFrame = -1;
      this.handlers.onStart?.(message.match);
    } else if (message.type === "input" && message.slot !== this.slot) {
      this.remoteInputs.set(message.frame, message.input);
      for (const oldFrame of this.remoteInputs.keys()) if (oldFrame < message.frame - 180) this.remoteInputs.delete(oldFrame);
    } else if (message.type === "snapshot" && message.slot !== this.slot && this.slot === 1) {
      this.pendingSnapshot = message.state;
    } else if (message.type === "opponent-left") {
      this.handlers.onDisconnect?.(message.graceSeconds);
    } else if (message.type === "opponent-returned") {
      this.handlers.onReconnect?.();
    } else if (message.type === "rematch") {
      this.handlers.onRematch?.(message.ready);
    } else if (message.type === "error") {
      this.handlers.onError?.(message.message);
    }
  };

  private send(message: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private async tryReconnect(): Promise<void> {
    if (this.reconnecting || this.intentionallyClosed) return;
    this.reconnecting = true;
    this.handlers.onDisconnect?.(20);
    const deadline = Date.now() + 19_000;
    let attempt = 0;
    while (!this.intentionallyClosed && Date.now() < deadline) {
      const delay = Math.min(3_000, 450 + attempt * 450);
      await new Promise((resolve) => window.setTimeout(resolve, delay));
      try {
        await this.open(this.name, false);
        this.reconnecting = false;
        this.handlers.onReconnect?.();
        if (this.lobby) this.handlers.onLobby?.(this.lobby);
        return;
      } catch {
        attempt += 1;
      }
    }
    this.reconnecting = false;
    if (!this.intentionallyClosed) this.handlers.onError?.("Couldn’t reconnect. The room slot expired.");
  }
}

export function makeRoomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}
