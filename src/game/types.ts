export type FighterId = "jett" | "rook" | "nyx" | "kora";
export type StageId = "neon-apex" | "scrapworks" | "null-shrine" | "storm-spire";
export type RulesPreset = "casual" | "competitive";
export type PlayerSlot = 0 | 1;

export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;
export const FIXED_DT = 1 / 60;

export const InputBit = {
  Left: 1 << 0,
  Right: 1 << 1,
  Up: 1 << 2,
  Down: 1 << 3,
  Jump: 1 << 4,
  Attack: 1 << 5,
  Special: 1 << 6,
  Dodge: 1 << 7,
} as const;

export type InputMask = number;

export interface FrameInput {
  bits: InputMask;
  pressed: InputMask;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type MoveEffect =
  | "none"
  | "projectile"
  | "boomerang"
  | "dash"
  | "recovery"
  | "counter"
  | "armor"
  | "blink"
  | "decoy"
  | "pull"
  | "vault";

export interface ProjectileDefinition {
  speed: number;
  gravity?: number;
  life: number;
  radius: number;
  damage: number;
  baseKnockback: number;
  scaling: number;
  angle: number;
  bounces?: number;
  returns?: boolean;
}

export interface MoveDefinition {
  id: string;
  name: string;
  duration: number;
  startup: number;
  active: number;
  damage: number;
  baseKnockback: number;
  scaling: number;
  angle: number;
  hitbox?: Rect;
  lunge?: number;
  effect?: MoveEffect;
  effectFrame?: number;
  projectile?: ProjectileDefinition;
  velocity?: { x: number; y: number };
  invulnerable?: number;
  armor?: number;
}

export interface FighterDefinition {
  id: FighterId;
  name: string;
  title: string;
  description: string;
  color: string;
  accent: string;
  dark: string;
  speed: number;
  acceleration: number;
  airControl: number;
  jumpPower: number;
  weight: number;
  width: number;
  height: number;
  moves: Record<string, MoveDefinition>;
}

export interface PlatformDefinition {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  oneWay?: boolean;
  motion?: {
    axis: "x" | "y";
    amplitude: number;
    period: number;
    phase?: number;
  };
}

export type HazardKind = "none" | "steam" | "portals" | "wind";

export interface StageDefinition {
  id: StageId;
  name: string;
  subtitle: string;
  colors: [string, string, string];
  platforms: PlatformDefinition[];
  spawns: [{ x: number; y: number }, { x: number; y: number }];
  powerupSpawns: { x: number; y: number }[];
  hazard: HazardKind;
}

export type PlayerMode = "normal" | "action" | "hitstun" | "respawn" | "ko";

export interface PlayerState {
  slot: PlayerSlot;
  fighter: FighterId;
  name: string;
  x: number;
  y: number;
  previousY: number;
  vx: number;
  vy: number;
  facing: -1 | 1;
  damage: number;
  stocks: number;
  mode: PlayerMode;
  action: string | null;
  actionFrame: number;
  effectTriggered: boolean;
  hasHit: boolean;
  hitstun: number;
  invulnerable: number;
  dodgeCooldown: number;
  airJumps: number;
  grounded: boolean;
  platformId: string | null;
  dropThrough: number;
  respawnTimer: number;
  counterFrames: number;
  armorFrames: number;
  shieldHits: number;
  overdriveFrames: number;
  bonusAirJumps: number;
  colorVariant: number;
  lastAttacker: PlayerSlot | null;
  staleMoves: string[];
  stats: {
    damageDealt: number;
    hits: number;
    kos: number;
    biggestHit: number;
  };
}

export interface ProjectileState {
  id: number;
  owner: PlayerSlot;
  fighter: FighterId;
  kind: "standard" | "boomerang" | "decoy";
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  damage: number;
  baseKnockback: number;
  scaling: number;
  angle: number;
  bounces: number;
  hit: boolean;
}

export type PowerupKind = "guard" | "repair" | "overdrive" | "jump";

export interface PowerupState {
  id: number;
  kind: PowerupKind;
  x: number;
  y: number;
  age: number;
  life: number;
}

export interface HazardState {
  active: boolean;
  timer: number;
  direction: -1 | 1;
  portalCooldowns: [number, number];
}

export type MatchPhase = "countdown" | "playing" | "sudden-death" | "finished";

export interface GameState {
  version: 1;
  frame: number;
  phase: MatchPhase;
  countdown: number;
  timerFrames: number;
  suddenDeathFrames: number;
  winner: PlayerSlot | null;
  stage: StageId;
  rules: RulesPreset;
  hazardsEnabled: boolean;
  powerupsEnabled: boolean;
  players: [PlayerState, PlayerState];
  projectiles: ProjectileState[];
  powerups: PowerupState[];
  hazard: HazardState;
  seed: number;
  nextEntityId: number;
  nextPowerupFrame: number;
  freezeFrames: number;
  training: boolean;
  screenShake: number;
  eventLog: GameEvent[];
}

export type GameEvent =
  | { type: "hit"; x: number; y: number; power: number; fighter: FighterId }
  | { type: "ko"; slot: PlayerSlot }
  | { type: "powerup"; slot: PlayerSlot; kind: PowerupKind }
  | { type: "parry"; slot: PlayerSlot }
  | { type: "countdown"; value: number }
  | { type: "go" }
  | { type: "finish"; winner: PlayerSlot };

export interface MatchOptions {
  fighters: [FighterId, FighterId];
  playerNames?: [string, string];
  stage: StageId;
  rules: RulesPreset;
  seed?: number;
  training?: boolean;
}
