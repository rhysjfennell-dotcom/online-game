import "./style.css";
import { fighterPortrait } from "./art";
import { FIGHTERS, FIGHTER_IDS, STAGES, STAGE_IDS } from "./game/data";
import { GameAudio } from "./game/audio";
import { GameSession, type SessionMode } from "./game/controller";
import { InputManager } from "./game/input";
import { GameRenderer } from "./game/render";
import { createGame, formatTimer } from "./game/sim";
import type { FighterId, GameState, MatchOptions, RulesPreset, StageId } from "./game/types";
import { makeRoomCode, OnlineRoom, type LobbyState, type MatchStart } from "./network";

interface Settings {
  sound: boolean;
  effects: boolean;
  reducedMotion: boolean;
  volume: number;
  playerName: string;
}

type SelectMode = "local" | "training";

const canvas = required<HTMLCanvasElement>("game");
const screen = required<HTMLElement>("screen");
const hud = required<HTMLElement>("hud");
const toast = required<HTMLElement>("toast");
const renderer = new GameRenderer(canvas);
const input = new InputManager();
const audio = new GameAudio();

let settings = loadSettings();
let session: GameSession | null = null;
let room: OnlineRoom | null = null;
let lastMatch: MatchOptions | null = null;
let lastMode: SessionMode = "local";
let attractFrame = 0;
let toastTimer = 0;
let onlineRematchReady = false;

applySettings();
showMainMenu();
attractFrame = requestAnimationFrame(attractLoop);

window.addEventListener("pointerdown", () => audio.unlock(), { once: true });
window.addEventListener("keydown", (event) => {
  if (event.code === "Escape" && session) {
    event.preventDefault();
    togglePause();
  }
  if (event.code === "KeyR" && session && lastMode === "training") {
    event.preventDefault();
    restartLastMatch();
  }
});

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

function attractLoop(time: number): void {
  if (!session) renderer.renderAttract(time);
  attractFrame = requestAnimationFrame(attractLoop);
}

function loadSettings(): Settings {
  const fallback: Settings = { sound: true, effects: true, reducedMotion: false, volume: 0.55, playerName: "PLAYER" };
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem("blastbound-settings") ?? "{}") as Partial<Settings> };
  } catch {
    return fallback;
  }
}

function saveSettings(): void {
  localStorage.setItem("blastbound-settings", JSON.stringify(settings));
  applySettings();
}

function applySettings(): void {
  audio.setEnabled(settings.sound);
  audio.setVolume(settings.volume);
  renderer.setOptions({ effects: settings.effects, reducedMotion: settings.reducedMotion });
  document.documentElement.dataset.reducedMotion = String(settings.reducedMotion);
}

function button(label: string, action: string, options: { primary?: boolean; hint?: string; disabled?: boolean; className?: string } = {}): string {
  return `<button class="btn ${options.primary ? "primary" : ""} ${options.className ?? ""}" data-action="${action}" ${options.disabled ? "disabled" : ""}><span>${label}</span>${options.hint ? `<span class="hint">${options.hint}</span>` : ""}</button>`;
}

function backButton(action = "main"): string {
  return `<button class="icon-button" data-action="${action}" aria-label="Back">←</button>`;
}

function wireActions(actions: Record<string, (element: HTMLElement) => void>): void {
  screen.querySelectorAll<HTMLElement>("[data-action]").forEach((element) => {
    element.addEventListener("click", () => {
      audio.ui();
      const action = element.dataset.action;
      if (action && actions[action]) actions[action](element);
    });
  });
}

