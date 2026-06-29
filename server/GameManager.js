// ═══════════════════════════════════════════════════════════════════
// GAME MANAGER (Stateless KV Version)
// Modeled for Vercel Serverless environment.
// Instead of in-memory maps and background tick loops, this class
// loads state from Vercel KV, processes an action, and saves it back.
// ═══════════════════════════════════════════════════════════════════

import { kv } from '@vercel/kv';
import { GameEngine } from '../src/core/engine/GameEngine.js';
import { GameState } from '../src/core/engine/GameState.js';
import { EventBus } from '../src/core/engine/EventBus.js';
import { MapGenerator } from '../src/client/map/MapGenerator.js';
import { v4 as uuidv4 } from 'uuid';

export class GameManager {

  /**
   * Create a new game lobby statelessly using Vercel KV.
   * @param {Object} opts
   * @returns {Promise<{ gameId: string, state: GameState }>}
   */
  async createGame(opts = {}) {
    const gameId = `game_${uuidv4().substring(0, 8)}`;
    const mapKey = opts.mapKey || 'small';
    const seed = opts.seed || Date.now();

    // Generate the map
    const mapResult = MapGenerator.generate(mapKey, seed);
    const { chunks, width, height, cities } = mapResult;

    // Create initial game state
    const state = new GameState();
    state.mapWidth = width;
    state.mapHeight = height;
    state.mapSizeKey = mapKey;
    state.chunks = chunks;
    state.cities = cities;
    state.status = 'lobby';
    state.isMultiplayer = true;

    // Create factions
    const factionDefs = opts.factions || [
      { name: 'Red', color: '#ff4444', botType: null, spawnX: Math.floor(width * 0.1), spawnY: Math.floor(height * 0.1) },
      { name: 'Blue', color: '#4444ff', botType: null, spawnX: Math.floor(width * 0.9), spawnY: Math.floor(height * 0.9) },
    ];
    for (const fc of factionDefs) {
      state.createFaction(fc);
    }

    // Save initial state to Vercel KV
    const serializedState = state.serialize ? state.serialize() : JSON.stringify(state);

    await kv.set(`game:${gameId}`, serializedState);
    await kv.sadd('active_games', gameId);

    return { gameId, state };
  }

  /**
   * Process a player input statelessly.
   * Fetches state from KV, processes action, saves back.
   * @param {string} gameId 
   * @param {string} clientId 
   * @param {string} action 
   * @param {Object} actionData 
   * @returns {Promise<{ success: boolean, error?: string, broadcastData?: any, stateDelta?: any }>}
   */
  async handleInput(gameId, clientId, action, actionData) {
    // 1. Fetch current game state from KV
    const rawState = await kv.get(`game:${gameId}`);
    if (!rawState) {
      return { success: false, error: 'Game not found' };
    }

    // 2. Hydrate GameState object
    const state = new GameState();
    if (state.deserialize) {
      state.deserialize(rawState);
    } else {
      Object.assign(state, rawState);
    }

    // 3. Setup ephemeral engine for this specific tick/action
    const eventBus = new EventBus();
    const engine = new GameEngine(state, eventBus);

    // Track state changes to broadcast
    const stateChanges = [];
    eventBus.on('state_changed', (change) => {
      stateChanges.push(change);
    });

    try {
      // 4. Execute the action via the engine
      engine.handlePlayerAction(clientId, action, actionData);

      // Since there is no continuous loop in serverless, we run a simulated "tick" 
      // immediately after processing the input to resolve combat/movement consequences.
      engine.tick(16);

      // 5. Save updated state back to KV
      // Note: In production, we would use a KV transaction (WATCH/MULTI/EXEC) 
      // or optimistic locking to prevent race conditions if two players act concurrently.
      const updatedSerializedState = state.serialize ? state.serialize() : JSON.stringify(state);
      await kv.set(`game:${gameId}`, updatedSerializedState);

      return {
        success: true,
        broadcastData: actionData,
        stateDelta: stateChanges
      };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Cleanup finished games.
   */
  async cleanup(gameId) {
    await kv.del(`game:${gameId}`);
    await kv.srem('active_games', gameId);
  }
}
