// ═══════════════════════════════════════════════════════════════
// Multiplayer — Client-side multiplayer game session
// Dynamically imported by main.js when the player clicks Multiplayer.
// Receives server snapshots and applies them to local GameState.
// Sends player inputs to server via NetworkClient.
// ═══════════════════════════════════════════════════════════════

import { GameState } from "../../core/engine/GameState.js";
import { EventBus, Events } from "../../core/engine/EventBus.js";
import { MapRenderer } from "../rendering/MapRenderer.js";
import { TerritoryLayer } from "../rendering/TerritoryLayer.js";
import { WebGLTerritoryRenderer } from "../rendering/WebGLTerritory.js";
import { UIManager } from "../ui/UIManager.js";
import { PerformanceOverlay } from "../ui/PerformanceOverlay.js";
import { NetworkClient } from "./NetworkClient.js";

// Module-level state (single game instance)
let state = null;
let eventBus = null;
let renderer = null;
let territoryLayer = null;
let uiManager = null;
let perfOverlay = null;
let netClient = null;
let myFactionId = null;
let gameActive = false;
let pendingChunks = new Map(); // Accumulate map chunks before game starts

/**
 * Start a multiplayer game session.
 * @param {Object} opts
 * @param {'create'|'join'} opts.mode
 * @param {string} opts.url - WebSocket server URL
 * @param {string} [opts.mapSize] - map size for creation
 * @param {string} [opts.roomId] - room ID to join
 * @param {string} opts.name - player name
 * @param {HTMLElement} [opts.statusEl] - status element to update
 * @param {Function} [opts.onJoined] - called when lobby is ready
 * @param {Function} [opts.onPlayersUpdate] - called with player list
 */
export function startMultiplayer(opts) {
  const { mode, url, mapSize, roomId, name, statusEl, onJoined, onPlayersUpdate } = opts;

  const updateStatus = (msg) => {
    if (statusEl) statusEl.textContent = msg;
    console.log("[MP]", msg);
  };

  let gameStartData = null; // Store until we hit PLAYING phase

  netClient = new NetworkClient({
    url,

    onReady: (data) => {
      window.__mpNetClient = netClient;

      if (mode === "create") {
        updateStatus(`Room created! ID: ${data.roomId}`);
      } else {
        updateStatus(`Joined room ${data.roomId}!`);
      }

      if (typeof onJoined === "function") {
        onJoined(data.roomId);
      }
    },

    onGameStart: (data) => {
      updateStatus("Game starting — loading map...");
      gameStartData = data;
      pendingChunks = new Map();
    },

    onMapChunk: (key, uint8) => {
      pendingChunks.set(key, uint8);
    },

    onPhasePlaying: () => {
      window.__mpNetClient = null;
      updateStatus("Game started!");
      // Initialize the game with accumulated chunks and game start data
      initGame(gameStartData);
    },

    onSnapshot: (snapshotData, tick) => {
      if (!state) return;
      applySnapshot(snapshotData, tick);
    },

    onActionAck: (data) => {
      // Action confirmed by server — could update UI optimistically
    },

    onActionRejected: (data) => {
      console.warn('[MP] Action rejected:', data.reason);
      // Could show a toast notification
    },

    onPlayersUpdate: (players) => {
      if (typeof onPlayersUpdate === "function") {
        onPlayersUpdate(players);
      }
    },

    onGameEnd: (data) => {
      gameActive = false;
      updateStatus(`Game Over! ${data.winner} wins`);
      if (renderer) renderer.destroy();
    },

    onError: (err) => {
      updateStatus(`Error: ${err.message || err.code}`);
    },
  });

  netClient.connect();

  // Wait for connection, then create or join
  const waitAndGo = setInterval(() => {
    if (netClient.connected) {
      clearInterval(waitAndGo);
      if (mode === "create") {
        netClient.createRoom(mapSize || "small", name);
      } else {
        netClient.joinRoom(roomId, name);
      }
    }
  }, 200);

  // Timeout: if server isn't running, show a clear message
  const timeoutId = setTimeout(() => {
    clearInterval(waitAndGo);
    if (!netClient.connected) {
      updateStatus(
        "⛔ Could not reach the game server.\n\n" +
        "For local play:\n" +
        "  Terminal 1: npm run dev          (Vite frontend)\n" +
        "  Terminal 2: npm run dev:server   (Game server)\n\n" +
        "Or just run:  npm run dev:all"
      );
    }
  }, 5000);
  netClient._connectionTimeout = timeoutId;
}

