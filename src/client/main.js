import { GameState } from "../core/engine/GameState.js";
import { GameEngine } from "../core/engine/GameEngine.js";
import { EventBus, Events } from "../core/engine/EventBus.js";
import { BuildingSystem } from "../core/systems/BuildingSystem.js";
import { MapGenerator } from "./map/MapGenerator.js";
import { MapRenderer } from "./rendering/MapRenderer.js";
import { TerritoryLayer } from "./rendering/TerritoryLayer.js";
import { WebGLTerritoryRenderer } from "./rendering/WebGLTerritory.js";
import { SPAWN_RADIUS, SPAWN_REINFORCEMENT } from "../core/config/constants.js";
import { UIManager } from "./ui/UIManager.js";
import { PerformanceOverlay } from "./ui/PerformanceOverlay.js";
import { LobbyManager } from "./lobby/LobbyManager.js";

// ─── Phase 1: Wire up the pre-game lobby screen ───────────────────────────────

document.addEventListener("DOMContentLoaded", () => {
  // ── Tab switching ───────────────────────────────────────────
  const tabs = document.querySelectorAll(".lobby-tab");
  const tabContents = {
    sp: document.getElementById("tab-sp"),
    mp: document.getElementById("tab-mp"),
  };

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.tab;
      Object.entries(tabContents).forEach(([key, el]) => {
        if (el) el.style.display = key === target ? "block" : "none";
      });
    });
  });

  // ── Single-player ───────────────────────────────────────────
  const startBtn   = document.getElementById("lobby-start-btn");
  const nameInput  = document.getElementById("lobby-username-input");
  const errorEl    = document.getElementById("lobby-input-error");

  nameInput.addEventListener("input", () => {
    errorEl.hidden = true;
    nameInput.classList.remove("error");
  });

  nameInput.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") startBtn.click();
  });

  startBtn.addEventListener("click", () => {
    const username = nameInput.value.trim();
    if (!username) {
      errorEl.hidden = false;
      nameInput.classList.add("error");
      nameInput.focus();
      return;
    }
    startBtn.disabled = true;
    startBtn.querySelector(".lobby-btn-text").textContent = "Loading…";
    startGame(username);
  });

  // ── Multiplayer ─────────────────────────────────────────────
  const mpCreateBtn = document.getElementById("mp-create-btn");
  const mpJoinBtn = document.getElementById("mp-join-btn");
  const mpRoomInput = document.getElementById("mp-room-input");
  const mpNameInput = document.getElementById("mp-name-input");
  const mpMapSelect = document.getElementById("mp-map-select");
  const mpStatus = document.getElementById("mp-status");
  const mpSetup = document.getElementById("mp-setup");
  const mpLobby = document.getElementById("mp-lobby");
  const mpRoomDisplay = document.getElementById("mp-room-display");
  const mpPlayersList = document.getElementById("mp-players-list");
  const mpReadyBtn = document.getElementById("mp-ready-btn");
  const mpLobbyHint = document.getElementById("mp-lobby-hint");

  const getServerUrl = () => {
    const host = window.location.hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1';
    return isLocal ? 'ws://localhost:3001' : `wss://${host}:3001`;
  };

  // Shared lobby UI helpers
  const showLobby = (roomId) => {
    mpSetup.style.display = "none";
    mpLobby.style.display = "block";
    mpRoomDisplay.textContent = roomId;
    mpReadyBtn.disabled = false;
    mpReadyBtn.querySelector(".lobby-btn-text").textContent = "Ready ✓";
    mpLobbyHint.textContent = "Click Ready when you're ready to start. All players must ready up.";
    mpStatus.textContent = "";
  };

  const updatePlayerList = (players) => {
    if (!mpPlayersList) return;
    const list = players.map(p =>
      `${p.name}${p.ready ? ' ✓' : ''}`
    ).join(" · ");
    mpPlayersList.textContent = `Players: ${list}`;
  };

  // Wire ready button (shared handler for both create and join)
  const onReadyClicked = () => {
    mpReadyBtn.disabled = true;
    mpReadyBtn.querySelector(".lobby-btn-text").textContent = "Readied!";
    mpLobbyHint.textContent = "Waiting for other players to ready up...";
    if (window.__mpNetClient) {
      window.__mpNetClient.ready();
    }
  };

  mpReadyBtn.addEventListener("click", onReadyClicked);

  // Dynamic import of multiplayer module
  mpCreateBtn.addEventListener("click", async () => {
    try {
      const { startMultiplayer } = await import("./network/multiplayer.js");
      const url = getServerUrl();
      const mapSize = mpMapSelect ? mpMapSelect.value : "small";
      const name = mpNameInput.value.trim() || "Player";
      mpStatus.textContent = "Connecting...";
      startMultiplayer({
        mode: "create",
        url, mapSize, name,
        statusEl: mpStatus,
        onJoined: (roomId) => showLobby(roomId),
        onPlayersUpdate: updatePlayerList,
      });
    } catch (e) {
      console.error("Failed to load multiplayer:", e);
      mpStatus.textContent = "Error: Could not load multiplayer mode";
    }
  });

  mpJoinBtn.addEventListener("click", async () => {
    const roomId = mpRoomInput.value.trim();
    if (!roomId) {
      mpStatus.textContent = "Please enter a Room ID";
      return;
    }
    try {
      const { startMultiplayer } = await import("./network/multiplayer.js");
      const url = getServerUrl();
      const name = mpNameInput.value.trim() || "Player";
      mpStatus.textContent = `Joining room ${roomId}...`;
      startMultiplayer({
        mode: "join",
        url, roomId, name,
        statusEl: mpStatus,
        onJoined: (rid) => showLobby(rid),
        onPlayersUpdate: updatePlayerList,
      });
    } catch (e) {
      console.error("Failed to load multiplayer:", e);
      mpStatus.textContent = "Error: Could not load multiplayer mode";
    }
  });
});