function showMainMenu(): void {
  stopSession(false);
  hud.classList.add("hidden");
  screen.classList.remove("hidden");
  const figures = FIGHTER_IDS.map((id, index) => `<div class="lineup-figure"><img src="${fighterPortrait(id, index)}" alt="${FIGHTERS[id].name}"></div>`).join("");
  screen.innerHTML = `
    <section class="menu-shell" aria-label="Main menu">
      <div class="menu-panel">
        <p class="eyebrow">1V1 // ENTER THE CIRCUIT</p>
        <h1 class="logo">Blast<span>bound</span></h1>
        <p class="tagline">A lightning-fast platform fighter built for short rivalries, wild recoveries, and instant rematches.</p>
        <div class="menu-actions">
          ${button("Play online", "online", { primary: true, hint: "Private room" })}
          ${button("Local versus", "local", { hint: "2 players" })}
          ${button("Training", "training", { hint: "Practice" })}
          ${button("How to play", "how")}
          ${button("Settings", "settings")}
        </div>
        <p class="version-note">BLASTBOUND // PRESEASON BUILD</p>
      </div>
      <div class="feature-panel">
        <div class="fighter-lineup">${figures}</div>
        <div class="feature-copy">
          <p class="eyebrow">FOUR FIGHTERS. FOUR WAYS TO WIN.</p>
          <h2>Easy to start. Dangerous to master.</h2>
          <p>Three stocks, directional attacks, signature specials, dodges, double jumps, shifting arenas, and optional powerups.</p>
        </div>
      </div>
    </section>`;
  wireActions({ online: showOnlineMenu, local: () => showCharacterSelect("local"), training: () => showCharacterSelect("training"), how: showHowToPlay, settings: showSettings });
}

function showCharacterSelect(mode: SelectMode): void {
  let picks: FighterId[] = [];
  const needed = mode === "local" ? 2 : 1;
  const render = (): void => {
    const cards = FIGHTER_IDS.map((id) => {
      const fighter = FIGHTERS[id];
      const badges = picks.map((pick, index) => pick === id ? `<span class="pick-badge p${index + 1}">${mode === "training" ? "YOUR PICK" : `P${index + 1}`}</span>` : "").join("");
      const selected = picks.includes(id) ? "selected" : "";
      return `<button class="fighter-card ${selected}" style="--fighter:${fighter.color}" data-fighter="${id}" aria-label="Choose ${fighter.name}">${badges}<img src="${fighterPortrait(id)}" alt=""><div class="fighter-meta"><h3>${fighter.name}</h3><p>${fighter.title}</p></div></button>`;
    }).join("");
    screen.innerHTML = `
      <section class="modal-card">
        <div class="top-row"><div>${backButton("main")}<p class="eyebrow inline">${mode === "training" ? "TRAINING" : "LOCAL VERSUS"}</p></div><div class="step-indicator">01 / 02</div></div>
        <h1 class="screen-title">Choose your fighter</h1>
        <p class="screen-subtitle">${mode === "local" ? picks.length === 0 ? "Player 1, make your pick." : picks.length === 1 ? "Player 2, answer the challenge." : "Rivals locked. Choose the arena." : "Choose who you want to master."}</p>
        <div class="fighter-grid">${cards}</div>
        <div class="selection-detail" id="selection-detail"></div>
        <div class="button-row end">${button("Arena select", "next", { primary: true, disabled: picks.length < needed })}</div>
      </section>`;
    screen.querySelectorAll<HTMLElement>("[data-fighter]").forEach((card) => card.addEventListener("click", () => {
      audio.ui(620);
      const id = card.dataset.fighter as FighterId;
      if (picks.length >= needed) picks = [];
      picks.push(id);
      render();
      showFighterDetail(picks.at(-1)!);
    }));
    wireActions({ main: showMainMenu, next: () => showStageSelect(mode, mode === "training" ? [picks[0]!, "rook"] : [picks[0]!, picks[1]!]) });
    if (picks.length) showFighterDetail(picks.at(-1)!);
  };
  render();
}

function showFighterDetail(id: FighterId): void {
  const detail = document.getElementById("selection-detail");
  if (!detail) return;
  const fighter = FIGHTERS[id];
  const specials = ["special-neutral", "special-side", "special-up", "special-down"].map((key) => fighter.moves[key]?.name).filter(Boolean);
  detail.innerHTML = `<div><strong style="color:${fighter.color}">${fighter.name}</strong> — ${fighter.description}</div><div class="move-chips">${specials.map((name) => `<span>${name}</span>`).join("")}</div>`;
}

