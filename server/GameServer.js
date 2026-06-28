// ═══════════════════════════════════════════════════════════════
// GAME SERVER — Session engine with phase states (LOBBY→PLAYING→ENDED)
// Owns one game session: validates actions, runs authoritative tick,
// broadcasts validated actions + periodic state snapshots
// ═══════════════════════════════════════════════════════════════

import { validateAction } from './ActionValidator.js';

const PHASES = Object.freeze({
  LOBBY:    'LOBBY',
  STARTING: 'STARTING',
  PLAYING:  'PLAYING',
  ENDED:    'ENDED',
});

const TICK_INTERVAL = 50; // 20 Hz
const SNAPSHOT_INTERVAL = 10; // Send full state every 10 ticks
const MAX_ACTIONS_PER_TICK = 100;

export class GameServer {
  constructor(roomId, engine, mapData) {
    this.roomId = roomId;
    this.engine = engine;        // Shared GameEngine instance
    this.state = engine.state;   // Direct reference to GameState
    this.mapData = mapData;      // Map<string, Uint8Array> chunks

    this.phase = PHASES.LOBBY;
    this.players = new Map();    // clientId → { ws, factionId: string, ready, connected }
    this.factionAssignments = new Map(); // factionId (string) → clientId
    this._actionQueue = [];
    this._tick = 0;
    this._tickTimer = null;
    this._announcedActions = []; // Log for reconnection (keep last 500)
    this._snapshotCache = null;  // Last serialized snapshot

    this._onGameEnd = null;      // Callback when game ends
    this._broadcast = null;      // Bound broadcast function
  }

  // ── Player lifecycle ───────────────────────────────────────

  addPlayer(clientId, ws, requestedFactionIndex = null) {
    if (this.phase !== PHASES.LOBBY && this.phase !== PHASES.STARTING) {
      ws.send(JSON.stringify({ type: 'error', data: { message: 'Game already in progress' } }));
      ws.close();
      return null;
    }

    if (this.players.size >= 8) {
      ws.send(JSON.stringify({ type: 'error', data: { message: 'Room full' } }));
      ws.close();
      return null;
    }

    // Find an available faction by internal ID
    let factionId = null;
    if (requestedFactionIndex !== null) {
      const targetIdx = requestedFactionIndex + 1; // Convert 0-based to 1-based
      for (const f of this.state.factions.values()) {
        if (f.factionIndex === targetIdx && !this.factionAssignments.has(f.id)) {
          factionId = f.id;
          break;
        }
      }
    } else {
      for (const f of this.state.factions.values()) {
        if (!this.factionAssignments.has(f.id)) {
          factionId = f.id;
          break;
        }
      }
    }

    if (!factionId) {
      ws.send(JSON.stringify({ type: 'error', data: { message: 'No available faction slot' } }));
      ws.close();
      return null;
    }

    this.players.set(clientId, { ws, factionId, ready: false, connected: true });
    this.factionAssignments.set(factionId, clientId);

    const faction = this.state.factions.get(factionId);
    const factionIndex = faction ? faction.factionIndex - 1 : 0; // 0-based for client

    // Send join confirmation
    ws.send(JSON.stringify({
      type: 'joined',
      data: { clientId, factionId, factionIndex, roomId: this.roomId, phase: this.phase }
    }));

    // Broadcast player list
    this._broadcastPlayerList();

    // Send map data if game has started (reconnection)
    if (this.phase === PHASES.PLAYING) {
      this._sendMapData(ws);
      for (const entry of this._announcedActions) {
        ws.send(JSON.stringify({ type: 'action', data: entry }));
      }
      if (this._snapshotCache) {
        ws.send(JSON.stringify({ type: 'snapshot', data: this._snapshotCache, tick: this._tick }));
      }
    }

    return factionId;
  }

  removePlayer(clientId) {
    const player = this.players.get(clientId);
    if (!player) return;

    player.connected = false;
    this.factionAssignments.delete(player.factionId);
    this.players.delete(clientId);

    if (this.phase === PHASES.LOBBY && this.players.size === 0) {
      this._cleanup();
    }

    this._broadcastPlayerList();
  }

  setReady(clientId, ready) {
    const player = this.players.get(clientId);
    if (!player) return;
    player.ready = ready;
    this._broadcastPlayerList();
  }

  // ── Game lifecycle ──────────────────────────────────────────

  startGame() {
    if (this.phase !== PHASES.LOBBY) return false;

    const connected = Array.from(this.players.values()).filter(p => p.connected);
    if (connected.length < 2) return false;

    this.phase = PHASES.STARTING;

    // Ensure the player's human faction is marked
    for (const [cid, player] of this.players) {
      const faction = this.state.factions.get(player.factionId);
      if (faction) faction.isHuman = true;
    }

    // Broadcast game start with full faction state (stripped of non-serializable fields)
    const factionArray = Array.from(this.state.factions.values()).map(f => ({
      ...f,
      foreignPolicy: undefined,
      activeWars: undefined,
    }));
    this.broadcast({
      type: 'game_start',
      data: {
        mapWidth: this.state.mapWidth,
        mapHeight: this.state.mapHeight,
        mapSizeKey: this.state.mapSizeKey || 'small',
        season: this.state.season,
        weather: this.state.weather,
        factions: factionArray,
        cities: this.state.cities || [],
        tickRate: 20,
      }
    });

    // Send map chunks
    this._sendMapToAll();

    // Transition to PLAYING after short delay
    setTimeout(() => {
      this.phase = PHASES.PLAYING;
      this.state.status = 'active'; // Allow engine tick to process
      this.broadcast({ type: 'phase', data: { phase: PHASES.PLAYING } });
    }, 1000);

    return true;
  }

