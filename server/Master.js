// ═══════════════════════════════════════════════════════════════════
// MASTER — Gateway gatekeeping + lobby registry
// Document role: "creates lobbies, schedules games, tracks workers"
// Does NOT simulate games — delegates to GameManager for that.
// ═══════════════════════════════════════════════════════════════════

import { validateWSMessage } from './validation/Schemas.js';

export class Master {
  /**
   * @param {import('./GameManager.js').GameManager} gameManager
   */
  constructor(gameManager) {
    this.gameManager = gameManager;
    this.connections = new Map(); // clientId → { ws, gameId, connected, name }
    this._nextClientId = 1;
  }

  // ── Connection lifecycle ──────────────────────────────────

  handleConnection(ws) {
    const clientId = `c${this._nextClientId++}`;
    this.connections.set(clientId, { ws, gameId: null, connected: true, name: 'Unknown' });

    ws.send(JSON.stringify({
      type: 'welcome',
      data: { clientId, serverTime: Date.now() }
    }));

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        ws.send(JSON.stringify({ type: 'error', data: { message: 'Invalid JSON' } }));
        return;
      }

      // Zod validation
      const result = validateWSMessage(msg.type, msg.data);
      if (!result.valid) {
        ws.send(JSON.stringify({ type: 'error', data: { message: result.error } }));
        return;
      }

      try {
        this._route(clientId, msg.type, result.data);
      } catch (err) {
        console.error(`[Master] Error handling ${msg.type}:`, err);
        ws.send(JSON.stringify({ type: 'error', data: { message: 'Internal error' } }));
      }
    });

    ws.on('close', () => this._disconnect(clientId));
  }

  // ── Message routing ───────────────────────────────────────

  _route(clientId, type, data) {
    const conn = this.connections.get(clientId);
    if (!conn || !conn.connected) return;

    switch (type) {
      case 'list_rooms':
        this._send(clientId, { type: 'room_list', data: this.gameManager.listGames() });
        break;

      case 'create_room':
        this._createRoom(clientId, data);
        break;

      case 'join_room':
        this._joinRoom(clientId, data);
        break;

      case 'leave_room':
        this._leaveRoom(clientId);
        break;

      case 'ready':
        this._handleReady(clientId, data);
        break;

      case 'start_game':
        this._handleStartGame(clientId);
        break;

      case 'input':
        this._handleInput(clientId, data);
        break;
    }
  }

  // ── Room (lobby) management ───────────────────────────────

  _createRoom(clientId, data) {
    const conn = this.connections.get(clientId);
    if (!conn) return;

    // Leave any previous room
    this._leaveRoom(clientId);

    // Create game via GameManager
    let result;
    try {
      result = this.gameManager.createGame({
        mapKey: data.map,
        seed: data.seed,
        hostName: data.hostName,
        factions: data.factions,
        mapSize: data.mapSize,
      });
    } catch (err) {
      this._send(clientId, { type: 'error', data: { message: err.message } });
      return;
    }

    const { gameId, server, state } = result;
    conn.gameId = gameId;

    // Add creator as first player
    const hostFaction = Array.from(state.factions.values())[0];
    const hostFactionIndex = hostFaction ? hostFaction.factionIndex - 1 : 0;
    const assignedFactionId = server.addPlayer(clientId, conn.ws, hostFactionIndex);

    if (assignedFactionId) {
      this._send(clientId, {
        type: 'room_created',
        data: {
          roomId: gameId,
          factionId: assignedFactionId,
          factionIndex: hostFactionIndex,
          mapName: data.map || 'small',
          mapSize: { width: state.mapWidth, height: state.mapHeight },
        },
      });
    }
  }

  _joinRoom(clientId, data) {
    const conn = this.connections.get(clientId);
    if (!conn) return;

    const entry = this.gameManager.getGame(data.roomId);
    if (!entry) {
      this._send(clientId, { type: 'error', data: { message: 'Room not found' } });
      return;
    }

    this._leaveRoom(clientId);

    const factionIdx = data.factionIndex ?? null;
    const success = entry.server.addPlayer(clientId, conn.ws, factionIdx);
    if (success) {
      conn.gameId = data.roomId;
    }
  }

  _leaveRoom(clientId) {
    const conn = this.connections.get(clientId);
    if (!conn || !conn.gameId) return;

    const entry = this.gameManager.getGame(conn.gameId);
    if (entry) {
      entry.server.removePlayer(clientId);
    }
    conn.gameId = null;
  }

  // ── Game actions ──────────────────────────────────────────

  _handleReady(clientId, data) {
    const conn = this.connections.get(clientId);
    if (!conn || !conn.gameId) return;

    const entry = this.gameManager.getGame(conn.gameId);
    if (!entry) return;

    entry.server.setReady(clientId, data.ready);

    // Auto-start when all connected players are ready
    const connected = Array.from(entry.server.players.values()).filter(p => p.connected);
    if (connected.length >= 2 && connected.every(p => p.ready)) {
      if (entry.server.startGame()) {
        this.gameManager.startGameLoop(conn.gameId);
      }
    }
  }

  _handleStartGame(clientId) {
    const conn = this.connections.get(clientId);
    if (!conn || !conn.gameId) return;

    const entry = this.gameManager.getGame(conn.gameId);
    if (!entry) return;

    const player = entry.server.players.get(clientId);
    if (!player || player.factionId !== 0) {
      this._send(clientId, { type: 'error', data: { message: 'Only host can start' } });
      return;
    }

    if (entry.server.startGame()) {
      this.gameManager.startGameLoop(conn.gameId);
    } else {
      this._send(clientId, {
        type: 'error',
        data: { message: 'Need at least 2 connected players' },
      });
    }
  }

  _handleInput(clientId, data) {
    const conn = this.connections.get(clientId);
    if (!conn || !conn.gameId) return;

    const entry = this.gameManager.getGame(conn.gameId);
    if (entry) {
      entry.server.handleInput(clientId, data.action, data.actionData);
    }
  }

  // ── Disconnect ────────────────────────────────────────────

  _disconnect(clientId) {
    const conn = this.connections.get(clientId);
    if (!conn) return;

    conn.connected = false;

    if (conn.gameId) {
      const entry = this.gameManager.getGame(conn.gameId);
      if (entry) {
        entry.server.removePlayer(clientId);
      }
    }

    this.connections.delete(clientId);
  }

  // ── Helpers ───────────────────────────────────────────────

  _send(clientId, message) {
    const conn = this.connections.get(clientId);
    if (!conn || !conn.ws || conn.ws.readyState !== 1) return;
    const msgStr = typeof message === 'string' ? message : JSON.stringify(message);
    try { conn.ws.send(msgStr); } catch (_) {}
  }

  getStatus() {
    return {
      connections: this.connections.size,
      games: this.gameManager.size,
      uptime: process.uptime(),
    };
  }
}
