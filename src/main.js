import { GameState } from "./engine/GameState.js";
import { GameEngine } from "./engine/GameEngine.js";
import { EventBus } from "./engine/EventBus.js";
import { MapGenerator } from "./map/MapGenerator.js";
import { MapRenderer } from "./rendering/MapRenderer.js";
import { TerritoryLayer } from "./rendering/TerritoryLayer.js";
import { SPAWN_RADIUS, SPAWN_REINFORCEMENT } from "./config/constants.js";
import { UIManager } from "./ui/UIManager.js";
import { PerformanceOverlay } from "./ui/PerformanceOverlay.js";
import { LobbyManager } from "./lobby/LobbyManager.js";

// ─── Phase 1: Wire up the pre-game lobby screen ───────────────────────────────

document.addEventListener("DOMContentLoaded", () => {
  const startBtn   = document.getElementById("lobby-start-btn");
  const nameInput  = document.getElementById("lobby-username-input");
  const errorEl    = document.getElementById("lobby-input-error");

  // Dismiss validation error on any input change
  nameInput.addEventListener("input", () => {
    errorEl.hidden = true;
    nameInput.classList.remove("error");
  });

  // Also allow Enter key to trigger start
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
    // Disable button immediately to prevent double-clicks
    startBtn.disabled = true;
    startBtn.querySelector(".lobby-btn-text").textContent = "Loading…";
    startGame(username);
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

  // 4. Initialise TerritoryLayer
  const territory = new TerritoryLayer(state);
  territory.init(state.mapWidth, state.mapHeight, renderer.ctx);
  territory.buildFromState();
  state.territoryLayer = territory;

  // Mark all chunks dirty for initial render
  for (const key of state.chunks.keys()) {
    const [cx, cy] = key.split(",").map(Number);
    renderer.markDirty(cx, cy);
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
