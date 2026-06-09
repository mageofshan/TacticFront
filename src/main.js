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

document.addEventListener("DOMContentLoaded", async () => {
  const eventBus = new EventBus();
  const state = new GameState();
  // 1. Prepare UI and renderer early so progress updates can mark dirty chunks
  const canvas = document.getElementById("game-canvas");
  const renderer = new MapRenderer(canvas, state, eventBus);

  const progressEl = document.createElement("div");
  progressEl.id = "map-progress";
  progressEl.style.position = "absolute";
  progressEl.style.left = "12px";
  progressEl.style.top = "12px";
  progressEl.style.padding = "8px 12px";
  progressEl.style.background = "rgba(0,0,0,0.6)";
  progressEl.style.color = "#fff";
  progressEl.style.fontFamily = "sans-serif";
  progressEl.style.zIndex = "9999";
  progressEl.innerText = "Generating map... 0%";
  document.body.appendChild(progressEl);

  console.log("Generating map (async)...");
  // Use medium size by default for prototype to limit initial lag
  // Timeout after 20s — use partial map if generation not finished
  const genPromise = MapGenerator.generateAsync(
    "medium",
    Date.now(),
    (pct, meta) => {
      progressEl.innerText = `Generating map... ${pct}%`;
      // If meta contains cy, mark that row's chunks as dirty on renderer so they render progressively
      if (renderer && meta && typeof meta.cy === "number") {
        const cy = meta.cy;
        // Mark all chunks in this row dirty (cx from 0..chunksX)
        // We don't know chunksX here; attempt to mark any existing keys in state.chunks that match the cy
        for (const key of state.chunks.keys()) {
          if (key.endsWith(`,${cy}`)) {
            const [cx, _] = key.split(",").map(Number);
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
    console.warn(
      "Map generation did not finish before timeout or failed:",
      err,
    );
    // Use partial state.chunks if available
    mapData = {
      chunks: state.chunks,
      width: state.mapWidth || 512,
      height: state.mapHeight || 512,
      cities: state.cities || [],
    };
  }
  state.mapWidth = mapData.width;
  state.mapHeight = mapData.height;
  // If mapData.chunks is the same Map as state.chunks (because we wrote into targetMap), keep it
  state.chunks = mapData.chunks || state.chunks;
  state.cities = mapData.cities || state.cities;
  document.body.removeChild(progressEl);

  // Initialize TerritoryLayer for fast pixel-buffer rendering
  const territory = new TerritoryLayer(state);
  territory.init(state.mapWidth, state.mapHeight, renderer.ctx);
  // populate from existing chunks
  territory.buildFromState();
  state.territoryLayer = territory;

  // Mark all discovered chunks dirty so renderer will build caches progressively
  for (const key of state.chunks.keys()) {
    const [cx, cy] = key.split(",").map(Number);
    renderer.markDirty(cx, cy);
  }

  // 2. Setup Factions
  const playerFaction = state.createFaction({
    name: "Player Empire",
    color: "#3366ff",
  });
  state.playerFactionId = playerFaction.id;

  // Assign spawn points from cities
  if (state.cities.length > 0) {
    const capital =
      state.cities.find((c) => c.tier === "capital") || state.cities[0];
    playerFaction.spawnX = capital.x;
    playerFaction.spawnY = capital.y;
    capital.factionId = playerFaction.id;
    // Claim a small spawn circle for the player instead of a single tile
    state.claimCircle(
      capital.x,
      capital.y,
      SPAWN_RADIUS,
      playerFaction.factionIndex,
      SPAWN_REINFORCEMENT,
    );
  }

  // Setup AI Factions
  for (let i = 0; i < 7; i++) {
    const ai = state.createFaction({
      name: `AI Nation ${i + 1}`,
      botType: "simple",
    });
    const unusedCity = state.cities.find(
      (c) => c.tier === "capital" && !c.factionId,
    );
    if (unusedCity) {
      ai.spawnX = unusedCity.x;
      ai.spawnY = unusedCity.y;
      unusedCity.factionId = ai.id;
      state.claimCircle(
        unusedCity.x,
        unusedCity.y,
        SPAWN_RADIUS,
        ai.factionIndex,
        SPAWN_REINFORCEMENT,
      );
    }
  }

  // Seed initial troops and spawn starter armies to create early activity
  for (const faction of state.factions.values()) {
    faction.totalTroops = 1200; // starter pool
    // Create a small garrison army at spawn
    const army = state.createArmy(
      faction.id,
      faction.spawnX,
      faction.spawnY,
      600,
      false,
    );
    army.status = "holding";
  }

  // 3. Initialize Engine
  const engine = new GameEngine(state, eventBus);
  const uiManager = new UIManager("ui-layer", engine, renderer, eventBus);
  const lobbyManager = new LobbyManager(state, eventBus, renderer);
  const perf = new PerformanceOverlay(engine, renderer);
  document.body.appendChild(perf.element);

  // 4. Handle Resize
  window.addEventListener("resize", () => renderer.resize());
  renderer.resize();

  // Center camera on player spawn
  renderer.centerOnWithZoom(playerFaction.spawnX, playerFaction.spawnY, 2.0);

  // Mark all chunks dirty so renderer will build caches progressively
  // already marked earlier

  // Render Loop
  function renderLoop() {
    renderer.render();
    perf.update();
    requestAnimationFrame(renderLoop);
  }

  // Start
  // Start render loop immediately so the map is visible and rebuildQueue is processed
  requestAnimationFrame(renderLoop);

  // Run spawn selection lobby before starting the simulation (15s)
  await lobbyManager.startSpawnSelection(playerFaction.id, 15);

  // Start the simulation tick loop after lobby resolution
  engine.start();

  // Expose to window for debugging
  window.game = { state, engine, renderer, uiManager, eventBus };
});