// ─── Phase 2: Map generation + spawn selection + engine start ─────────────────

async function startGame(username) {
  // 1. Hide lobby screen, reveal game canvas
  const lobbyScreen   = document.getElementById("lobby-screen");
  const gameContainer = document.getElementById("game-container");
  lobbyScreen.style.transition = "opacity 0.4s ease";
  lobbyScreen.style.opacity = "0";
  await wait(400);
  lobbyScreen.style.display = "none";
  gameContainer.style.display = "block";

  // 2. Bootstrap core objects
  const eventBus = new EventBus();
  const state    = new GameState();
  const canvas   = document.getElementById("game-canvas");
  const renderer = new MapRenderer(canvas, state, eventBus);
  renderer.resize();

  // 3. Show map-generation progress bar
  const progressEl = _createProgressBar();

  console.log("Generating map (async)…");
  const genPromise = MapGenerator.generateAsync(
    "medium",
    Date.now(),
    (pct, meta) => {
      progressEl.querySelector("span").textContent = `Generating map… ${pct}%`;
      if (renderer && meta && typeof meta.cy === "number") {
        const cy = meta.cy;
        for (const key of state.chunks.keys()) {
          if (key.endsWith(`,${cy}`)) {
            const [cx] = key.split(",").map(Number);
            renderer.markDirty(cx, cy);
          }
        }
      }
    },
    state.chunks,
  );

  let mapData;
  try {
    mapData = await Promise.race([
      genPromise,
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error("generation-timeout")), 20000),
      ),
    ]);
  } catch (err) {
    console.warn("Map generation timed out or failed:", err);
    mapData = {
      chunks: state.chunks,
      width:  state.mapWidth  || 512,
      height: state.mapHeight || 512,
      cities: state.cities    || [],
    };
  }

  state.mapWidth  = mapData.width;
  state.mapHeight = mapData.height;
  state.chunks    = mapData.chunks || state.chunks;
  state.cities    = mapData.cities || state.cities;
  document.body.removeChild(progressEl);

  // 4. Initialise TerritoryLayer (WebGL preferred, Canvas2D fallback)
  const webglTerritory = new WebGLTerritoryRenderer(state);
  const webglOk = webglTerritory.init(state.mapWidth, state.mapHeight);

  let territory;
  if (webglOk) {
    territory = webglTerritory;
    console.log("Using WebGL territory renderer");
  } else {
    territory = new TerritoryLayer(state);
    territory.init(state.mapWidth, state.mapHeight, renderer.ctx);
    console.log("Using Canvas2D territory renderer (fallback)");
  }
  territory.buildFromState();
  state.territoryLayer = territory;

  // Mark only visible+margin chunks dirty for initial render to avoid flooding the rebuild queue.
  // The TerritoryLayer handles the primary visual rendering, so chunk caching is a background concern.
  const marginChunks = 6; // rebuild 6 chunks beyond visible area in each direction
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

  // 5. Create factions (no spawn assignment yet)
  const playerFaction = state.createFaction({
    name:  username,
    color: "#3366ff",
  });
  state.playerFactionId = playerFaction.id;

  for (let i = 0; i < 7; i++) {
    state.createFaction({
      name:    `AI Nation ${i + 1}`,
      botType: "simple",
    });
  }

  // Initialise starting populations for all factions
  for (const faction of state.factions.values()) {
    faction.population      = 4000;
    faction.workerRatio     = 0.5;
    faction.offensiveRatio  = 0.5;
    faction.totalTroops     = faction.population * (1 - faction.workerRatio);
    faction.offensiveTroops = faction.totalTroops * faction.offensiveRatio;
    faction.defensiveTroops = faction.totalTroops * (1 - faction.offensiveRatio);
  }

  // 6. Initialise engine and UI (engine NOT started yet)
  const engine      = new GameEngine(state, eventBus);
  const uiManager   = new UIManager("ui-layer", engine, renderer, eventBus);
  const lobbyManager = new LobbyManager(state, eventBus, renderer);
  const perf        = new PerformanceOverlay(engine, renderer);
  document.body.appendChild(perf.element);

  // ── Building placement handler ─────────────────────────────
  eventBus.on(Events.BUILD_REQUEST, (payload) => {
    const { type, x, y, factionId, emoji } = payload;
    if (!factionId) return;

    // Try to place the building through the BuildingSystem
    const buildingSystem = engine.systems.find(s => s instanceof BuildingSystem);
    if (buildingSystem) {
      const building = buildingSystem.placeBuilding(factionId, x, y, type);
      if (building) {
        // Add a visual indicator on the map
        state.addBuildingIndicator(factionId, x, y, type, emoji);
        // Mark the chunk as dirty so it re-renders
        renderer.markDirtyTile(x, y);
      }
    }
  });

  window.addEventListener("resize", () => renderer.resize());

  // 7. Start render loop so the map is visible during spawn selection
  function renderLoop() {
    renderer.render();
    perf.update();
    requestAnimationFrame(renderLoop);
  }
  requestAnimationFrame(renderLoop);

  // Center camera on the middle of the map initially
  renderer.centerOnWithZoom(state.mapWidth / 2, state.mapHeight / 2, 1.5);

  // 8. Spawn-selection phase (10-second countdown, bots pick in parallel)
  await lobbyManager.startSpawnSelection(playerFaction.id, 10);

  // 9. All spawns are claimed — start the simulation
  engine.start();

  // Center on the player's actual spawn after selection
  if (playerFaction.spawnX && playerFaction.spawnY) {
    renderer.centerOnWithZoom(playerFaction.spawnX, playerFaction.spawnY, 2.5);
  }

  // Clean up resources when game ends
  eventBus.on(Events.GAME_END, () => {
    renderer.destroy();
  });

  // Expose for debugging
  window.game = { state, engine, renderer, uiManager, eventBus };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function wait(ms) {
  return new Promise((res) => setTimeout(res, ms));
}

