// ═══════════════════════════════════════════════════════════════
// NETWORK CLIENT — WebSocket connection to the game server
// Protocol version 2: action-broadcast + periodic snapshots
// ═══════════════════════════════════════════════════════════════

export class NetworkClient {
  /**
   * @param {Object} opts
   * @param {string} opts.url
   * @param {Function} opts.onReady - Called when connected and joined a room
   * @param {Function} opts.onGameStart - Called with map metadata
   * @param {Function} opts.onPhasePlaying - Called when game phase transitions to PLAYING
   * @param {Function} opts.onSnapshot - Called with full state snapshot
   * @param {Function} opts.onActionAck - Called when own action is confirmed
   * @param {Function} opts.onActionRejected - Called when action is rejected
   * @param {Function} opts.onMapChunk - Called for each map chunk
   * @param {Function} opts.onPlayersUpdate - Called with updated player list
   * @param {Function} opts.onGameEnd - Called with winner info
   * @param {Function} opts.onError - Called on errors
   */
  constructor(opts = {}) {
    this.url = opts.url || (window.location.hostname === 'localhost'
      ? 'ws://localhost:3001'
      : `wss://${window.location.hostname}:3001`);

    this.onReady = opts.onReady || (() => {});
    this.onGameStart = opts.onGameStart || (() => {});
    this.onPhasePlaying = opts.onPhasePlaying || (() => {});
    this.onSnapshot = opts.onSnapshot || (() => {});
    this.onActionAck = opts.onActionAck || (() => {});
    this.onActionRejected = opts.onActionRejected || (() => {});
    this.onMapChunk = opts.onMapChunk || (() => {});
    this.onPlayersUpdate = opts.onPlayersUpdate || (() => {});
    this.onGameEnd = opts.onGameEnd || (() => {});
    this.onError = opts.onError || (() => {});

    this.ws = null;
    this.clientId = null;
    this.roomId = null;
    this.factionId = null;
    this.connected = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
  }

  // ── Connection ────────────────────────────────────────────────

  connect() {
    try {
      this.ws = new WebSocket(this.url);
    } catch (e) {
      console.error('[Network] Failed to create WebSocket:', e);
      this.onError({ code: 'connection_failed', message: e.message });
      return;
    }

    this.ws.onopen = () => {
      console.log('[Network] Connected to server');
      this.connected = true;
      this.reconnectAttempts = 0;
      if (this._connectionTimeout) {
        clearTimeout(this._connectionTimeout);
        this._connectionTimeout = null;
      }
    };

    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        this._handleMessage(msg);
      } catch (e) {
        console.warn('[Network] Invalid message:', ev.data);
      }
    };

    this.ws.onclose = (ev) => {
      console.log('[Network] Disconnected:', ev.code, ev.reason);
      this.connected = false;
      if (this.reconnectAttempts > 0) {
        this._tryReconnect();
      }
    };

    this.ws.onerror = (ev) => {
      console.error('[Network] WebSocket error — is the server running on', this.url, '?');
      if (this.reconnectAttempts === 0) {
        this.onError({
          code: 'connection_refused',
          message: `Cannot connect to ${this.url}. Make sure the game server is running.`,
        });
      }
      this.reconnectAttempts++;
    };
  }

  _tryReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('[Network] Max reconnect attempts reached');
      this.onError({ code: 'reconnect_failed', message: 'Could not reconnect to server.' });
      return;
    }
    this.reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 10000);
    console.log(`[Network] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);
    setTimeout(() => this.connect(), delay);
  }

  // ── Message handling ──────────────────────────────────────────

  _handleMessage(msg) {
    // All server messages carry a `type` and optionally `data`
    const { type, data } = msg;

    switch (type) {

      case 'welcome':
        this.clientId = data.clientId;
        console.log(`[Network] Client ID: ${this.clientId}`);
        break;

      case 'room_created':
        this.roomId = data.roomId;
        this.factionId = data.factionId;
        console.log(`[Network] Room created: ${this.roomId} (faction ${data.factionId})`);
        this.onReady({ roomId: data.roomId });
        break;

      case 'joined':
        this.roomId = data.roomId;
        this.clientId = data.clientId;
        this.factionId = data.factionId;
        console.log(`[Network] Joined room ${this.roomId} as faction ${data.factionId}`);
        this.onReady({ roomId: data.roomId });
        break;

      case 'player_list':
        this.onPlayersUpdate(data);
        break;

      case 'game_start':
        console.log(`[Network] Game starting — map: ${data.mapWidth}x${data.mapHeight}`);
        // Store map metadata; actual chunks arrive via map_chunk messages
        this._gameStartData = data;
        this.onGameStart(data);
        break;

      case 'map_chunk': {
        const { key, chunk } = data;
        const uint8 = new Uint8Array(chunk);
        this.onMapChunk(key, uint8);
        break;
      }

      case 'phase':
        if (data.phase === 'PLAYING') {
          console.log('[Network] Game phase → PLAYING');
          this.onPhasePlaying();
        }
        break;

      case 'snapshot':
        this.onSnapshot(data, msg.tick || 0);
        break;

      case 'action_ack':
        this.onActionAck(data);
        break;

      case 'action_rejected':
        console.warn('[Network] Action rejected:', data.reason);
        this.onActionRejected(data);
        break;

      case 'game_end':
        console.log(`[Network] Game ended — winner: ${data.winner}`);
        this.onGameEnd(data);
        break;

      case 'room_closed':
        console.log('[Network] Room closed:', data.reason);
        break;

      case 'error':
        console.error(`[Network] Server error: ${data?.message || msg.message}`);
        this.onError(data || msg);
        break;

      default:
        console.warn('[Network] Unknown message type:', type);
    }
  }

  // ── Sending messages to server ──────────────────────────────

  createRoom(mapSize = 'small', hostName = 'Player') {
    this._send({
      type: 'create_room',
      data: { map: mapSize, hostName },
    });
  }

  joinRoom(roomId, playerName = 'Player') {
    this._send({
      type: 'join_room',
      data: { roomId, playerName },
    });
  }

  leaveRoom() {
    this._send({ type: 'leave_room' });
  }

  ready(ready = true) {
    this._send({ type: 'ready', data: { ready } });
  }

  startGame() {
    this._send({ type: 'start_game' });
  }

  /**
   * Send a gameplay input to the server.
   */
  sendInput(action, actionData) {
    this._send({ type: 'input', data: { action, actionData } });
  }

  moveArmy(armyId, targetX, targetY) {
    this.sendInput('move_army', { armyId, targetX, targetY });
  }

  build(type, x, y) {
    this.sendInput('build', { type, x, y });
  }

  launchNuke(type, x, y) {
    this.sendInput('launch_nuke', { type, x, y });
  }

  setRatios(workerRatio, offensiveRatio) {
    this.sendInput('set_ratios', { workerRatio, offensiveRatio });
  }

  startResearch(nodeId) {
    this.sendInput('research', { nodeId });
  }

  _send(data) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    } else {
      console.warn('[Network] Cannot send — not connected');
    }
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }
}
