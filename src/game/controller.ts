import type { OnlineRoom } from "../network";
import { GameAudio } from "./audio";
import { InputManager } from "./input";
import { GameRenderer } from "./render";
import { cloneGameState, drainEvents, EMPTY_INPUT, stateChecksum, stepGame } from "./sim";
import { FIXED_DT, InputBit, type FrameInput, type GameState, type PlayerSlot } from "./types";

export type SessionMode = "local" | "training" | "online";

export interface SessionOptions {
  state: GameState;
  mode: SessionMode;
  renderer: GameRenderer;
  input: InputManager;
  audio: GameAudio;
  online?: OnlineRoom;
  trainingDummy?: "still" | "evade" | "fight";
  onState?: (state: GameState) => void;
  onFinish?: (state: GameState) => void;
}

interface InputHistory {
  frame: number;
  inputs: [FrameInput, FrameInput];
}

export class GameSession {
  state: GameState;
  paused = false;
  private readonly options: SessionOptions;
  private running = false;
  private raf = 0;
  private previousTime = performance.now();
  private accumulator = 0;
  private finishedNotified = false;
  private history: InputHistory[] = [];

  constructor(options: SessionOptions) {
    this.options = options;
    this.state = options.state;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.options.input.setActive(true);
    this.previousTime = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.options.input.setActive(false);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.accumulator = 0;
    this.previousTime = performance.now();
  }

  private loop = (time: number): void => {
    if (!this.running) return;
    const elapsed = Math.min(0.1, (time - this.previousTime) / 1000);
    this.previousTime = time;
    if (!this.paused) {
      this.accumulator += elapsed;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 6) {
        this.tick();
        this.accumulator -= FIXED_DT;
        steps += 1;
      }
      if (steps === 6) this.accumulator = 0;
    }
    this.options.renderer.render(this.state, time);
    this.raf = requestAnimationFrame(this.loop);
  };

  private tick(): void {
    if (this.options.mode === "online" && this.options.online?.slot === 1) this.reconcileSnapshot();
    const frame = this.state.frame;
    const inputs = this.collectInputs(frame);
    this.history.push({ frame, inputs });
    if (this.history.length > 240) this.history.shift();

    stepGame(this.state, inputs);
    const events = drainEvents(this.state);
    this.options.renderer.consume(events);
    this.options.audio.consume(events);

    if (this.options.mode === "online") this.options.online?.sendSnapshot(this.state);
    if (this.state.frame % 3 === 0 || events.length > 0) this.options.onState?.(this.state);
    if (this.state.phase === "finished" && !this.finishedNotified) {
      this.finishedNotified = true;
      this.options.onFinish?.(this.state);
    }
  }

  private collectInputs(frame: number): [FrameInput, FrameInput] {
    if (this.options.mode === "local") return [this.options.input.sample(0), this.options.input.sample(1)];
    if (this.options.mode === "training") return [this.options.input.sample(0), this.trainingInput(frame)];
    const online = this.options.online;
    if (!online) return [EMPTY_INPUT, EMPTY_INPUT];
    // Each online player uses the familiar Player 1 controls on their own device,
    // regardless of which synchronized match slot the room assigned them.
    const local = this.options.input.sample(0);
    online.sendInput(frame, local);
    const remote = online.inputForFrame(frame);
    return online.slot === 0 ? [local, remote] : [remote, local];
  }

  private trainingInput(frame: number): FrameInput {
    const behavior = this.options.trainingDummy ?? "evade";
    if (behavior === "still") return EMPTY_INPUT;
    const dummy = this.state.players[1];
    const player = this.state.players[0];
    let bits = 0;
    if (dummy.x < 260) bits |= InputBit.Right;
    if (dummy.x > 1020) bits |= InputBit.Left;
    if (dummy.y > 580 || (!dummy.grounded && dummy.y > 515)) bits |= InputBit.Up | InputBit.Special;
    if (behavior === "fight") {
      const distance = player.x - dummy.x;
      if (Math.abs(distance) > 90) bits |= distance > 0 ? InputBit.Right : InputBit.Left;
      if (Math.abs(distance) < 105) bits |= frame % 100 < 48 ? InputBit.Attack : InputBit.Special;
      if (frame % 173 === 0) bits |= InputBit.Jump;
    } else if (frame % 190 < 2 && Math.abs(player.x - dummy.x) < 140) {
      bits |= InputBit.Dodge;
    }
    const previous = this.history.at(-1)?.inputs[1].bits ?? 0;
    return { bits, pressed: bits & ~previous };
  }

  private reconcileSnapshot(): void {
    const snapshot = this.options.online?.takeSnapshot(this.state.frame);
    if (!snapshot || snapshot.frame > this.state.frame) return;
    const targetFrame = this.state.frame;
    const matchingHistory = this.history.filter((entry) => entry.frame >= snapshot.frame && entry.frame < targetFrame);
    if (snapshot.frame === targetFrame && stateChecksum(snapshot) === stateChecksum(this.state)) return;
    this.state = cloneGameState(snapshot);
    this.state.eventLog = [];
    for (const entry of matchingHistory) {
      stepGame(this.state, entry.inputs);
      this.state.eventLog = [];
    }
  }
}

export function localSlotLabel(slot: PlayerSlot): string {
  return slot === 0 ? "P1" : "P2";
}
