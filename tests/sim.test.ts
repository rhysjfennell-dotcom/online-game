import { describe, expect, it } from "vitest";
import { InputBit, type FighterId, type FrameInput, type GameState, type MatchOptions } from "../src/game/types";
import { createGame, EMPTY_INPUT, stateChecksum, stepGame } from "../src/game/sim";

const baseOptions: MatchOptions = {
  fighters: ["jett", "rook"],
  stage: "neon-apex",
  rules: "competitive",
  seed: 424242,
};

function playingState(options: Partial<MatchOptions> = {}): GameState {
  const state = createGame({ ...baseOptions, ...options });
  state.phase = "playing";
  state.countdown = 0;
  return state;
}

function input(bits: number, pressed = bits): FrameInput {
  return { bits, pressed };
}

describe("BLASTBOUND deterministic simulation", () => {
  it("produces the same checksum for the same seed and inputs", () => {
    const first = playingState();
    const second = playingState();
    for (let frame = 0; frame < 420; frame += 1) {
      const left = frame % 90 < 45 ? InputBit.Right : InputBit.Left;
      const p0 = input(left | (frame % 80 === 0 ? InputBit.Jump : 0), frame % 80 === 0 ? InputBit.Jump : 0);
      const p1 = input(frame % 120 < 60 ? InputBit.Left : InputBit.Right, 0);
      stepGame(first, [p0, p1]);
      stepGame(second, [p0, p1]);
    }
    expect(stateChecksum(first)).toBe(stateChecksum(second));
    expect(first).toEqual(second);
  });

  it("runs the countdown and announces go", () => {
    const state = createGame(baseOptions);
    let sawGo = false;
    for (let frame = 0; frame < 180; frame += 1) {
      stepGame(state, [EMPTY_INPUT, EMPTY_INPUT]);
      sawGo ||= state.eventLog.some((event) => event.type === "go");
    }
    expect(state.phase).toBe("playing");
    expect(sawGo).toBe(true);
  });

  it("connects a close-range directional attack", () => {
    const state = playingState();
    state.players[0].x = 600;
    state.players[1].x = 645;
    state.players[0].y = state.players[1].y = 570;
    state.players[0].grounded = state.players[1].grounded = true;
    state.players[0].platformId = state.players[1].platformId = "main";
    stepGame(state, [input(InputBit.Right | InputBit.Attack), EMPTY_INPUT]);
    for (let frame = 0; frame < 15; frame += 1) stepGame(state, [input(InputBit.Right, 0), EMPTY_INPUT]);
    expect(state.players[1].damage).toBeGreaterThan(0);
    expect(state.players[0].stats.hits).toBe(1);
    expect(state.players[1].mode).toBe("hitstun");
  });

  it("creates and resolves a fighter projectile", () => {
    const state = playingState();
    state.players[0].x = 400;
    state.players[1].x = 720;
    state.players[0].y = state.players[1].y = 570;
    stepGame(state, [input(InputBit.Special), EMPTY_INPUT]);
    for (let frame = 0; frame < 12; frame += 1) stepGame(state, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(state.projectiles).toHaveLength(1);
    for (let frame = 0; frame < 40 && state.players[1].damage === 0; frame += 1) stepGame(state, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(state.players[1].damage).toBeGreaterThan(0);
  });

  it("takes a stock at the blast zone and respawns", () => {
    const state = playingState();
    state.players[1].x = 1500;
    stepGame(state, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(state.players[1].stocks).toBe(2);
    expect(state.players[1].mode).toBe("respawn");
    expect(state.eventLog.some((event) => event.type === "ko")).toBe(true);
  });

  it("starts sudden death on a tied timeout", () => {
    const state = playingState();
    state.timerFrames = 1;
    stepGame(state, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(state.phase).toBe("sudden-death");
    expect(state.players[0].damage).toBe(120);
    expect(state.players[1].damage).toBe(120);
    expect(state.players[0].stocks).toBe(1);
  });

  it("spawns casual powerups on schedule", () => {
    const state = playingState({ rules: "casual" });
    state.nextPowerupFrame = 0;
    stepGame(state, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(state.powerups).toHaveLength(1);
    expect(["guard", "repair", "overdrive", "jump"]).toContain(state.powerups[0]!.kind);
  });

  it.each(["jett", "rook", "nyx", "kora"] as FighterId[])("executes %s's signature projectile", (fighter) => {
    const state = playingState({ fighters: [fighter, "rook"] });
    state.players[0].x = 360;
    state.players[0].y = 570;
    stepGame(state, [input(InputBit.Special), EMPTY_INPUT]);
    for (let frame = 0; frame < 22; frame += 1) stepGame(state, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(state.projectiles[0]?.fighter).toBe(fighter);
  });

  it("survives a long randomized casual match without invalid physics", () => {
    const state = playingState({ fighters: ["nyx", "kora"], stage: "scrapworks", rules: "casual" });
    let random = 0x1234abcd;
    let previous: [number, number] = [0, 0];
    for (let frame = 0; frame < 12_000 && state.phase !== "finished"; frame += 1) {
      const masks: [number, number] = [0, 0];
      for (const slot of [0, 1] as const) {
        random ^= random << 13; random ^= random >>> 17; random ^= random << 5; random >>>= 0;
        const horizontal = random % 3;
        if (horizontal === 0) masks[slot] |= InputBit.Left;
        if (horizontal === 2) masks[slot] |= InputBit.Right;
        if (random % 83 === 0) masks[slot] |= InputBit.Jump;
        if (random % 47 === 0) masks[slot] |= InputBit.Attack;
        if (random % 71 === 0) masks[slot] |= InputBit.Special;
        if (random % 127 === 0) masks[slot] |= InputBit.Dodge;
        if (random % 5 === 0) masks[slot] |= random % 2 ? InputBit.Up : InputBit.Down;
      }
      stepGame(state, [input(masks[0], masks[0] & ~previous[0]), input(masks[1], masks[1] & ~previous[1])]);
      previous = masks;
      for (const player of state.players) {
        expect(Number.isFinite(player.x)).toBe(true);
        expect(Number.isFinite(player.y)).toBe(true);
        expect(Number.isFinite(player.damage)).toBe(true);
      }
      expect(state.projectiles.length).toBeLessThanOrEqual(4);
      expect(state.powerups.length).toBeLessThanOrEqual(1);
    }
    expect(state.frame).toBeGreaterThan(120);
  });
});
