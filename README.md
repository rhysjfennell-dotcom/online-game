# BLASTBOUND

BLASTBOUND is a polished 1v1 browser platform fighter with four original fighters,
four arenas, casual powerups, local play, training, and private online rooms.

## The game

- Three stocks and a four-minute timer, with 120% sudden death on a tied timeout.
- Directional normal attacks, four signature specials per fighter, dodges, fast
  falls, double jumps, and recovery moves.
- Jett, Rook, Nyx, and Kora each have original vector art, animation, attributes,
  and a distinct moveset.
- Neon Apex, Scrapworks, Null Shrine, and Storm Spire offer different layouts.
- Casual rules enable arena hazards and Guard, Repair, Overdrive, and Extra Jump
  powerups. Competitive rules keep the fight clean.
- Local versus, training, private online rooms, rematches, and reconnection.

## Controls

| Action | Player 1 | Player 2 | Controller |
| --- | --- | --- | --- |
| Move / aim | W A S D | Arrow keys | Left stick / D-pad |
| Jump | Space | Enter | A |
| Attack | F | J | X |
| Special | G | K | B |
| Dodge | H | L | Bumper / trigger |

Hold a direction while pressing Attack or Special to choose a directional move.
Press Down + Jump to drop through a platform. Press Down while falling to
fast-fall. Each fighter's up-special is their main recovery.

## Development

```bash
npm install
npm run dev
```

## Checks

```bash
npm test
npm run build
```

## Deployment

The repository is prepared for one Cloudflare Worker deployment. The Worker
serves the built game and uses a Durable Object for private rooms and reconnects.

1. In Cloudflare, create a Worker from an imported Git repository.
2. Select this repository and keep `main` as the production branch.
3. Use `npm run deploy` as the deploy command.
4. Deploy. Future pushes to `main` are built automatically.

The Worker configuration, assets binding, Durable Object binding, and SQLite
migration are already defined in `wrangler.jsonc`.

## Architecture

- Vite + TypeScript client with a fixed 60 FPS deterministic simulation.
- HTML Canvas rendering with original code-drawn characters, arenas, particles,
  animation, and synthesized audio.
- Cloudflare Worker + one Durable Object per five-character room.
- Frame-numbered input relay, host snapshots, guest reconciliation, rematches,
  reconnect tokens, and automatic room cleanup.
- Vitest checks cover combat, determinism, menu flow, and an end-to-end local
  Durable Object room with two WebSocket players.