function _createProgressBar() {
  const el = document.createElement("div");
  el.style.cssText = `
    position: fixed; inset: 0; z-index: 99998;
    display: flex; align-items: center; justify-content: center;
    background: radial-gradient(ellipse at 50% 30%, #0d1a33 0%, #060b14 55%, #000508 100%);
  `;
  el.innerHTML = `
    <div style="text-align:center; display:flex; flex-direction:column; align-items:center; gap:16px;">
      <div style="font-size:32px; filter:drop-shadow(0 0 20px rgba(59,130,246,0.6));">⚔️</div>
      <span style="font-size:15px; font-weight:600; color:#94a3b8; letter-spacing:1px; font-family:inherit;">
        Generating map… 0%
      </span>
      <div style="width:220px; height:4px; background:rgba(255,255,255,0.08); border-radius:2px; overflow:hidden;">
        <div id="gen-bar" style="height:100%; width:0%; background:linear-gradient(90deg,#2563eb,#7c3aed); border-radius:2px; transition:width 0.3s;"></div>
      </div>
    </div>
  `;
  document.body.appendChild(el);

  // Wire progress bar width to the span text changes (cheap trick)
  const span = el.querySelector("span");
  const bar  = el.querySelector("#gen-bar");
  const obs = new MutationObserver(() => {
    const match = span.textContent.match(/(\d+)%/);
    if (match) bar.style.width = match[1] + "%";
  });
  obs.observe(span, { childList: true, characterData: true, subtree: true });

  return el;
}