function showStageSelect(mode: SelectMode, fighters: [FighterId, FighterId]): void {
  let stage: StageId = "neon-apex";
  let rules: RulesPreset = mode === "training" ? "competitive" : "casual";
  const render = (): void => {
    const cards = STAGE_IDS.map((id) => {
      const arena = STAGES[id];
      return `<button class="stage-card ${stage === id ? "selected" : ""}" data-stage="${id}" style="--stage-bg:radial-gradient(circle at 50% 30%,${arena.colors[2]}66,transparent 40%),linear-gradient(145deg,${arena.colors[0]},${arena.colors[1]})"><span>${arena.name}<small>${arena.subtitle}</small></span></button>`;
    }).join("");
    screen.innerHTML = `
      <section class="modal-card">
        <div class="top-row"><div>${backButton(mode === "training" ? "training-back" : "local-back")}<p class="eyebrow inline">MATCH SETUP</p></div><div class="step-indicator">02 / 02</div></div>
        <h1 class="screen-title">Choose the arena</h1>
        <p class="screen-subtitle">Every stage has a clean competitive layout. Casual mode wakes up its hazards.</p>
        <div class="stage-grid">${cards}</div>
        <div class="rules-toggle" role="group" aria-label="Rules preset">
          <button class="${rules === "casual" ? "active" : ""}" data-rules="casual"><strong>Casual circuit</strong><small>Hazards + powerups</small></button>
          <button class="${rules === "competitive" ? "active" : ""}" data-rules="competitive"><strong>Competitive</strong><small>Pure 1v1 layout</small></button>
        </div>
        <div class="button-row end">${button(mode === "training" ? "Enter training" : "Start match", "start", { primary: true })}</div>
      </section>`;
    screen.querySelectorAll<HTMLElement>("[data-stage]").forEach((card) => card.addEventListener("click", () => { stage = card.dataset.stage as StageId; audio.ui(570); render(); }));
    screen.querySelectorAll<HTMLElement>("[data-rules]").forEach((card) => card.addEventListener("click", () => { rules = card.dataset.rules as RulesPreset; audio.ui(570); render(); }));
    wireActions({
      "training-back": () => showCharacterSelect("training"),
      "local-back": () => showCharacterSelect("local"),
      start: () => startMatch({ fighters, stage, rules, training: mode === "training", playerNames: mode === "training" ? ["PLAYER", "TRAINING DUMMY"] : ["PLAYER 1", "PLAYER 2"] }, mode),
    });
  };
  render();
}

function startMatch(options: MatchOptions, mode: SessionMode, online?: OnlineRoom): void {
  stopSession(false);
  lastMatch = options;
  lastMode = mode;
  const state = createGame(options);
  session = new GameSession({
    state,
    mode,
    renderer,
    input,
    audio,
    online,
    trainingDummy: mode === "training" ? "evade" : undefined,
    onState: updateHud,
    onFinish: (finished) => window.setTimeout(() => showResults(finished), 700),
  });
  screen.innerHTML = "";
  screen.classList.add("hidden");
  hud.classList.remove("hidden");
  updateHud(state);
  session.start();
  showToast(mode === "training" ? "Training: press R to reset · Esc for menu" : mode === "online" ? `You are ${online?.slot === 0 ? "P1" : "P2"} · connection synchronized` : "Fight! · Esc to pause");
}

function updateHud(state: GameState): void {
  const [left, right] = state.players;
  const countdown = state.phase === "countdown" ? Math.max(1, Math.ceil(state.countdown / 60)) : null;
  const timer = state.phase === "sudden-death" ? formatTimer(state.suddenDeathFrames) : formatTimer(state.timerFrames);
  hud.innerHTML = `
    <div class="hud-top">
      ${hudPlayer(left, false)}
      <div class="hud-center"><div class="hud-timer ${state.phase === "sudden-death" ? "danger" : ""}">${state.phase === "sudden-death" ? "SUDDEN DEATH · " : ""}${timer}</div><span>${STAGES[state.stage].name}</span></div>
      ${hudPlayer(right, true)}
    </div>
    ${countdown ? `<div class="countdown" key="${countdown}">${countdown}</div>` : state.phase === "playing" && state.frame < 230 ? `<div class="countdown go">GO!</div>` : ""}
    ${state.training ? `<div class="training-badge">TRAINING · R RESET</div>` : ""}`;
}

