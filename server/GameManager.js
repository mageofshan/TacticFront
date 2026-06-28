// ═══════════════════════════════════════════════════════════════════
// GAME MANAGER — Owns all active game instances on this worker
// Document: "GameManager is the core of the backend. Every worker owns
// multiple game simulations and advances them independently."
// ═══════════════════════════════════════════════════════════════════

import { GameServer } from './GameServer.js';
import { GameEngine } from '../src/core/engine/GameEngine.js';
import { GameState } from '../src/core/engine/GameState.js';
import { EventBus } from '../src/core/engine/EventBus.js';
import { MapGenerator } from '../src/client/map/MapGenerator.js';

const MAX_GAMES = 100;

export class GameManager {
  constructor() {
    this.games = new Map();       // gameId → { server: GameServer, engine: GameEngine, state: GameState }
    this._nextGameId = 1;
  }

  /**
   * Create a new game lobby.
   * Generates the map, initialises engines, creates factions.
   * @param {Object} opts
   * @param {string} opts.mapKey - 'small'|'medium'|'large'|'epic'
   * @param {number} [opts.seed]
   * @param {Array} [opts.factions] - Faction definitions
   * @returns {{ gameId: string, server: GameServer, state: GameState }}
   */
  createGame(opts = {}) {
    if (this.games.size >= MAX_GAMES) {
      throw new Error('Server full — maximum games reached');
    }

    const gameId = `game${this._nextGameId++}`;
    const mapKey = opts.mapKey || 'small';
    const seed = opts.seed || Date.now();

    // 1. Generate the map
    const mapResult = MapGenerator.generate(mapKey, seed);
    const { chunks, width, height, cities } = mapResult;

    // 2. Create game state
    const state = new GameState();
    state.mapWidth = width;
    state.mapHeight = height;
    state.mapSizeKey = mapKey;
    state.chunks = chunks;
    state.cities = cities;
    state.status = 'lobby';
    state.isMultiplayer = true;

    // 3. Create event bus and engine
    const eventBus = new EventBus();
    const engine = new GameEngine(state, eventBus);

    // 4. Create factions
    const factionDefs = opts.factions || [
      { name: 'Red',   color: '#ff4444', botType: null, spawnX: Math.floor(width * 0.1),  spawnY: Math.floor(height * 0.1) },
      { name: 'Blue',  color: '#4444ff', botType: null, spawnX: Math.floor(width * 0.9),  spawnY: Math.floor(height * 0.9) },
    ];
    for (const fc of factionDefs) {
      state.createFaction(fc);
    }

    // 5. Create the game session server
    const server = new GameServer(gameId, engine, chunks);
    server._onGameEnd = (id) => this._cleanup(id);

    const entry = { server, engine, state, eventBus, mapChunks: chunks };
    this.games.set(gameId, entry);

    return { gameId, server, state };
  }

  /**
   * Retrieve a game instance.
   */
  getGame(gameId) {
    return this.games.get(gameId) || null;
  }

  /**
   * List all active games (summary).
   */
  listGames() {
    return Array.from(this.games.entries()).map(([id, entry]) => ({
      id,
      phase: entry.server.phase,
      playerCount: entry.server.players.size,
      maxPlayers: 8,
      mapSize: `${entry.state.mapWidth}x${entry.state.mapHeight}`,
    }));
  }

  /**
   * Start a game's tick loop (called after phase transitions to PLAYING).
   */
  startGameLoop(gameId) {
    const entry = this.games.get(gameId);
    if (!entry) return false;
    entry.server.startTickLoop();
    return true;
  }

  /**
   * Remove a completed game.
   */
  _cleanup(gameId) {
    const entry = this.games.get(gameId);
    if (!entry) return;

    // Stop the tick loop
    entry.server.stopTickLoop();

    // Remove from registry
    this.games.delete(gameId);
  }

  /**
   * Total active games count.
   */
  get size() {
    return this.games.size;
  }
}
