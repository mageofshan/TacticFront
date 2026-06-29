// ═══════════════════════════════════════════════════════════════
// NETWORK CLIENT (Pusher & Serverless HTTP Version)
// Communicates with Vercel Serverless API routes and listens
// to Pusher presence channels for game broadcast updates.
// ═══════════════════════════════════════════════════════════════

import Pusher from 'pusher-js';

export class NetworkClient {
  constructor(opts = {}) {
    // Read Pusher config from Vite env or fallback
    this.pusherKey = opts.pusherKey || import.meta.env.VITE_PUSHER_KEY || 'dummy_key';
    this.pusherCluster = opts.pusherCluster || import.meta.env.VITE_PUSHER_CLUSTER || 'mt1';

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

    this.pusher = null;
    this.channel = null;
    this.clientId = `c_${Math.random().toString(36).substring(2, 10)}`;
    this.roomId = null;
    this.factionId = null;
    this.connected = false;
  }

  // ── Connection ────────────────────────────────────────────────

  connect() {
    try {
      // Connect to Pusher
      this.pusher = new Pusher(this.pusherKey, {
        cluster: this.pusherCluster,
        forceTLS: true,
        // Authentication endpoint on Vercel backend
        authEndpoint: '/api/pusher/auth',
        auth: {
          params: {
            clientId: this.clientId
          }
        }
      });

      this.pusher.connection.bind('connected', () => {
        console.log('[Network] Connected to Pusher');
        this.connected = true;
      });

      this.pusher.connection.bind('error', (err) => {
        console.error('[Network] Pusher connection error:', err);
        this.onError({ code: 'connection_failed', message: err.message || 'Pusher error' });
      });

      this.pusher.connection.bind('disconnected', () => {
        console.log('[Network] Disconnected from Pusher');
        this.connected = false;
      });

    } catch (e) {
      console.error('[Network] Failed to initialize Pusher:', e);
      this.onError({ code: 'connection_failed', message: e.message });
    }
  }

  // ── Room Channel Subscriptions ───────────────────────────────

  _subscribeToRoom(roomId) {
    if (this.channel) {
      this.pusher.unsubscribe(this.channel.name);
    }

    this.roomId = roomId;
    this.channel = this.pusher.subscribe(`presence-game-${roomId}`);

    // Listen for players list updates
    this.channel.bind('player_list', (players) => {
      this.onPlayersUpdate(players);
    });

    // Listen for game starting
    this.channel.bind('game_start', (data) => {
      console.log(`[Network] Game starting — map: ${data.mapWidth}x${data.mapHeight}`);
      this.onGameStart(data);
      // In serverless mode, we simulate sending map chunks all at once or mock it
      // since the map generated is deterministic via seed
      if (data.chunks) {
        Object.entries(data.chunks).forEach(([key, chunk]) => {
          this.onMapChunk(key, new Uint8Array(chunk));
        });
      }
    });

    // Listen for phase transitions
    this.channel.bind('phase', (data) => {
      if (data.phase === 'PLAYING') {
        console.log('[Network] Game phase → PLAYING');
        this.onPhasePlaying();
      }
    });

    // Listen for live input updates (replaces the snapshot intervals where possible)
    this.channel.bind('game-update', (payload) => {
      if (payload.updatedState) {
        // Hydrate snapshot to sync local state
        this.onSnapshot(payload.updatedState, payload.tick || 0);
      }
      this.onActionAck(payload.data);
    });

    // Handle subscription success
    this.channel.bind('pusher:subscription_succeeded', (members) => {
      console.log('[Network] Joined presence channel successfully. Members:', members.count);
      this.onReady({ roomId });
    });

    this.channel.bind('pusher:subscription_error', (status) => {
      console.error('[Network] Presence channel subscription error:', status);
      this.onError({ code: 'auth_failed', message: 'Could not authenticate presence channel' });
    });
  }

  // ── HTTP API requests ──────────────────────────────

  async createRoom(mapSize = 'small', hostName = 'Player') {
    try {
      const res = await fetch('/api/create_game', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ map: mapSize, hostName, clientId: this.clientId })
      });

      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      
      // Auto join the newly created room
      await this.joinRoom(data.gameId, hostName);
    } catch (e) {
      this.onError({ code: 'create_failed', message: e.message });
    }
  }

  async joinRoom(roomId, playerName = 'Player') {
    try {
      const res = await fetch('/api/join_game', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, playerName, clientId: this.clientId })
      });

      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      
      this.factionId = data.factionId;
      this._subscribeToRoom(roomId);
    } catch (e) {
      this.onError({ code: 'join_failed', message: e.message });
    }
  }

  leaveRoom() {
    if (this.channel) {
      this.pusher.unsubscribe(this.channel.name);
      this.channel = null;
    }
    this.roomId = null;
    this.factionId = null;
  }

  ready(ready = true) {
    // Ready up state can be sent via api/input.js as a meta action
    this.sendInput('ready', { ready });
  }

  async startGame() {
    try {
      const res = await fetch('/api/start_game', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: this.roomId, clientId: this.clientId })
      });
      if (!res.ok) throw new Error(await res.text());
    } catch (e) {
      this.onError({ code: 'start_failed', message: e.message });
    }
  }

  /**
   * Send a gameplay input to the server API route.
   */
  async sendInput(action, actionData) {
    try {
      const res = await fetch('/api/input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId: this.roomId,
          clientId: this.clientId,
          action,
          actionData
        })
      });

      if (!res.ok) {
        const errData = await res.json();
        this.onActionRejected({ reason: errData.error || 'Invalid action' });
      }
    } catch (e) {
      this.onActionRejected({ reason: e.message });
    }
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

  disconnect() {
    this.leaveRoom();
    if (this.pusher) {
      this.pusher.disconnect();
    }
    this.connected = false;
  }
}