  // ── Input processing ────────────────────────────────────────

  handleInput(clientId, action, data) {
    if (this.phase !== PHASES.PLAYING) return;

    const player = this.players.get(clientId);
    if (!player || !player.connected) return;

    const faction = this.state.factions.get(player.factionId);
    if (!faction) return;

    // Validate action
    const { valid, error } = validateAction(
      this.state, player.factionId, clientId, action, data
    );
    if (!valid) {
      this._sendTo(clientId, { type: 'action_rejected', data: { action, reason: error } });
      return;
    }

    // Queue for next tick
    this._actionQueue.push({
      tick: this._tick,
      clientId,
      factionId: player.factionId,
      action,
      data
    });

    // Broadcast action immediately for responsiveness
    const actionMsg = {
      tick: this._tick,
      clientId,
      factionId: player.factionId,
      action,
      data
    };
    this._announcedActions.push(actionMsg);
    if (this._announcedActions.length > 500) this._announcedActions.shift();

    this.broadcast({ type: 'action_queued', data: actionMsg }, clientId);
    this._sendTo(clientId, { type: 'action_ack', data: { tick: this._tick, action } });
  }

  // ── Game loop ──────────────────────────────────────────────

  startTickLoop() {
    if (this._tickTimer) return;
    this._tickTimer = setInterval(() => this._tickLoop(), TICK_INTERVAL);
  }

  stopTickLoop() {
    if (this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
  }

  _tickLoop() {
    if (this.phase !== PHASES.PLAYING) return;

    // 1. Process queued actions via engine input queue
    const tickActions = this._actionQueue.splice(0, MAX_ACTIONS_PER_TICK);
    for (const a of tickActions) {
      this.engine.queueInput(a.factionId, a.action, a.data);
    }

    // 2. Run engine tick
    this.engine.tick();

    // 3. Check for game over
    if (this.state.status === 'ended' || this.state.winner) {
      this._endGame();
    }

    // 4. Broadcast snapshot periodically
    this._tick++;
    if (this._tick % SNAPSHOT_INTERVAL === 0) {
      this._snapshotCache = this._buildSnapshot();
      this.broadcast({ type: 'snapshot', data: this._snapshotCache, tick: this._tick });
    }
  }

  _buildSnapshot() {
    // Serialize state for snapshot
    return {
      factions: Array.from(this.state.factions.values()).map(f => ({
        ...f,
        foreignPolicy: undefined,
        activeWars: undefined,
      })),
      armies: Array.from(this.state.armies.values()),
      battles: Array.from(this.state.battles.values()),
      buildings: this.state.buildings,
      season: this.state.season,
      weather: this.state.weather,
    };
  }

  // ── End game ───────────────────────────────────────────────

  _endGame() {
    this.phase = PHASES.ENDED;
    this.stopTickLoop();

    const winner = this._determineWinner();
    this.broadcast({
      type: 'game_end',
      data: { winner, stats: this._getGameStats(), tick: this._tick }
    });

    if (this._onGameEnd) this._onGameEnd(this.roomId);
  }

  _determineWinner() {
    const alive = Array.from(this.state.factions.values()).filter(f => f.isAlive);
    return alive.length === 1 ? alive[0].id : -1;
  }

  _getGameStats() {
    return {
      ticks: this._tick,
      factions: Array.from(this.state.factions.values()).map(f => ({
        id: f.id,
        name: f.name,
        isAlive: f.isAlive,
        gold: f.gold,
      })),
    };
  }

  // ── Broadcasting ──────────────────────────────────────────

  broadcast(message, excludeClientId = null) {
    const msgStr = typeof message === 'string' ? message : JSON.stringify(message);
    for (const [cid, player] of this.players) {
      if (excludeClientId === cid) continue;
      if (!player.connected) continue;
      this._sendTo(cid, msgStr);
    }
  }

  _sendTo(clientId, message) {
    const player = this.players.get(clientId);
    if (!player || !player.ws || player.ws.readyState !== 1) return;
    const msgStr = typeof message === 'string' ? message : JSON.stringify(message);
    try { player.ws.send(msgStr); } catch (_) {}
  }

  // ── Internal helpers ─────────────────────────────────────

  _broadcastPlayerList() {
    const list = Array.from(this.players.entries()).map(([cid, p]) => {
      const faction = this.state.factions.get(p.factionId);
      return {
        clientId: cid,
        factionId: p.factionId,
        factionIndex: faction ? faction.factionIndex - 1 : -1,
        ready: p.ready,
        connected: p.connected,
        name: faction?.name || 'Unknown',
      };
    });
    this.broadcast({ type: 'player_list', data: list });
  }

  _sendMapData(ws) {
    if (this.mapData) {
      for (const [key, chunk] of this.mapData) {
        ws.send(JSON.stringify({
          type: 'map_chunk',
          data: { key, chunk: Array.from(chunk) }
        }));
      }
    }
  }

  _sendMapToAll() {
    for (const [, player] of this.players) {
      if (!player.connected) continue;
      this._sendMapData(player.ws);
    }
  }

  _cleanup() {
    this.stopTickLoop();
    this.players.clear();
    this.factionAssignments.clear();
    this._actionQueue = [];
    this._announcedActions = [];
    this._snapshotCache = null;
  }
}