function hudPlayer(player: GameState["players"][number], right: boolean): string {
  const fighter = FIGHTERS[player.fighter];
  const damage = Math.round(player.damage);
  return `<div class="hud-player ${right ? "right" : ""}" style="--fighter:${fighter.color}"><img class="hud-avatar" src="${fighterPortrait(player.fighter, right ? 1 : 0)}" alt=""><div><div class="hud-name">${escapeHtml(player.name)} · ${fighter.name}</div><div class="hud-damage">${damage}<small>%</small></div><div class="stocks">${Array.from({ length: 3 }, (_, index) => `<span class="stock ${index >= player.stocks ? "lost" : ""}"></span>`).join("")}</div></div></div>`;
}

function togglePause(): void {
  if (!session) return;
  if (lastMode === "online") {
    screen.classList.remove("hidden");
    screen.innerHTML = `<section class="modal-card narrow pause-card"><p class="eyebrow">ONLINE MATCH</p><h1 class="screen-title">Match menu</h1><p class="screen-subtitle">Online play keeps running while this menu is open.</p><div class="menu-actions">${button("Return to fight", "resume", { primary: true })}${button("Leave room", "quit", { className: "danger" })}</div></section>`;
    wireActions({ resume: () => { screen.classList.add("hidden"); screen.innerHTML = ""; }, quit: leaveOnline });
    return;
  }
  session.setPaused(!session.paused);
  if (!session.paused) {
    screen.classList.add("hidden"); screen.innerHTML = ""; return;
  }
  screen.classList.remove("hidden");
  screen.innerHTML = `<section class="modal-card narrow pause-card"><p class="eyebrow">MATCH PAUSED</p><h1 class="screen-title">Catch your breath</h1><div class="menu-actions">${button("Resume", "resume", { primary: true })}${button("Restart", "restart")}${button("Main menu", "quit", { className: "danger" })}</div></section>`;
  wireActions({ resume: togglePause, restart: restartLastMatch, quit: showMainMenu });
}

function restartLastMatch(): void {
  if (!lastMatch) return;
  const online = lastMode === "online" ? room ?? undefined : undefined;
  startMatch({ ...lastMatch, seed: (lastMatch.seed ?? 1) + 1 }, lastMode, online);
}

function showResults(state: GameState): void {
  session?.stop();
  session = null;
  input.setActive(false);
  hud.classList.add("hidden");
  screen.classList.remove("hidden");
  const winner = state.players[state.winner ?? 0];
  const loser = state.players[(state.winner === 0 ? 1 : 0)];
  const fighter = FIGHTERS[winner.fighter];
  const online = lastMode === "online" && room;
  screen.innerHTML = `
    <section class="modal-card">
      <div class="result-winner">
        <img src="${fighterPortrait(winner.fighter)}" alt="${fighter.name}">
        <div><p class="eyebrow">MATCH COMPLETE</p><div class="result-title" style="color:${fighter.color}">${escapeHtml(winner.name)} wins</div><p class="screen-subtitle">${fighter.name} sends the rivalry into overtime.</p>
          <div class="stats-grid">
            <div class="stat"><strong>${Math.round(winner.stats.damageDealt)}</strong><span>Damage dealt</span></div>
            <div class="stat"><strong>${winner.stats.kos}</strong><span>Knockouts</span></div>
            <div class="stat"><strong>${Math.round(winner.stats.biggestHit)}</strong><span>Biggest hit</span></div>
          </div>
          <p class="result-note">${escapeHtml(loser.name)} dealt ${Math.round(loser.stats.damageDealt)} damage and landed ${loser.stats.hits} hits.</p>
          <div class="button-row">${button(online ? onlineRematchReady ? "Rematch requested" : "Request rematch" : "Instant rematch", "rematch", { primary: true, disabled: onlineRematchReady })}${button(online ? "Leave room" : "Change fighters", "change")}${button("Main menu", "main")}</div>
        </div>
      </div>
    </section>`;
  wireActions({
    rematch: () => {
      if (online && room) {
        onlineRematchReady = true;
        room.requestRematch(true);
        showToast("Rematch requested — waiting for your rival");
        showResults(state);
      } else restartLastMatch();
    },
    change: online ? leaveOnline : () => showCharacterSelect(lastMode === "training" ? "training" : "local"),
    main: online ? leaveOnline : showMainMenu,
  });
}

