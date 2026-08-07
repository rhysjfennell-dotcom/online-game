import { FIGHTERS, STAGES } from "./data";
import { randomInt } from "./rng";
import {
  FIXED_DT,
  InputBit,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type FrameInput,
  type GameEvent,
  type GameState,
  type MatchOptions,
  type MoveDefinition,
  type PlatformDefinition,
  type PlayerSlot,
  type PlayerState,
  type PowerupKind,
  type ProjectileState,
  type Rect,
  type StageDefinition,
} from "./types";

export const EMPTY_INPUT: FrameInput = { bits: 0, pressed: 0 };

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

export function hasInput(input: FrameInput, bit: number): boolean {
  return (input.bits & bit) !== 0;
}

export function pressed(input: FrameInput, bit: number): boolean {
  return (input.pressed & bit) !== 0;
}

function makePlayer(slot: PlayerSlot, fighterId: MatchOptions["fighters"][number], name: string): PlayerState {
  return {
    slot,
    fighter: fighterId,
    name,
    x: 0,
    y: 0,
    previousY: 0,
    vx: 0,
    vy: 0,
    facing: slot === 0 ? 1 : -1,
    damage: 0,
    stocks: 3,
    mode: "normal",
    action: null,
    actionFrame: 0,
    effectTriggered: false,
    hasHit: false,
    hitstun: 0,
    invulnerable: 0,
    dodgeCooldown: 0,
    airJumps: 1,
    grounded: false,
    platformId: null,
    dropThrough: 0,
    respawnTimer: 0,
    counterFrames: 0,
    armorFrames: 0,
    shieldHits: 0,
    overdriveFrames: 0,
    bonusAirJumps: 0,
    colorVariant: slot,
    lastAttacker: null,
    staleMoves: [],
    stats: { damageDealt: 0, hits: 0, kos: 0, biggestHit: 0 },
  };
}

export function createGame(options: MatchOptions): GameState {
  const stage = STAGES[options.stage];
  const p0 = makePlayer(0, options.fighters[0], options.playerNames?.[0] ?? "PLAYER 1");
  const p1 = makePlayer(1, options.fighters[1], options.playerNames?.[1] ?? (options.training ? "TRAINING DUMMY" : "PLAYER 2"));
  p0.x = stage.spawns[0].x;
  p0.y = stage.spawns[0].y;
  p0.previousY = p0.y;
  p1.x = stage.spawns[1].x;
  p1.y = stage.spawns[1].y;
  p1.previousY = p1.y;

  return {
    version: 1,
    frame: 0,
    phase: "countdown",
    countdown: 180,
    timerFrames: options.training ? Number.MAX_SAFE_INTEGER : 4 * 60 * 60,
    suddenDeathFrames: 45 * 60,
    winner: null,
    stage: options.stage,
    rules: options.rules,
    hazardsEnabled: options.rules === "casual",
    powerupsEnabled: options.rules === "casual" && !options.training,
    players: [p0, p1],
    projectiles: [],
    powerups: [],
    hazard: { active: false, timer: 0, direction: 1, portalCooldowns: [0, 0] },
    seed: options.seed ?? ((Date.now() ^ 0x5f3759df) >>> 0),
    nextEntityId: 1,
    nextPowerupFrame: 25 * 60,
    freezeFrames: 0,
    training: options.training ?? false,
    screenShake: 0,
    eventLog: [],
  };
}

export function cloneGameState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function platformPosition(platform: PlatformDefinition, frame: number): Rect {
  let x = platform.x;
  let y = platform.y;
  if (platform.motion) {
    const phase = platform.motion.phase ?? 0;
    const offset = Math.sin(((frame + phase) / platform.motion.period) * Math.PI * 2) * platform.motion.amplitude;
    if (platform.motion.axis === "x") x += offset;
    else y += offset;
  }
  return { x, y, w: platform.w, h: platform.h };
}