// ── Game initialization ─────────────────────────────────────────

function initGame(startData) {
  const lobbyScreen = document.getElementById("lobby-screen");
  const gameContainer = document.getElementById("game-container");
  const canvas = document.getElementById("game-canvas");

  // Hide lobby, show game
  lobbyScreen.style.transition = "opacity 0.4s ease";
  lobbyScreen.style.opacity = "0";
  setTimeout(() => {
    lobbyScreen.style.display = "none";
    gameContainer.style.display = "block";
  }, 400);

  // Initialize core
  eventBus = new EventBus();
  state = new GameState();

  // Apply map data from game_start + pending chunks
  state.mapWidth = startData.mapWidth;
  state.mapHeight = startData.mapHeight;
  state.mapSizeKey = startData.mapSizeKey || "small";
  state.chunks = pendingChunks;
  state.cities = startData.cities || [];
  state.season = startData.season || "spring";
  state.weather = startData.weather || "clear";
  state.currentTick = 0;
  state.isMultiplayer = true;

  // Rebuild factions
  for (const f of (startData.factions || [])) {
    const faction = {
      id: f.id,
      name: f.name,
      factionColor: f.factionColor,
      factionIndex: f.factionIndex,
      botType: f.botType,
      gold: f.gold ?? 1000,
      energy: f.energy ?? 100,
      population: f.population ?? 4000,
      totalTroops: f.totalTroops ?? 0,
      totalTilesOwned: f.totalTilesOwned ?? 0,
      workerRatio: f.workerRatio ?? 0.5,
      offensiveRatio: f.offensiveRatio ?? 0.5,
      spawnX: f.spawnX ?? 0,
      spawnY: f.spawnY ?? 0,
      foreignPolicy: new Map(),
      activeWars: new Set(),
      offensiveTroops: f.offensiveTroops ?? 0,
      defensiveTroops: f.defensiveTroops ?? 0,
      tradeRoutes: f.tradeRoutes ?? 0,
      activePorts: f.activePorts ?? 0,
      morale: f.morale ?? 100,
      sciencePoints: f.sciencePoints ?? 0,
      faithPoints: f.faithPoints ?? 0,
      civicPoints: f.civicPoints ?? 0,
      energyProduction: f.energyProduction ?? 0,
      energyConsumption: f.energyConsumption ?? 0,
    };
    state.factions.set(f.id, faction);
  }

  // Show my faction on the server
  if (netClient) {
    myFactionId = netClient.factionId; // Internal faction string ID
    state.playerFactionId = myFactionId;
  }

  // Renderer
  renderer = new MapRenderer(canvas, state, eventBus);
  renderer.resize();

  // Territory layer
  const webglTerritory = new WebGLTerritoryRenderer(state);
  const webglOk = webglTerritory.init(state.mapWidth, state.mapHeight);
  if (webglOk) {
    territoryLayer = webglTerritory;
  } else {
    territoryLayer = new TerritoryLayer(state);
    territoryLayer.init(state.mapWidth, state.mapHeight, renderer.ctx);
  }
  territoryLayer.buildFromState();
  state.territoryLayer = territoryLayer;

  // Mark only visible+margin chunks dirty to avoid flooding the rebuild queue
  const marginChunks = 6;
  const chunksX = Math.ceil(state.mapWidth / 32);
  const chunksY = Math.ceil(state.mapHeight / 32);
  const vpLeft = -renderer.panX / renderer.zoom;
  const vpTop = -renderer.panY / renderer.zoom;
  const vpRight = vpLeft + renderer.displayWidth / renderer.zoom;
  const vpBottom = vpTop + renderer.displayHeight / renderer.zoom;
  const minCX = Math.max(0, Math.floor(vpLeft / 32) - marginChunks);
  const maxCX = Math.min(chunksX - 1, Math.ceil(vpRight / 32) + marginChunks);
  const minCY = Math.max(0, Math.floor(vpTop / 32) - marginChunks);
  const maxCY = Math.min(chunksY - 1, Math.ceil(vpBottom / 32) + marginChunks);
  for (let cy = minCY; cy <= maxCY; cy++) {
    for (let cx = minCX; cx <= maxCX; cx++) {
      renderer.markDirty(cx, cy);
    }
  }

  // Engine proxy (UIManager expects an engine — give it a shim that sends network commands)
  const engineProxy = {
    state,
    eventBus,
    running: true,
    systems: [],
    get currentTick() { return state ? state.currentTick : 0; },
    pause() {},
    resume() {},
  };

  uiManager = new UIManager("ui-layer", engineProxy, renderer, eventBus);

  // Override UIManager's command methods to send via network
  _wireUICommands();

  perfOverlay = new PerformanceOverlay(engineProxy, renderer);
  document.body.appendChild(perfOverlay.element);

  // Start render loop
  gameActive = true;
  function renderLoop() {
    if (!gameActive) return;
    renderer.render();
    perfOverlay.update();
    requestAnimationFrame(renderLoop);
  }
  requestAnimationFrame(renderLoop);

  // Center on player spawn
  const myFaction = state.factions.get(state.playerFactionId);
  if (myFaction && myFaction.spawnX) {
    renderer.centerOnWithZoom(myFaction.spawnX, myFaction.spawnY, 2.5);
  } else {
    renderer.centerOnWithZoom(state.mapWidth / 2, state.mapHeight / 2, 1.5);
  }

  window.addEventListener("resize", () => renderer.resize());
  window.addEventListener("beforeunload", () => {
    if (netClient) netClient.disconnect();
    if (renderer) renderer.destroy();
  });

  window.game = { state, renderer, netClient, eventBus };
}