function showOnlineMenu(): void {
  stopSession(false);
  screen.innerHTML = `
    <section class="modal-card narrow">
      <div class="top-row"><div>${backButton()}<p class="eyebrow inline">ONLINE // PRIVATE ROOMS</p></div></div>
      <h1 class="screen-title">Start a rivalry</h1>
      <p class="screen-subtitle">Host a room and send the five-character code to your friend, or join theirs. No account needed.</p>
      <div class="form-grid">
        <label class="field-label">Your fighter tag<input id="player-name" class="text-input" maxlength="18" autocomplete="nickname" value="${escapeHtml(settings.playerName)}"></label>
        <div class="online-choice">${button("Host new room", "host", { primary: true, hint: "Create code" })}<div class="join-row"><input id="join-code" class="text-input code-input" maxlength="5" placeholder="CODE" autocomplete="off" aria-label="Room code">${button("Join", "join", { className: "center" })}</div></div>
      </div>
      <div class="network-note"><span>●</span><div><strong>Built for two players</strong><small>Rooms use a lightweight relay, deterministic simulation, reconnection, and automatic cleanup.</small></div></div>
    </section>`;
  wireActions({
    main: showMainMenu,
    host: () => connectOnline(makeRoomCode(), true),
    join: () => {
      const code = (document.getElementById("join-code") as HTMLInputElement).value.toUpperCase().replace(/[^A-Z2-9]/g, "");
      if (code.length !== 5) return showToast("Enter the full five-character room code");
      void connectOnline(code, false);
    },
  });
}

async function connectOnline(code: string, create: boolean): Promise<void> {
  const nameInput = document.getElementById("player-name") as HTMLInputElement | null;
  const name = nameInput?.value.trim() || "PLAYER";
  settings.playerName = name.slice(0, 18);
  saveSettings();
  screen.innerHTML = `<section class="modal-card narrow connect-card"><div class="spinner"></div><p class="eyebrow">CONTACTING CIRCUIT</p><h1 class="screen-title">${create ? "Opening room" : "Joining room"}</h1><p class="screen-subtitle">Room ${escapeHtml(code)}…</p></section>`;
  try {
    room?.close();
    room = await OnlineRoom.connect(code, name, create);
    room.handlers = {
      onLobby: renderLobby,
      onStart: startOnlineMatch,
      onDisconnect: (seconds) => showToast(`Rival disconnected — holding their spot for ${seconds}s`),
      onReconnect: () => showToast("Rival reconnected"),
      onRematch: (ready) => {
        if (ready[0] && ready[1]) onlineRematchReady = false;
        else showToast(ready[room!.slot] ? "Waiting for your rival…" : "Your rival wants a rematch");
      },
      onError: (message) => showToast(message),
    };
    renderLobby(room.lobby!);
  } catch (error) {
    screen.innerHTML = `<section class="modal-card narrow"><p class="eyebrow">CONNECTION FAILED</p><h1 class="screen-title">Couldn’t open the room</h1><p class="screen-subtitle">${escapeHtml(error instanceof Error ? error.message : "Unknown network error")}</p><div class="network-note warning"><span>!</span><div><strong>Running locally?</strong><small>Local preview includes the full local game, but online rooms turn on after the Cloudflare Worker is deployed.</small></div></div><div class="button-row">${button("Try again", "again", { primary: true })}${button("Back", "back")}</div></section>`;
    wireActions({ again: showOnlineMenu, back: showMainMenu });
  }
}