export function playerHurtbox(player: PlayerState): Rect {
  const fighter = FIGHTERS[player.fighter];
  return {
    x: player.x - fighter.width / 2,
    y: player.y - fighter.height,
    w: fighter.width,
    h: fighter.height,
  };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function distanceSquared(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function worldHitbox(player: PlayerState, move: MoveDefinition): Rect | null {
  if (!move.hitbox) return null;
  const box = move.hitbox;
  const x = player.facing === 1 ? player.x + box.x : player.x - box.x - box.w;
  return { x, y: player.y + box.y, w: box.w, h: box.h };
}

function currentMove(player: PlayerState): MoveDefinition | null {
  if (!player.action) return null;
  return FIGHTERS[player.fighter].moves[player.action] ?? null;
}

function isMoveActive(player: PlayerState, move: MoveDefinition): boolean {
  return move.active > move.startup && player.actionFrame >= move.startup && player.actionFrame < move.active;
}

function beginAction(player: PlayerState, moveId: string): void {
  if (!FIGHTERS[player.fighter].moves[moveId]) return;
  player.mode = "action";
  player.action = moveId;
  player.actionFrame = 0;
  player.effectTriggered = false;
  player.hasHit = false;
}

function chooseNormal(player: PlayerState, input: FrameInput): string {
  const inAir = !player.grounded;
  if (hasInput(input, InputBit.Down)) return inAir ? "air-down" : "down";
  if (hasInput(input, InputBit.Up)) return inAir ? "air-up" : "up";
  if (hasInput(input, InputBit.Left) || hasInput(input, InputBit.Right)) return inAir ? "air-side" : "side";
  return inAir ? "air-neutral" : "jab";
}

function chooseSpecial(input: FrameInput): string {
  if (hasInput(input, InputBit.Down)) return "special-down";
  if (hasInput(input, InputBit.Up)) return "special-up";
  if (hasInput(input, InputBit.Left) || hasInput(input, InputBit.Right)) return "special-side";
  return "special-neutral";
}

function resetAirResources(player: PlayerState): void {
  player.airJumps = 1 + player.bonusAirJumps;
  player.bonusAirJumps = 0;
}

function moveWithPlatform(state: GameState, player: PlayerState): void {
  if (!player.platformId || !player.grounded) return;
  const platform = STAGES[state.stage].platforms.find((item) => item.id === player.platformId);
  if (!platform) return;
  const previous = platformPosition(platform, state.frame - 1);
  const current = platformPosition(platform, state.frame);
  player.x += current.x - previous.x;
  player.y = current.y;
  player.previousY = player.y;
}

function applyMovement(state: GameState, player: PlayerState, input: FrameInput): void {
  const fighter = FIGHTERS[player.fighter];
  const speedBoost = player.overdriveFrames > 0 ? 1.1 : 1;
  const maxSpeed = fighter.speed * speedBoost;
  const direction = (hasInput(input, InputBit.Right) ? 1 : 0) - (hasInput(input, InputBit.Left) ? 1 : 0);

  if (direction !== 0) player.facing = direction as -1 | 1;

  if (player.mode === "normal") {
    if (player.grounded) {
      player.vx += direction * fighter.acceleration * speedBoost;
      if (direction === 0) player.vx *= 0.76;
    } else {
      player.vx += direction * fighter.airControl * speedBoost;
      if (direction === 0) player.vx *= 0.986;
    }
    player.vx = clamp(player.vx, -maxSpeed, maxSpeed);

    if (pressed(input, InputBit.Jump)) {
      if (hasInput(input, InputBit.Down) && player.grounded) {
        player.dropThrough = 12;
        player.grounded = false;
        player.platformId = null;
        player.y += 3;
      } else if (player.grounded) {
        player.vy = -fighter.jumpPower;
        player.grounded = false;
        player.platformId = null;
      } else if (player.airJumps > 0) {
        player.vy = -fighter.jumpPower * 0.93;
        player.airJumps -= 1;
      }
    }

    if (!player.grounded && hasInput(input, InputBit.Down) && player.vy > 0) {
      player.vy = Math.max(player.vy, 10.8);
    }

    if (pressed(input, InputBit.Attack)) beginAction(player, chooseNormal(player, input));
    else if (pressed(input, InputBit.Special)) beginAction(player, chooseSpecial(input));
    else if (pressed(input, InputBit.Dodge) && player.dodgeCooldown <= 0) {
      player.mode = "action";
      player.action = "dodge";
      player.actionFrame = 0;
      player.effectTriggered = false;
      player.hasHit = false;
      player.invulnerable = 14;
      player.dodgeCooldown = 42;
      const dodgeDirection = direction || player.facing;
      player.vx = dodgeDirection * (player.grounded ? 10 : 7.5);
      if (!player.grounded) player.vy *= 0.35;
    }
  } else if (player.mode === "action") {
    player.vx += direction * fighter.airControl * 0.14;
    player.vx = clamp(player.vx, -maxSpeed * 1.7, maxSpeed * 1.7);
  }

  if (!player.grounded) {
    const gravity = player.mode === "hitstun" ? 0.61 : 0.56;
    player.vy = Math.min(player.vy + gravity, 17);
  }
}

function triggerMoveEffect(state: GameState, player: PlayerState, move: MoveDefinition, input: FrameInput): void {
  if (player.effectTriggered || move.effect === "none" || !move.effect) return;
  const trigger = move.effectFrame ?? move.startup;
  if (player.actionFrame < trigger) return;
  player.effectTriggered = true;

  if (move.invulnerable) player.invulnerable = Math.max(player.invulnerable, move.invulnerable);
  if (move.armor) player.armorFrames = Math.max(player.armorFrames, move.armor);

  switch (move.effect) {
    case "projectile":
    case "boomerang": {
      if (!move.projectile) break;
      const existing = state.projectiles.some((projectile) => projectile.owner === player.slot && projectile.kind !== "decoy");
      if (existing) break;
      const projectile = move.projectile;
      const kind = move.effect === "boomerang" ? "boomerang" : "standard";
      state.projectiles.push({
        id: state.nextEntityId++,
        owner: player.slot,
        fighter: player.fighter,
        kind,
        x: player.x + player.facing * (FIGHTERS[player.fighter].width / 2 + projectile.radius + 5),
        y: player.y - FIGHTERS[player.fighter].height * 0.58,
        vx: projectile.speed * player.facing,
        vy: projectile.gravity ? -4.3 : 0,
        radius: projectile.radius,
        life: projectile.life,
        maxLife: projectile.life,
        damage: projectile.damage,
        baseKnockback: projectile.baseKnockback,
        scaling: projectile.scaling,
        angle: projectile.angle,
        bounces: projectile.bounces ?? 0,
        hit: false,
      });
      break;
    }
    case "dash":
      if (move.velocity) {
        player.vx = move.velocity.x * player.facing;
        player.vy = move.velocity.y;
      }
      break;
    case "recovery":
      if (move.velocity) {
        const horizontal = (hasInput(input, InputBit.Right) ? 1 : 0) - (hasInput(input, InputBit.Left) ? 1 : 0);
        player.vx = (horizontal || player.facing) * move.velocity.x;
        player.vy = move.velocity.y;
        player.grounded = false;
        player.platformId = null;
        player.airJumps = 0;
      }
      break;
    case "counter":
      player.counterFrames = move.active - move.startup;
      player.vx *= 0.2;
      break;
    case "armor":
      player.armorFrames = move.armor ?? 24;
      player.vx *= 0.15;
      break;
    case "blink": {
      const dir = (hasInput(input, InputBit.Right) ? 1 : 0) - (hasInput(input, InputBit.Left) ? 1 : 0) || player.facing;
      player.x += dir * 108;
      player.facing = dir as -1 | 1;
      player.invulnerable = Math.max(player.invulnerable, 10);
      break;
    }
    case "decoy": {
      const existing = state.projectiles.find((projectile) => projectile.owner === player.slot && projectile.kind === "decoy");
      if (existing) existing.hit = true;
      state.projectiles.push({
        id: state.nextEntityId++,
        owner: player.slot,
        fighter: player.fighter,
        kind: "decoy",
        x: player.x,
        y: player.y - FIGHTERS[player.fighter].height / 2,
        vx: 0,
        vy: 0,
        radius: 27,
        life: 95,
        maxLife: 95,
        damage: 5.5,
        baseKnockback: 4.8,
        scaling: 0.055,
        angle: -70,
        bounces: 0,
        hit: false,
      });
      break;
    }
    case "pull": {
      const other = state.players[(1 - player.slot) as PlayerSlot];
      const dx = player.x - other.x;
      const dy = (player.y - 45) - (other.y - 45);
      const distance = Math.hypot(dx, dy);
      if (distance < 220 && other.invulnerable <= 0) {
        other.vx += (dx / Math.max(distance, 1)) * 7;
        other.vy += (dy / Math.max(distance, 1)) * 3.5;
      }
      for (const powerup of state.powerups) {
        const pdx = player.x - powerup.x;
        const pdy = (player.y - 40) - powerup.y;
        const pd = Math.hypot(pdx, pdy);
        if (pd < 260) {
          powerup.x += (pdx / Math.max(pd, 1)) * 22;
          powerup.y += (pdy / Math.max(pd, 1)) * 14;
        }
      }
      break;
    }
    case "vault":
      if (move.velocity) {
        player.vx = move.velocity.x * player.facing;
        player.vy = move.velocity.y;
        player.grounded = false;
        player.platformId = null;
      }
      break;
  }
}

function updateAction(state: GameState, player: PlayerState, input: FrameInput): void {
  if (player.mode !== "action") return;
  if (player.action === "dodge") {
    player.actionFrame += 1;
    player.vx *= player.grounded ? 0.9 : 0.96;
    if (player.actionFrame >= 25) {
      player.mode = "normal";
      player.action = null;
      player.actionFrame = 0;
    }
    return;
  }

  const move = currentMove(player);
  if (!move) {
    player.mode = "normal";
    player.action = null;
    return;
  }

  triggerMoveEffect(state, player, move, input);
  if (move.lunge && player.actionFrame >= move.startup - 2 && player.actionFrame < move.active) {
    player.vx += player.facing * move.lunge;
  }
  player.actionFrame += 1;

  if (player.actionFrame >= move.duration) {
    player.mode = "normal";
    player.action = null;
    player.actionFrame = 0;
    player.effectTriggered = false;
    player.hasHit = false;
  }
}

function resolvePlatforms(state: GameState, player: PlayerState): void {
  const stage = STAGES[state.stage];
  const fighter = FIGHTERS[player.fighter];
  const oldY = player.previousY;
  const nextY = player.y;
  const halfWidth = fighter.width * 0.42;
  let landed: { id: string; y: number } | null = null;

  if (player.dropThrough <= 0 && player.vy >= 0) {
    for (const definition of stage.platforms) {
      const platform = platformPosition(definition, state.frame);
      const withinX = player.x + halfWidth > platform.x && player.x - halfWidth < platform.x + platform.w;
      const crossedTop = oldY <= platform.y + 2 && nextY >= platform.y;
      if (withinX && crossedTop) {
        if (!landed || platform.y < landed.y) landed = { id: definition.id, y: platform.y };
      }
    }
  }

  if (landed) {
    player.y = landed.y;
    player.vy = 0;
    player.grounded = true;
    player.platformId = landed.id;
    resetAirResources(player);
  } else if (player.grounded && player.platformId) {
    const definition = stage.platforms.find((item) => item.id === player.platformId);
    if (definition) {
      const platform = platformPosition(definition, state.frame);
      const within = player.x + halfWidth > platform.x && player.x - halfWidth < platform.x + platform.w;
      if (!within || Math.abs(player.y - platform.y) > 5 || player.vy < 0) {
        player.grounded = false;
        player.platformId = null;
      }
    } else {
      player.grounded = false;
      player.platformId = null;
    }
  }
}

function staleMultiplier(player: PlayerState, moveId: string): number {
  const repeats = player.staleMoves.filter((id) => id === moveId).length;
  return Math.max(0.74, 1 - repeats * 0.055);
}

function recordMove(player: PlayerState, moveId: string): void {
  player.staleMoves.push(moveId);
  while (player.staleMoves.length > 8) player.staleMoves.shift();
}

function applyHit(
  state: GameState,
  attacker: PlayerState,
  target: PlayerState,
  moveId: string,
  damage: number,
  baseKnockback: number,
  scaling: number,
  angle: number,
  hitX: number,
  hitY: number,
): boolean {
  if (target.invulnerable > 0 || target.mode === "respawn" || target.mode === "ko") return false;

  if (target.counterFrames > 0) {
    target.counterFrames = 0;
    target.mode = "normal";
    target.action = null;
    const counterDamage = 7.5;
    const knockback = (7 + attacker.damage * 0.075) / FIGHTERS[attacker.fighter].weight;
    attacker.damage += counterDamage;
    attacker.vx = -attacker.facing * knockback;
    attacker.vy = -knockback * 0.72;
    attacker.hitstun = Math.round(13 + knockback * 1.5);
    attacker.mode = "hitstun";
    attacker.action = null;
    state.freezeFrames = 5;
    state.screenShake = Math.max(state.screenShake, 7);
    state.eventLog.push({ type: "parry", slot: target.slot });
    state.eventLog.push({ type: "hit", x: hitX, y: hitY, power: knockback, fighter: target.fighter });
    return false;
  }

  if (target.shieldHits > 0) {
    target.shieldHits -= 1;
    target.vx += attacker.facing * 2.5;
    target.invulnerable = 10;
    state.freezeFrames = 3;
    state.eventLog.push({ type: "hit", x: hitX, y: hitY, power: 3, fighter: target.fighter });
    return true;
  }

  const stale = staleMultiplier(attacker, moveId);
  const boost = attacker.overdriveFrames > 0 ? 1.08 : 1;
  const dealt = damage * stale * boost;
  const armored = target.armorFrames > 0;
  target.damage += armored ? dealt * 0.55 : dealt;
  attacker.stats.damageDealt += dealt;
  attacker.stats.hits += 1;
  attacker.stats.biggestHit = Math.max(attacker.stats.biggestHit, dealt);
  target.lastAttacker = attacker.slot;

  if (!armored || dealt >= 11) {
    const weight = FIGHTERS[target.fighter].weight;
    const knockback = (baseKnockback + scaling * target.damage * 5.2) / weight;
    const radians = (angle * Math.PI) / 180;
    const horizontal = Math.cos(radians) * knockback * attacker.facing;
    const vertical = Math.sin(radians) * knockback;
    target.vx = horizontal;
    target.vy = vertical;
    target.hitstun = Math.round(7 + knockback * 1.65);
    target.mode = "hitstun";
    target.action = null;
    target.actionFrame = 0;
    target.grounded = false;
    target.platformId = null;
    state.freezeFrames = clamp(Math.round(2 + knockback * 0.38), 3, 8);
    state.screenShake = Math.max(state.screenShake, clamp(knockback * 0.72, 3, 14));
    state.eventLog.push({ type: "hit", x: hitX, y: hitY, power: knockback, fighter: attacker.fighter });
  } else {
    target.vx += attacker.facing * 1.2;
    state.freezeFrames = 2;
    state.eventLog.push({ type: "hit", x: hitX, y: hitY, power: 2.5, fighter: attacker.fighter });
  }

  recordMove(attacker, moveId);
  return true;
}

function resolveAttacks(state: GameState): void {
  for (const attacker of state.players) {
    if (attacker.mode !== "action" || attacker.hasHit || attacker.action === "dodge") continue;
    const move = currentMove(attacker);
    if (!move || !isMoveActive(attacker, move)) continue;
    const hitbox = worldHitbox(attacker, move);
    if (!hitbox) continue;

    const target = state.players[(1 - attacker.slot) as PlayerSlot];
    if (overlaps(hitbox, playerHurtbox(target))) {
      const connected = applyHit(
        state,
        attacker,
        target,
        move.id,
        move.damage,
        move.baseKnockback,
        move.scaling,
        move.angle,
        target.x,
        target.y - FIGHTERS[target.fighter].height * 0.55,
      );
      if (connected) attacker.hasHit = true;
    }

    for (const decoy of state.projectiles) {
      if (attacker.hasHit || decoy.owner === attacker.slot || decoy.kind !== "decoy" || decoy.life > decoy.maxLife - 15) continue;
      const decoyBox = { x: decoy.x - decoy.radius, y: decoy.y - decoy.radius, w: decoy.radius * 2, h: decoy.radius * 2 };
      if (overlaps(hitbox, decoyBox)) {
        const owner = state.players[decoy.owner];
        applyHit(state, owner, attacker, "afterimage", decoy.damage, decoy.baseKnockback, decoy.scaling, decoy.angle, decoy.x, decoy.y);
        decoy.hit = true;
        attacker.hasHit = true;
      }
    }
  }
}

function updateProjectiles(state: GameState): void {
  const stage = STAGES[state.stage];
  for (const projectile of state.projectiles) {
    projectile.life -= 1;
    if (projectile.kind === "decoy") continue;

    if (projectile.kind === "boomerang" && projectile.life < projectile.maxLife * 0.52) {
      const owner = state.players[projectile.owner];
      const dx = owner.x - projectile.x;
      const dy = owner.y - FIGHTERS[owner.fighter].height * 0.55 - projectile.y;
      const length = Math.max(1, Math.hypot(dx, dy));
      projectile.vx = lerp(projectile.vx, (dx / length) * 10.8, 0.12);
      projectile.vy = lerp(projectile.vy, (dy / length) * 10.8, 0.12);
      if (length < 34) projectile.hit = true;
    }

    if (projectile.fighter === "rook") projectile.vy += 0.21;
    projectile.x += projectile.vx;
    projectile.y += projectile.vy;

    if (projectile.bounces > 0 && projectile.vy >= 0) {
      for (const definition of stage.platforms) {
        const platform = platformPosition(definition, state.frame);
        const within = projectile.x > platform.x && projectile.x < platform.x + platform.w;
        const nearTop = projectile.y + projectile.radius >= platform.y && projectile.y + projectile.radius <= platform.y + Math.max(20, projectile.vy + 8);
        if (within && nearTop) {
          projectile.y = platform.y - projectile.radius;
          projectile.vy = -Math.max(4.5, Math.abs(projectile.vy) * 0.72);
          projectile.vx *= 0.88;
          projectile.bounces -= 1;
          break;
        }
      }
    }

    const target = state.players[(1 - projectile.owner) as PlayerSlot];
    const targetBox = playerHurtbox(target);
    const projectileBox = {
      x: projectile.x - projectile.radius,
      y: projectile.y - projectile.radius,
      w: projectile.radius * 2,
      h: projectile.radius * 2,
    };
    if (!projectile.hit && overlaps(projectileBox, targetBox)) {
      const owner = state.players[projectile.owner];
      applyHit(
        state,
        owner,
        target,
        projectile.kind,
        projectile.damage,
        projectile.baseKnockback,
        projectile.scaling,
        projectile.angle,
        projectile.x,
        projectile.y,
      );
      projectile.hit = true;
    }
  }

  state.projectiles = state.projectiles.filter((projectile) =>
    !projectile.hit && projectile.life > 0 && projectile.x > -180 && projectile.x < WORLD_WIDTH + 180 && projectile.y > -180 && projectile.y < WORLD_HEIGHT + 180,
  );
}

function applyPowerup(state: GameState, player: PlayerState, kind: PowerupKind): void {
  switch (kind) {
    case "guard":
      player.shieldHits = 1;
      break;
    case "repair":
      player.damage = Math.max(0, player.damage - 20);
      break;
    case "overdrive":
      player.overdriveFrames = 7 * 60;
      break;
    case "jump":
      player.bonusAirJumps = Math.max(player.bonusAirJumps, 1);
      player.airJumps += 1;
      break;
  }
  state.eventLog.push({ type: "powerup", slot: player.slot, kind });
}

function updatePowerups(state: GameState): void {
  if (state.powerupsEnabled && state.phase === "playing" && state.frame >= state.nextPowerupFrame && state.powerups.length === 0) {
    const stage = STAGES[state.stage];
    let pick: number;
    [state.seed, pick] = randomInt(state.seed, stage.powerupSpawns.length);
    const spawn = stage.powerupSpawns[pick] ?? stage.powerupSpawns[0]!;
    let kindIndex: number;
    [state.seed, kindIndex] = randomInt(state.seed, 4);
    const kinds: PowerupKind[] = ["guard", "repair", "overdrive", "jump"];
    state.powerups.push({
      id: state.nextEntityId++,
      kind: kinds[kindIndex] ?? "guard",
      x: spawn.x,
      y: spawn.y,
      age: 0,
      life: 11 * 60,
    });
    let extra: number;
    [state.seed, extra] = randomInt(state.seed, 5 * 60);
    state.nextPowerupFrame = state.frame + 20 * 60 + extra;
  }

  for (const powerup of state.powerups) {
    powerup.age += 1;
    powerup.life -= 1;
    for (const player of state.players) {
      if (player.mode === "respawn" || player.mode === "ko") continue;
      const radius = FIGHTERS[player.fighter].width / 2 + 22;
      if (distanceSquared(player.x, player.y - FIGHTERS[player.fighter].height / 2, powerup.x, powerup.y) < radius * radius) {
        applyPowerup(state, player, powerup.kind);
        powerup.life = 0;
        break;
      }
    }
  }
  state.powerups = state.powerups.filter((powerup) => powerup.life > 0);
}

function hazardHit(state: GameState, target: PlayerState, damage: number, xVelocity: number, yVelocity: number): void {
  if (target.invulnerable > 0 || target.mode === "respawn") return;
  target.damage += damage;
  target.vx = xVelocity;
  target.vy = yVelocity;
  target.mode = "hitstun";
  target.hitstun = 22;
  target.invulnerable = 18;
  target.grounded = false;
  target.platformId = null;
  state.screenShake = Math.max(state.screenShake, 7);
  state.eventLog.push({ type: "hit", x: target.x, y: target.y - 30, power: 7, fighter: target.fighter });
}

function updateHazard(state: GameState): void {
  const stage = STAGES[state.stage];
  state.hazard.timer = state.frame;
  state.hazard.portalCooldowns[0] = Math.max(0, state.hazard.portalCooldowns[0] - 1);
  state.hazard.portalCooldowns[1] = Math.max(0, state.hazard.portalCooldowns[1] - 1);
  if (!state.hazardsEnabled || state.phase !== "playing") {
    state.hazard.active = false;
    return;
  }

  if (stage.hazard === "steam") {
    const cycle = state.frame % 600;
    state.hazard.active = cycle >= 500 && cycle < 550;
    if (state.hazard.active) {
      const vents = [{ x: 470, w: 80 }, { x: 730, w: 80 }];
      for (const player of state.players) {
        for (const vent of vents) {
          if (player.x > vent.x && player.x < vent.x + vent.w && player.y > 480) {
            hazardHit(state, player, 5.5, (player.x < 640 ? -1 : 1) * 3, -10.5);
          }
        }
      }
    }
  } else if (stage.hazard === "portals") {
    state.hazard.active = true;
    const portals = [{ x: 222, destination: 1040 }, { x: 1058, destination: 240 }];
    for (const player of state.players) {
      if (state.hazard.portalCooldowns[player.slot] > 0 || player.y < 465 || player.y > 590) continue;
      for (const portal of portals) {
        if (Math.abs(player.x - portal.x) < 32) {
          player.x = portal.destination;
          player.vx *= 0.8;
          player.facing = portal.destination < 640 ? 1 : -1;
          state.hazard.portalCooldowns[player.slot] = 105;
          break;
        }
      }
    }
  } else if (stage.hazard === "wind") {
    const cycle = state.frame % 900;
    state.hazard.direction = Math.floor(state.frame / 900) % 2 === 0 ? 1 : -1;
    state.hazard.active = cycle >= 680 && cycle < 810;
    if (state.hazard.active) {
      for (const player of state.players) {
        player.vx += state.hazard.direction * (player.grounded ? 0.08 : 0.19);
      }
    }
  }
}

function respawnPlayer(state: GameState, player: PlayerState): void {
  const spawn = STAGES[state.stage].spawns[player.slot];
  player.x = spawn.x;
  player.y = spawn.y - 120;
  player.previousY = player.y;
  player.vx = 0;
  player.vy = 0;
  player.damage = state.phase === "sudden-death" ? 120 : 0;
  player.mode = "respawn";
  player.action = null;
  player.respawnTimer = 72;
  player.invulnerable = 145;
  player.grounded = false;
  player.platformId = null;
  player.airJumps = 1;
  player.shieldHits = 0;
  player.overdriveFrames = 0;
  player.bonusAirJumps = 0;
}

function registerKo(state: GameState, player: PlayerState): void {
  state.eventLog.push({ type: "ko", slot: player.slot });
  const attackerSlot = player.lastAttacker;
  if (attackerSlot !== null && attackerSlot !== player.slot) state.players[attackerSlot].stats.kos += 1;
  state.screenShake = 18;

  if (state.training && player.slot === 1) {
    player.stocks = 99;
    respawnPlayer(state, player);
    player.damage = 80;
    return;
  }

  player.stocks -= 1;
  if (player.stocks <= 0) {
    const winner = (1 - player.slot) as PlayerSlot;
    state.phase = "finished";
    state.winner = winner;
    state.eventLog.push({ type: "finish", winner });
    return;
  }
  respawnPlayer(state, player);
}

function checkBlastZones(state: GameState): void {
  if (state.phase === "finished") return;
  for (const player of state.players) {
    if (player.mode === "respawn") continue;
    if (player.x < -145 || player.x > WORLD_WIDTH + 145 || player.y > WORLD_HEIGHT + 145 || player.y < -210) {
      registerKo(state, player);
      if (state.winner !== null) break;
    }
  }
}

function startSuddenDeath(state: GameState): void {
  state.phase = "sudden-death";
  state.suddenDeathFrames = 45 * 60;
  state.powerups = [];
  state.projectiles = [];
  state.powerupsEnabled = false;
  state.hazardsEnabled = false;
  for (const player of state.players) {
    player.stocks = 1;
    respawnPlayer(state, player);
    player.damage = 120;
    player.respawnTimer = 30;
  }
}

function finishByScore(state: GameState): void {
  const [a, b] = state.players;
  if (a.stocks !== b.stocks) {
    state.winner = a.stocks > b.stocks ? 0 : 1;
    state.phase = "finished";
  } else if (state.phase === "sudden-death") {
    const aScore = a.damage + Math.abs(a.x - WORLD_WIDTH / 2) * 0.01;
    const bScore = b.damage + Math.abs(b.x - WORLD_WIDTH / 2) * 0.01;
    state.winner = aScore <= bScore ? 0 : 1;
    state.phase = "finished";
  } else {
    startSuddenDeath(state);
    return;
  }
  if (state.winner !== null) state.eventLog.push({ type: "finish", winner: state.winner });
}

function updatePlayer(state: GameState, player: PlayerState, input: FrameInput): void {
  player.previousY = player.y;
  player.invulnerable = Math.max(0, player.invulnerable - 1);
  player.dodgeCooldown = Math.max(0, player.dodgeCooldown - 1);
  player.dropThrough = Math.max(0, player.dropThrough - 1);
  player.counterFrames = Math.max(0, player.counterFrames - 1);
  player.armorFrames = Math.max(0, player.armorFrames - 1);
  player.overdriveFrames = Math.max(0, player.overdriveFrames - 1);

  if (player.mode === "respawn") {
    player.respawnTimer -= 1;
    if (player.respawnTimer <= 0) {
      player.mode = "normal";
      player.vy = 1;
    }
    return;
  }

  if (player.mode === "hitstun") {
    player.hitstun -= 1;
    if (player.hitstun <= 0) player.mode = "normal";
  }

  moveWithPlatform(state, player);
  applyMovement(state, player, input);
  updateAction(state, player, input);

  player.x += player.vx;
  player.y += player.vy;
  resolvePlatforms(state, player);
}

export function stepGame(state: GameState, inputs: [FrameInput, FrameInput]): GameState {
  state.eventLog = [];
  state.screenShake *= 0.84;

  if (state.phase === "finished") return state;

  if (state.phase === "countdown") {
    const previous = state.countdown;
    state.countdown -= 1;
    if (Math.ceil(previous / 60) !== Math.ceil(state.countdown / 60) && state.countdown > 0) {
      state.eventLog.push({ type: "countdown", value: Math.ceil(state.countdown / 60) });
    }
    if (state.countdown <= 0) {
      state.phase = "playing";
      state.eventLog.push({ type: "go" });
    }
    state.frame += 1;
    return state;
  }

  if (state.freezeFrames > 0) {
    state.freezeFrames -= 1;
    state.frame += 1;
    return state;
  }

  if (!state.training) {
    if (state.phase === "playing") {
      state.timerFrames -= 1;
      if (state.timerFrames <= 0) finishByScore(state);
    } else if (state.phase === "sudden-death") {
      state.suddenDeathFrames -= 1;
      if (state.suddenDeathFrames <= 0) finishByScore(state);
    }
  }

  updateHazard(state);
  updatePlayer(state, state.players[0], inputs[0]);
  updatePlayer(state, state.players[1], inputs[1]);
  resolveAttacks(state);
  updateProjectiles(state);
  updatePowerups(state);
  checkBlastZones(state);
  state.frame += 1;
  return state;
}

export function formatTimer(frames: number): string {
  if (!Number.isFinite(frames) || frames > 60 * 60 * 99) return "∞";
  const totalSeconds = Math.max(0, Math.ceil(frames * FIXED_DT));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function stateChecksum(state: GameState): number {
  let hash = state.frame | 0;
  for (const player of state.players) {
    hash = Math.imul(hash ^ Math.round(player.x * 10), 16777619);
    hash = Math.imul(hash ^ Math.round(player.y * 10), 16777619);
    hash = Math.imul(hash ^ Math.round(player.damage * 10), 16777619);
    hash = Math.imul(hash ^ player.stocks, 16777619);
  }
  hash = Math.imul(hash ^ state.projectiles.length, 16777619);
  hash = Math.imul(hash ^ state.powerups.length, 16777619);
  return hash >>> 0;
}

export function drainEvents(state: GameState): GameEvent[] {
  const events = state.eventLog;
  state.eventLog = [];
  return events;
}
