import { FIGHTERS, STAGES } from "./data";
import { clamp, platformPosition } from "./sim";
import {
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type FighterId,
  type GameEvent,
  type GameState,
  type PlayerState,
  type PowerupKind,
  type StageDefinition,
} from "./types";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  shape: "spark" | "orb" | "smoke";
}

interface RenderOptions {
  reducedMotion?: boolean;
  effects?: boolean;
}

export class GameRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private lastTime = performance.now();
  private options: Required<RenderOptions> = { reducedMotion: false, effects: true };

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D is unavailable in this browser.");
    this.canvas = canvas;
    this.ctx = context;
    this.canvas.width = WORLD_WIDTH;
    this.canvas.height = WORLD_HEIGHT;
  }

  setOptions(options: RenderOptions): void {
    this.options = { ...this.options, ...options };
  }

  consume(events: GameEvent[]): void {
    if (!this.options.effects) return;
    for (const event of events) {
      if (event.type === "hit") {
        const color = FIGHTERS[event.fighter].color;
        const count = Math.round(clamp(event.power * 1.8, 8, 28));
        for (let index = 0; index < count; index += 1) {
          const angle = (index / count) * Math.PI * 2 + Math.random() * 0.3;
          const velocity = 2 + Math.random() * Math.min(event.power, 11);
          this.particles.push({
            x: event.x,
            y: event.y,
            vx: Math.cos(angle) * velocity,
            vy: Math.sin(angle) * velocity,
            life: 16 + Math.random() * 18,
            maxLife: 34,
            color: index % 4 === 0 ? "#ffffff" : color,
            size: 2 + Math.random() * 5,
            shape: "spark",
          });
        }
      } else if (event.type === "ko") {
        for (let index = 0; index < 40; index += 1) {
          this.particles.push({
            x: WORLD_WIDTH / 2,
            y: WORLD_HEIGHT / 2,
            vx: (Math.random() - 0.5) * 18,
            vy: (Math.random() - 0.5) * 13,
            life: 28 + Math.random() * 30,
            maxLife: 58,
            color: index % 2 ? "#4eeaff" : "#ff7a3d",
            size: 4 + Math.random() * 8,
            shape: "spark",
          });
        }
      } else if (event.type === "powerup") {
        const playerColor = event.slot === 0 ? "#4eeaff" : "#ff7a3d";
        for (let index = 0; index < 22; index += 1) {
          const angle = (index / 22) * Math.PI * 2;
          this.particles.push({
            x: WORLD_WIDTH / 2,
            y: WORLD_HEIGHT / 2,
            vx: Math.cos(angle) * 4,
            vy: Math.sin(angle) * 4,
            life: 28,
            maxLife: 28,
            color: playerColor,
            size: 5,
            shape: "orb",
          });
        }
      }
    }
  }

  renderAttract(time = performance.now()): void {
    const ctx = this.ctx;
    const t = time / 1000;
    this.drawBackground(STAGES["neon-apex"], t * 60, 0.35);
    ctx.save();
    ctx.globalAlpha = 0.18;
    for (let index = 0; index < 8; index += 1) {
      const x = ((index * 211 + t * (10 + index * 2)) % (WORLD_WIDTH + 220)) - 110;
      const y = 100 + ((index * 89) % 470);
      ctx.strokeStyle = index % 2 ? "#4eeaff" : "#b172ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 48, y + 20);
      ctx.lineTo(x, y - 20);
      ctx.lineTo(x + 48, y + 20);
      ctx.stroke();
    }
    ctx.restore();
    this.drawVignette();
  }

  render(state: GameState, time = performance.now()): void {
    const ctx = this.ctx;
    const stage = STAGES[state.stage];
    const shake = this.options.reducedMotion ? 0 : state.screenShake;
    const dx = shake > 0.5 ? (Math.random() - 0.5) * shake : 0;
    const dy = shake > 0.5 ? (Math.random() - 0.5) * shake * 0.55 : 0;

    ctx.save();
    ctx.translate(dx, dy);
    this.drawBackground(stage, state.frame, state.phase === "sudden-death" ? 1.45 : 1);
    this.drawHazards(state);
    this.drawPlatforms(stage, state.frame);
    this.drawPowerups(state);
    this.drawProjectiles(state);
    for (const player of state.players) this.drawFighter(player, state.frame);
    this.updateAndDrawParticles(time);
    this.drawBlastEdges(state);
    ctx.restore();
    this.drawVignette();
    this.lastTime = time;
  }

  private drawBackground(stage: StageDefinition, frame: number, intensity: number): void {
    const ctx = this.ctx;
    const [top, bottom, glow] = stage.colors;
    const gradient = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    gradient.addColorStop(0, top);
    gradient.addColorStop(0.72, bottom);
    gradient.addColorStop(1, "#05060b");
    ctx.fillStyle = gradient;
    ctx.fillRect(-30, -30, WORLD_WIDTH + 60, WORLD_HEIGHT + 60);

    const radial = ctx.createRadialGradient(WORLD_WIDTH / 2, 270, 20, WORLD_WIDTH / 2, 300, 520);
    radial.addColorStop(0, `${glow}${Math.round(46 * intensity).toString(16).padStart(2, "0")}`);
    radial.addColorStop(1, `${glow}00`);
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    switch (stage.id) {
      case "neon-apex":
        this.drawNeonCity(frame);
        break;
      case "scrapworks":
        this.drawScrapworks(frame);
        break;
      case "null-shrine":
        this.drawNullShrine(frame);
        break;
      case "storm-spire":
        this.drawStormSpire(frame);
        break;
    }
  }

  private drawNeonCity(frame: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = 0.55;
    for (let layer = 0; layer < 3; layer += 1) {
      const baseline = 555 - layer * 42;
      const offset = (frame * (0.05 + layer * 0.025)) % 170;
      for (let x = -190 - offset; x < WORLD_WIDTH + 190; x += 145 + layer * 18) {
        const h = 120 + ((x * 13 + layer * 71) % 170 + 170) % 170;
        ctx.fillStyle = layer === 0 ? "#07111f" : layer === 1 ? "#0a1c31" : "#0e2941";
        ctx.fillRect(x, baseline - h, 108 + layer * 9, h);
        ctx.fillStyle = layer === 2 ? "rgba(78,234,255,.28)" : "rgba(177,114,255,.18)";
        for (let wy = baseline - h + 18; wy < baseline - 18; wy += 28) {
          ctx.fillRect(x + 15, wy, 6, 10);
          ctx.fillRect(x + 40, wy, 18, 3);
        }
      }
    }
    ctx.strokeStyle = "rgba(78,234,255,.22)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(640, 255, 155, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawScrapworks(frame: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = 0.58;
    ctx.fillStyle = "#130b08";
    ctx.fillRect(0, 490, WORLD_WIDTH, 230);
    for (let index = 0; index < 7; index += 1) {
      const x = 105 + index * 185;
      const radius = 42 + (index % 3) * 11;
      ctx.save();
      ctx.translate(x, 340 + (index % 2) * 75);
      ctx.rotate((frame / 240) * (index % 2 ? -1 : 1));
      ctx.strokeStyle = "rgba(255,119,71,.18)";
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
      for (let tooth = 0; tooth < 8; tooth += 1) {
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = "rgba(255,210,91,.12)";
        ctx.fillRect(radius - 5, -5, 20, 10);
      }
      ctx.restore();
    }
    for (const x of [505, 775]) {
      ctx.fillStyle = "rgba(255,119,71,.18)";
      ctx.fillRect(x, 0, 18, 500);
      ctx.fillRect(x - 26, 280, 70, 15);
    }
    ctx.restore();
  }

  private drawNullShrine(frame: number): void {
    const ctx = this.ctx;
    const pulse = 0.7 + Math.sin(frame / 30) * 0.18;
    ctx.save();
    ctx.translate(640, 320);
    for (let ring = 0; ring < 5; ring += 1) {
      ctx.rotate(0.22 + ring * 0.1);
      ctx.strokeStyle = `rgba(177,114,255,${0.18 - ring * 0.025})`;
      ctx.lineWidth = 2 + ring;
      ctx.strokeRect(-90 - ring * 32, -90 - ring * 32, 180 + ring * 64, 180 + ring * 64);
    }
    ctx.globalAlpha = pulse;
    ctx.fillStyle = "#ff5dd8";
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.lineTo(34, 0);
    ctx.lineTo(0, 52);
    ctx.lineTo(-34, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawStormSpire(frame: number): void {
    const ctx = this.ctx;
    ctx.save();
    const moon = ctx.createRadialGradient(635, 205, 5, 635, 205, 125);
    moon.addColorStop(0, "rgba(255,246,187,.85)");
    moon.addColorStop(0.5, "rgba(91,168,255,.23)");
    moon.addColorStop(1, "rgba(91,168,255,0)");
    ctx.fillStyle = moon;
    ctx.fillRect(480, 45, 310, 310);
    ctx.globalAlpha = 0.48;
    for (let index = 0; index < 10; index += 1) {
      const x = ((index * 177 + frame * (0.3 + (index % 3) * 0.08)) % 1540) - 130;
      const y = 330 + (index % 4) * 57;
      ctx.fillStyle = index % 2 ? "#45678c" : "#233f62";
      ctx.beginPath();
      ctx.ellipse(x, y, 85, 24, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 55, y - 12, 60, 29, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPlatforms(stage: StageDefinition, frame: number): void {
    const ctx = this.ctx;
    for (const definition of stage.platforms) {
      const platform = platformPosition(definition, frame);
      const gradient = ctx.createLinearGradient(platform.x, platform.y, platform.x, platform.y + platform.h + 32);
      gradient.addColorStop(0, stage.colors[2]);
      gradient.addColorStop(0.15, "#d7f4ff");
      gradient.addColorStop(0.21, stage.colors[1]);
      gradient.addColorStop(1, "rgba(3,5,10,.82)");
      ctx.shadowColor = stage.colors[2];
      ctx.shadowBlur = definition.oneWay ? 10 : 18;
      ctx.fillStyle = gradient;
      this.roundRect(platform.x, platform.y, platform.w, Math.max(platform.h, 18), 8);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(platform.x + 12, platform.y + 2);
      ctx.lineTo(platform.x + platform.w - 12, platform.y + 2);
      ctx.stroke();
      if (!definition.oneWay) {
        ctx.fillStyle = "rgba(255,255,255,.05)";
        for (let x = platform.x + 24; x < platform.x + platform.w - 20; x += 52) {
          ctx.beginPath();
          ctx.moveTo(x, platform.y + platform.h);
          ctx.lineTo(x + 18, platform.y + platform.h + 26);
          ctx.lineTo(x + 36, platform.y + platform.h);
          ctx.fill();
        }
      }
    }
  }

  private drawHazards(state: GameState): void {
    const ctx = this.ctx;
    const stage = STAGES[state.stage];
    if (!state.hazardsEnabled) return;
    if (stage.hazard === "steam") {
      const warning = state.frame % 600 >= 455;
      for (const x of [510, 770]) {
        ctx.fillStyle = warning ? "rgba(255,90,55,.5)" : "rgba(255,255,255,.1)";
        ctx.fillRect(x - 40, 557, 80, 14);
        if (state.hazard.active) {
          for (let puff = 0; puff < 7; puff += 1) {
            const y = 540 - ((state.frame * 8 + puff * 43) % 240);
            ctx.fillStyle = `rgba(255,225,204,${0.34 - puff * 0.025})`;
            ctx.beginPath();
            ctx.arc(x + Math.sin(puff * 4.3) * 24, y, 24 + puff * 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else if (stage.hazard === "portals") {
      for (const x of [222, 1058]) {
        const portal = ctx.createRadialGradient(x, 505, 3, x, 505, 54);
        portal.addColorStop(0, "rgba(255,255,255,.9)");
        portal.addColorStop(0.22, "rgba(255,93,216,.7)");
        portal.addColorStop(0.6, "rgba(177,114,255,.28)");
        portal.addColorStop(1, "rgba(177,114,255,0)");
        ctx.fillStyle = portal;
        ctx.beginPath();
        ctx.ellipse(x, 505, 58, 86, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (stage.hazard === "wind" && state.hazard.active) {
      ctx.strokeStyle = "rgba(194,230,255,.42)";
      ctx.lineWidth = 4;
      ctx.setLineDash([32, 22]);
      for (let y = 200; y < 570; y += 70) {
        const offset = (state.frame * 5 * state.hazard.direction) % 70;
        ctx.beginPath();
        ctx.moveTo(state.hazard.direction === 1 ? -80 + offset : WORLD_WIDTH + 80 + offset, y);
        ctx.lineTo(state.hazard.direction === 1 ? WORLD_WIDTH + 80 + offset : -80 + offset, y - 15);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }

  private drawFighter(player: PlayerState, frame: number): void {
    if (player.mode === "ko") return;
    const fighter = FIGHTERS[player.fighter];
    const ctx = this.ctx;
    const idle = player.grounded ? Math.sin((frame + player.slot * 30) / 12) * 2 : 0;
    const speedLean = clamp(player.vx / 18, -0.22, 0.22);
    const attackLean = player.mode === "action" && player.action !== "dodge" ? player.facing * 0.15 : 0;
    const squash = player.grounded && Math.abs(player.vy) < 0.2 ? 1 + Math.abs(player.vx) * 0.006 : 1;
    const flash = player.invulnerable > 0 && Math.floor(frame / 4) % 2 === 0;

    ctx.save();
    ctx.translate(player.x, player.y + idle);
    ctx.scale(player.facing, 1);
    ctx.rotate(speedLean + attackLean);
    ctx.scale(squash, 1 / squash);
    if (flash) ctx.globalAlpha = 0.48;

    if (player.overdriveFrames > 0) {
      ctx.strokeStyle = fighter.accent;
      ctx.lineWidth = 3;
      ctx.globalAlpha *= 0.55;
      for (let ring = 0; ring < 3; ring += 1) {
        ctx.beginPath();
        ctx.ellipse(0, -fighter.height / 2, fighter.width * (0.7 + ring * 0.18), fighter.height * (0.55 + ring * 0.1), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = flash ? 0.48 : 1;
    }

    if (player.shieldHits > 0) {
      const shield = ctx.createRadialGradient(0, -fighter.height / 2, 10, 0, -fighter.height / 2, fighter.height * 0.68);
      shield.addColorStop(0, "rgba(85,239,161,.03)");
      shield.addColorStop(0.84, "rgba(85,239,161,.15)");
      shield.addColorStop(1, "rgba(85,239,161,.75)");
      ctx.fillStyle = shield;
      ctx.beginPath();
      ctx.ellipse(0, -fighter.height / 2, fighter.width * 0.9, fighter.height * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    switch (player.fighter) {
      case "jett": this.drawJett(player, frame); break;
      case "rook": this.drawRook(player, frame); break;
      case "nyx": this.drawNyx(player, frame); break;
      case "kora": this.drawKora(player, frame); break;
    }

    if (player.counterFrames > 0) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.shadowColor = fighter.color;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(0, -fighter.height / 2, fighter.height * 0.55, -1.7, 1.7);
      ctx.stroke();
    }
    ctx.restore();
  }

  private pose(player: PlayerState, frame: number): { arm: number; leg: number; reach: number; spin: number } {
    const run = player.grounded ? Math.sin(frame * 0.36) * clamp(Math.abs(player.vx) / 7, 0, 1) : 0.35;
    const active = player.mode === "action" ? Math.sin(clamp(player.actionFrame / 18, 0, 1) * Math.PI) : 0;
    const up = player.action?.includes("up") ? -1 : player.action?.includes("down") ? 1 : 0;
    return { arm: run - active * 1.4 + up * active, leg: -run + active * 0.55, reach: active, spin: player.action === "dodge" ? player.actionFrame * 0.32 : 0 };
  }

  private drawJett(player: PlayerState, frame: number): void {
    const ctx = this.ctx;
    const pose = this.pose(player, frame);
    ctx.rotate(pose.spin);
    this.limb(-9, -29, -14 + pose.leg * 8, 0, 12, "#153c56", "#ff7a3d");
    this.limb(10, -30, 13 - pose.leg * 8, 0, 12, "#153c56", "#ff7a3d");
    this.limb(-17, -60, -27 - pose.arm * 11, -36, 10, "#4eeaff", "#ff7a3d");
    this.limb(17, -60, 28 + pose.reach * 28, -43 - pose.arm * 6, 10, "#4eeaff", "#ff7a3d");
    ctx.fillStyle = "#153c56";
    this.roundRect(-23, -72, 46, 48, 13); ctx.fill();
    ctx.fillStyle = "#4eeaff"; ctx.fillRect(-19, -64, 38, 8);
    ctx.fillStyle = "#ff7a3d"; ctx.beginPath(); ctx.moveTo(7, -94); ctx.lineTo(29, -105); ctx.lineTo(24, -79); ctx.fill();
    ctx.fillStyle = "#4eeaff"; this.roundRect(-20, -99, 39, 35, 13); ctx.fill();
    ctx.fillStyle = "#071018"; this.roundRect(-15, -91, 31, 11, 4); ctx.fill();
    ctx.fillStyle = "#f5ffff"; ctx.fillRect(-10, -88, 19, 3);
    if (player.action === "special-neutral") {
      ctx.strokeStyle = "#ff7a3d"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(36, -48, 16, 0, Math.PI * 2); ctx.stroke();
    }
  }

  private drawRook(player: PlayerState, frame: number): void {
    const ctx = this.ctx;
    const pose = this.pose(player, frame);
    ctx.rotate(pose.spin);
    this.limb(-18, -35, -22 + pose.leg * 6, 1, 21, "#5a2a20", "#ffd25b");
    this.limb(18, -35, 24 - pose.leg * 6, 1, 21, "#5a2a20", "#ffd25b");
    this.limb(-28, -71, -45 - pose.arm * 9, -36, 24, "#7d3828", "#ff7747");
    this.limb(28, -71, 53 + pose.reach * 34, -42, 24, "#7d3828", "#ff7747");
    ctx.fillStyle = "#5a2a20"; this.roundRect(-35, -86, 70, 60, 14); ctx.fill();
    ctx.strokeStyle = "#ff7747"; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, -53, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#ffd25b"; ctx.fillRect(-3, -65, 6, 24); ctx.fillRect(-12, -56, 24, 6);
    ctx.fillStyle = "#ff7747"; this.roundRect(-29, -116, 57, 36, 8); ctx.fill();
    ctx.fillStyle = "#27100d"; ctx.fillRect(-20, -101, 38, 10);
    ctx.fillStyle = "#ffd25b"; ctx.fillRect(2, -98, 11, 4);
  }

  private drawNyx(player: PlayerState, frame: number): void {
    const ctx = this.ctx;
    const pose = this.pose(player, frame);
    ctx.rotate(pose.spin);
    this.limb(-8, -28, -17 + pose.leg * 8, 0, 9, "#2b1647", "#b172ff");
    this.limb(9, -29, 17 - pose.leg * 8, 0, 9, "#2b1647", "#b172ff");
    ctx.fillStyle = "rgba(74,36,117,.8)"; ctx.beginPath(); ctx.moveTo(-26, -69); ctx.quadraticCurveTo(-36, -15, -31 - player.vx, 5); ctx.lineTo(3, -19); ctx.lineTo(31 + player.vx, 4); ctx.quadraticCurveTo(34, -42, 24, -70); ctx.fill();
    this.limb(-16, -62, -30 - pose.arm * 12, -33, 8, "#b172ff", "#ff5dd8");
    this.limb(16, -62, 30 + pose.reach * 42, -40, 8, "#b172ff", "#ff5dd8");
    ctx.fillStyle = "#2b1647"; this.roundRect(-20, -78, 40, 52, 14); ctx.fill();
    ctx.fillStyle = "#b172ff"; ctx.beginPath(); ctx.moveTo(-20, -98); ctx.lineTo(-8, -121); ctx.lineTo(0, -99); ctx.lineTo(18, -124); ctx.lineTo(22, -94); ctx.fill();
    ctx.fillStyle = "#10071c"; this.roundRect(-17, -103, 35, 31, 12); ctx.fill();
    ctx.strokeStyle = "#ff5dd8"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-10, -89); ctx.lineTo(-2, -84); ctx.lineTo(10, -91); ctx.stroke();
    if (player.action === "special-side") {
      ctx.globalAlpha *= 0.3; ctx.fillStyle = "#b172ff"; ctx.fillRect(-120, -82, 90, 40);
    }
  }

  private drawKora(player: PlayerState, frame: number): void {
    const ctx = this.ctx;
    const pose = this.pose(player, frame);
    ctx.rotate(pose.spin);
    this.limb(-10, -30, -15 + pose.leg * 7, 0, 11, "#203f5f", "#5ba8ff");
    this.limb(10, -30, 16 - pose.leg * 7, 0, 11, "#203f5f", "#5ba8ff");
    this.limb(-18, -64, -34 - pose.arm * 9, -36, 9, "#ffd25b", "#5ba8ff");
    this.limb(18, -64, 34 + pose.reach * 26, -40, 9, "#ffd25b", "#5ba8ff");
    ctx.save(); ctx.translate(31 + pose.reach * 24, -51); ctx.rotate(-0.12 + pose.arm * 0.5); ctx.strokeStyle = "#ffd25b"; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(0, -65); ctx.lineTo(0, 70); ctx.stroke(); ctx.fillStyle = "#5ba8ff"; ctx.beginPath(); ctx.moveTo(0, -76); ctx.lineTo(-10, -57); ctx.lineTo(11, -57); ctx.fill(); ctx.restore();
    ctx.fillStyle = "#203f5f"; this.roundRect(-23, -81, 46, 55, 14); ctx.fill();
    ctx.fillStyle = "#ffd25b"; this.roundRect(-20, -107, 40, 34, 13); ctx.fill();
    ctx.fillStyle = "#203f5f"; ctx.fillRect(-14, -94, 28, 10);
    ctx.strokeStyle = "#5ba8ff"; ctx.lineWidth = 5;
    for (const x of [-10, 0, 10]) { ctx.beginPath(); ctx.moveTo(x, -105); ctx.lineTo(x * 1.4, -127 - Math.abs(x)); ctx.stroke(); }
    if (player.action === "special-down") {
      ctx.strokeStyle = "rgba(91,168,255,.8)"; ctx.lineWidth = 3; ctx.setLineDash([6, 8]); ctx.beginPath(); ctx.arc(0, -50, 92, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  private limb(x1: number, y1: number, x2: number, y2: number, width: number, color: string, end: string): void {
    const ctx = this.ctx;
    ctx.strokeStyle = "rgba(0,0,0,.58)";
    ctx.lineWidth = width + 7;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.fillStyle = end; ctx.beginPath(); ctx.arc(x2, y2, width * 0.63, 0, Math.PI * 2); ctx.fill();
  }

  private drawProjectiles(state: GameState): void {
    const ctx = this.ctx;
    for (const projectile of state.projectiles) {
      const fighter = FIGHTERS[projectile.fighter];
      const alpha = projectile.kind === "decoy" ? clamp(projectile.life / 45, 0.15, 0.58) : 1;
      ctx.save();
      ctx.translate(projectile.x, projectile.y);
      ctx.globalAlpha = alpha;
      ctx.shadowColor = fighter.color;
      ctx.shadowBlur = 24;
      ctx.fillStyle = fighter.color;
      if (projectile.kind === "boomerang") {
        ctx.rotate(state.frame * 0.24);
        ctx.beginPath(); ctx.moveTo(-17, -11); ctx.quadraticCurveTo(4, -3, 17, -16); ctx.quadraticCurveTo(8, 7, 15, 17); ctx.quadraticCurveTo(-5, 8, -17, 11); ctx.quadraticCurveTo(-6, 0, -17, -11); ctx.fill();
      } else if (projectile.kind === "decoy") {
        ctx.strokeStyle = fighter.accent; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, projectile.radius, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(0, -13); ctx.lineTo(12, 0); ctx.lineTo(0, 13); ctx.closePath(); ctx.fill();
      } else if (projectile.fighter === "kora") {
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-28, 0); ctx.lineTo(-8, -6); ctx.lineTo(2, 6); ctx.lineTo(24, -4); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, projectile.radius, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawPowerups(state: GameState): void {
    for (const powerup of state.powerups) {
      const bob = Math.sin((state.frame + powerup.id * 17) / 12) * 7;
      this.drawPowerup(powerup.x, powerup.y + bob, powerup.kind, state.frame);
    }
  }

  private drawPowerup(x: number, y: number, kind: PowerupKind, frame: number): void {
    const ctx = this.ctx;
    const colors: Record<PowerupKind, string> = { guard: "#55efa1", repair: "#ff5d79", overdrive: "#ffb52e", jump: "#5ba8ff" };
    ctx.save(); ctx.translate(x, y); ctx.rotate(frame * 0.012); ctx.shadowColor = colors[kind]; ctx.shadowBlur = 24; ctx.fillStyle = "rgba(6,9,16,.94)"; ctx.strokeStyle = colors[kind]; ctx.lineWidth = 4;
    ctx.beginPath(); for (let i = 0; i < 8; i += 1) { const a = (i / 8) * Math.PI * 2 - Math.PI / 8; const r = i % 2 ? 24 : 29; const px = Math.cos(a) * r; const py = Math.sin(a) * r; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); } ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.rotate(-frame * 0.012); ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.lineCap = "round";
    if (kind === "guard") { ctx.beginPath(); ctx.arc(0, 0, 11, Math.PI, 0); ctx.lineTo(9, 8); ctx.lineTo(0, 15); ctx.lineTo(-9, 8); ctx.closePath(); ctx.stroke(); }
    if (kind === "repair") { ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(11, 0); ctx.moveTo(0, -11); ctx.lineTo(0, 11); ctx.stroke(); }
    if (kind === "overdrive") { ctx.beginPath(); ctx.moveTo(5, -15); ctx.lineTo(-7, 2); ctx.lineTo(3, 2); ctx.lineTo(-4, 15); ctx.lineTo(12, -5); ctx.lineTo(2, -5); ctx.closePath(); ctx.stroke(); }
    if (kind === "jump") { ctx.beginPath(); ctx.moveTo(-11, 7); ctx.lineTo(0, -9); ctx.lineTo(11, 7); ctx.moveTo(-11, 15); ctx.lineTo(0, -1); ctx.lineTo(11, 15); ctx.stroke(); }
    ctx.restore();
  }

  private updateAndDrawParticles(time: number): void {
    const ctx = this.ctx;
    const delta = clamp((time - this.lastTime) / (1000 / 60), 0.25, 2);
    for (const particle of this.particles) {
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
      particle.vy += (particle.shape === "smoke" ? -0.03 : 0.12) * delta;
      particle.vx *= 0.97;
      particle.life -= delta;
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.strokeStyle = particle.color;
      if (particle.shape === "spark") {
        ctx.lineWidth = particle.size;
        ctx.beginPath(); ctx.moveTo(particle.x, particle.y); ctx.lineTo(particle.x - particle.vx * 2.2, particle.y - particle.vy * 2.2); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(particle.x, particle.y, particle.size * alpha, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    this.particles = this.particles.filter((particle) => particle.life > 0).slice(-360);
  }

  private drawBlastEdges(state: GameState): void {
    const ctx = this.ctx;
    const danger = Math.max(...state.players.map((player) => player.damage));
    if (danger < 100) return;
    const alpha = clamp((danger - 90) / 120, 0, 0.3);
    const gradient = ctx.createRadialGradient(640, 350, 250, 640, 350, 760);
    gradient.addColorStop(0, "rgba(255,58,83,0)");
    gradient.addColorStop(1, `rgba(255,58,83,${alpha})`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }

  private drawVignette(): void {
    const ctx = this.ctx;
    const gradient = ctx.createRadialGradient(640, 330, 210, 640, 360, 770);
    gradient.addColorStop(0.45, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,.58)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }

  private roundRect(x: number, y: number, w: number, h: number, radius: number): void {
    const r = Math.min(radius, w / 2, h / 2);
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