function renderLobby(lobby: LobbyState): void {
  if (!room) return;
  const me = lobby.players[room.slot];
  const isHost = room.slot === lobby.host;
  const playerSlots = [0, 1].map((slot) => {
    const player = lobby.players[slot];
    if (!player) return `<div class="player-slot"><span class="status-dot"></span><strong>Waiting for rival…</strong><small>Share the room code</small></div>`;
    const fighter = FIGHTERS[player.fighter];
    return `<div class="player-slot ${player.ready ? "ready" : ""}" style="--fighter:${fighter.color}"><img src="${fighterPortrait(player.fighter, slot)}" alt=""><div><span class="status-dot"></span><strong>${escapeHtml(player.name)}</strong><small>${fighter.name} · ${player.ready ? "READY" : "CHOOSING"}${player.connected ? "" : " · RECONNECTING"}</small></div></div>`;
  }).join("");
  const fighterChoices = FIGHTER_IDS.map((id) => `<button class="mini-fighter ${me?.fighter === id ? "selected" : ""}" data-online-fighter="${id}" style="--fighter:${FIGHTERS[id].color}"><img src="${fighterPortrait(id)}" alt=""><span>${FIGHTERS[id].name}</span></button>`).join("");
  screen.classList.remove("hidden");
  screen.innerHTML = `
    <section class="modal-card lobby-card">
      <div class="top-row"><div>${backButton("leave")}<p class="eyebrow inline">PRIVATE ROOM</p></div><button class="copy-code" data-action="copy"><span>ROOM CODE</span><strong>${lobby.room}</strong><small>Click to copy</small></button></div>
      <div class="lobby-players">${playerSlots}</div>
      <h2 class="section-heading">Choose your fighter</h2><div class="mini-fighter-grid">${fighterChoices}</div>
      <div class="lobby-options">
        <label>ARENA<select id="lobby-stage" class="select-input" ${isHost ? "" : "disabled"}>${STAGE_IDS.map((id) => `<option value="${id}" ${id === lobby.stage ? "selected" : ""}>${STAGES[id].name}</option>`).join("")}</select></label>
        <label>RULES<select id="lobby-rules" class="select-input" ${isHost ? "" : "disabled"}><option value="casual" ${lobby.rules === "casual" ? "selected" : ""}>Casual — powerups + hazards</option><option value="competitive" ${lobby.rules === "competitive" ? "selected" : ""}>Competitive — pure fight</option></select></label>
      </div>
      <div class="button-row end">${button(me?.ready ? "Not ready" : "Ready up", "ready", { primary: !me?.ready })}</div>
    </section>`;
  screen.querySelectorAll<HTMLElement>("[data-online-fighter]").forEach((element) => element.addEventListener("click", () => room?.updateLobby({ fighter: element.dataset.onlineFighter as FighterId, ready: false })));
  document.getElementById("lobby-stage")?.addEventListener("change", (event) => room?.updateLobby({ stage: (event.target as HTMLSelectElement).value as StageId }));
  document.getElementById("lobby-rules")?.addEventListener("change", (event) => room?.updateLobby({ rules: (event.target as HTMLSelectElement).value as RulesPreset }));
  wireActions({
    leave: leaveOnline,
    copy: () => void navigator.clipboard.writeText(lobby.room).then(() => showToast("Room code copied")),
    ready: () => room?.updateLobby({ ready: !me?.ready }),
  });
}

function startOnlineMatch(match: MatchStart): void {
  if (!room) return;
  onlineRematchReady = false;
  startMatch({ fighters: match.fighters, playerNames: match.playerNames, stage: match.stage, rules: match.rules, seed: match.seed }, "online", room);
}

function leaveOnline(): void {
  room?.close();
  room = null;
  onlineRematchReady = false;
  showMainMenu();
}