// ── Input wiring ────────────────────────────────────────────────

function _wireUICommands() {
  if (!eventBus || !netClient) return;

  // Building placement
  eventBus.on(Events.BUILD_REQUEST, (payload) => {
    netClient.build(payload.type, payload.x, payload.y);
  });

  // Research
  eventBus.on('research:start', (nodeId) => {
    netClient.startResearch(nodeId);
  });
}

// ── Snapshot application ────────────────────────────────────────

function applySnapshot(snapshot, tick) {
  if (!state) return;

  state.currentTick = tick;

  // Update factions (resources, stats)
  if (snapshot.factions) {
    for (const f of snapshot.factions) {
      const existing = state.factions.get(f.id);
      if (existing) {
        Object.assign(existing, f);
        // Preserve Map/Set objects that don't survive JSON
        if (!(existing.foreignPolicy instanceof Map)) {
          existing.foreignPolicy = new Map();
        }
        if (!(existing.activeWars instanceof Set)) {
          existing.activeWars = new Set();
        }
      }
    }
  }

  // Replace armies
  if (snapshot.armies) {
    state.armies.clear();
    for (const a of snapshot.armies) {
      state.armies.set(a.id, a);
    }
  }

  // Replace battles
  if (snapshot.battles) {
    state.battles.clear();
    for (const b of snapshot.battles) {
      state.battles.set(b.id, b);
    }
  }

  // Replace buildings
  if (snapshot.buildings) {
    state.buildings = snapshot.buildings;
  }

  // Season and weather
  if (snapshot.season) state.season = snapshot.season;
  if (snapshot.weather) state.weather = snapshot.weather;

  // Mark territory dirty for refresh
  if (territoryLayer && snapshot.factions) {
    territoryLayer.buildFromState();
  }
}