function showHowToPlay(): void {
  screen.innerHTML = `
    <section class="modal-card">
      <div class="top-row"><div>${backButton()}<p class="eyebrow inline">FIELD MANUAL</p></div></div>
      <h1 class="screen-title">How to fight</h1><p class="screen-subtitle">Knock your rival past the glowing blast zone. Higher damage means farther knockback. Take all three stocks to win.</p>
      <div class="controls-grid">
        <div class="control-card"><h3>Player 1</h3><p>Move and aim with W A S D.</p><div class="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><kbd>Space Jump</kbd><kbd>F Attack</kbd><kbd>G Special</kbd><kbd>H Dodge</kbd></div></div>
        <div class="control-card"><h3>Player 2</h3><p>Move and aim with the arrow keys.</p><div class="keys"><kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd><kbd>Enter Jump</kbd><kbd>J Attack</kbd><kbd>K Special</kbd><kbd>L Dodge</kbd></div></div>
        <div class="control-card"><h3>Directional moves</h3><p>Hold a direction while pressing Attack or Special. Up-special is every fighter’s main recovery. Jump twice before landing.</p><div class="tip-line"><span>↓ + Jump</span> Drop through a platform</div><div class="tip-line"><span>↓ in air</span> Fast-fall</div></div>
        <div class="control-card"><h3>Controller</h3><p>Left stick or D-pad moves. A jumps, X attacks, B uses specials, and any bumper or trigger dodges.</p><div class="tip-line"><span>Casual</span> Hazards and powerups</div><div class="tip-line"><span>Competitive</span> Clean arenas</div></div>
      </div>
      <div class="powerup-legend"><span class="guard">◆ Guard</span><span class="repair">✚ Repair</span><span class="overdrive">ϟ Overdrive</span><span class="jump">⌃ Extra jump</span></div>
    </section>`;
  wireActions({ main: showMainMenu });
}

function showSettings(): void {
  screen.innerHTML = `
    <section class="modal-card narrow">
      <div class="top-row"><div>${backButton()}<p class="eyebrow inline">OPTIONS</p></div></div>
      <h1 class="screen-title">Settings</h1><p class="screen-subtitle">Saved automatically on this device.</p>
      <div class="setting-grid">
        <div class="setting-row"><div><label for="sound">Sound effects</label><small>Synthesized hit, menu, and match cues</small></div><button id="sound" class="switch ${settings.sound ? "on" : ""}" role="switch" aria-checked="${settings.sound}"><span></span></button></div>
        <div class="setting-row"><div><label for="effects">Impact effects</label><small>Sparks, flashes, screen shake, and trails</small></div><button id="effects" class="switch ${settings.effects ? "on" : ""}" role="switch" aria-checked="${settings.effects}"><span></span></button></div>
        <div class="setting-row"><div><label for="motion">Reduced motion</label><small>Disables screen shake and large UI movement</small></div><button id="motion" class="switch ${settings.reducedMotion ? "on" : ""}" role="switch" aria-checked="${settings.reducedMotion}"><span></span></button></div>
        <label class="field-label">Effects volume<input id="volume" type="range" min="0" max="1" step="0.05" value="${settings.volume}"></label>
        <label class="field-label">Online fighter tag<input id="settings-name" class="text-input" maxlength="18" value="${escapeHtml(settings.playerName)}"></label>
      </div><div class="button-row end">${button("Save and return", "save", { primary: true })}</div>
    </section>`;
  const toggle = (id: string, key: "sound" | "effects" | "reducedMotion") => document.getElementById(id)?.addEventListener("click", (event) => {
    settings[key] = !settings[key];
    (event.currentTarget as HTMLElement).classList.toggle("on", settings[key]);
    (event.currentTarget as HTMLElement).setAttribute("aria-checked", String(settings[key]));
    applySettings(); audio.ui();
  });
  toggle("sound", "sound"); toggle("effects", "effects"); toggle("motion", "reducedMotion");
  wireActions({
    main: showMainMenu,
    save: () => {
      settings.volume = Number((document.getElementById("volume") as HTMLInputElement).value);
      settings.playerName = (document.getElementById("settings-name") as HTMLInputElement).value.trim().slice(0, 18) || "PLAYER";
      saveSettings(); showMainMenu();
    },
  });
}

function stopSession(closeRoom: boolean): void {
  session?.stop();
  session = null;
  input.setActive(false);
  if (closeRoom) { room?.close(); room = null; }
}

function showToast(message: string): void {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3400);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]!);
}

window.addEventListener("beforeunload", () => {
  cancelAnimationFrame(attractFrame);
  room?.close();
  input.destroy();
});
