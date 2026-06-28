// ═══════════════════════════════════════════════════════════════
// UI MANAGER — Top bar, radial menu, and faction command panel
// ═══════════════════════════════════════════════════════════════

import { Events } from "../../core/engine/EventBus.js";
import { BUILDINGS } from "../../core/config/buildingData.js";

export class UIManager {
  constructor(layerId, engine, renderer, eventBus) {
    this.engine = engine;
    this.state = engine.state;
    this.renderer = renderer;
    this.eventBus = eventBus;
    this.layer = document.getElementById(layerId);

    // Radial menu state
    this.radialTarget = null; // { gx, gy }

    this._buildTopBar();
    this._buildFactionPanel();
    this._setupRadialMenu();
    this._setupListeners();
  }

  // ─── Top bar ───────────────────────────────────────────────────────────────

  _buildTopBar() {
    this.topBar = document.createElement("div");
    this.topBar.className = "top-bar";
    this.topBar.innerHTML = `
      <div class="resource-group"><span class="res-icon">💰</span><span id="res-gold" class="res-value">0</span></div>
      <div class="resource-group"><span class="res-icon">⚡</span><span id="res-prod" class="res-value">0</span></div>
      <div class="resource-group"><span class="res-icon">👥</span><span id="res-pop" class="res-value">0</span></div>
      <div class="resource-group"><span class="res-icon">🔬</span><span id="res-research" class="res-value">0</span></div>
      <div class="resource-group"><span class="res-icon">⚔️</span><span id="res-troops" class="res-value">0</span></div>
      <div class="resource-group"><span class="res-icon">🛡️</span><span id="res-shield" class="res-value">0</span></div>
      <div class="spacer"></div>
      <div class="resource-group"><span id="res-season">🌸 Spring</span></div>
      <div class="time-controls">
        <button id="btn-pause">⏸</button>
        <button id="btn-speed1">1x</button>
        <button id="btn-speed3">3x</button>
      </div>
    `;
    this.layer.appendChild(this.topBar);

    // Time controls
    this.topBar.querySelector("#btn-pause").addEventListener("click", () => {
      if (this.engine.running) this.engine.pause();
      else this.engine.resume();
    });
    this.topBar.querySelector("#btn-speed1").addEventListener("click", () => {
      this.state.gameSpeed = 1;
    });
    this.topBar.querySelector("#btn-speed3").addEventListener("click", () => {
      this.state.gameSpeed = 3;
    });
  }

  // ─── Faction Panel ─────────────────────────────────────────────────────────

  _buildFactionPanel() {
    const pf = this.state.factions.get(this.state.playerFactionId);
    this.factionPanel = document.createElement("div");
    this.factionPanel.className = "faction-panel";
    this.factionPanel.innerHTML = `
      <div class="faction-panel-header">
        <span class="panel-badge" style="color:${pf?.color || '#3366ff'}">●</span>
        <span class="panel-title">FACTION COMMAND</span>
      </div>

      <div class="stat-row">
        <span>👥 Population:</span>
        <span id="panel-pop">0</span>
      </div>
      <div class="stat-row">
        <span>🏙️ Max Pop:</span>
        <span id="panel-max-pop">0</span>
      </div>
      <div class="stat-row">
        <span>🛡️ Shield:</span>
        <span id="panel-shield">—</span>
      </div>

      <hr class="panel-divider"/>

      <!-- Worker / Troop Split -->
      <div class="control-group">
        <div class="control-header">
          <span>💼 Workers vs ⚔️ Troops</span>
          <span id="worker-pct" class="ratio-percent">50% / 50%</span>
        </div>
        <div class="split-bar">
          <div id="split-worker" class="split-segment split-left" style="width:50%"></div>
          <div id="split-troop" class="split-segment split-right" style="width:50%"></div>
        </div>
        <input id="slider-worker" class="custom-slider" type="range" min="0" max="100" value="50" />
        <div class="slider-labels">
          <span id="worker-count">Workers: 0</span>
          <span id="troop-count">Troops: 0</span>
        </div>
      </div>

      <hr class="panel-divider"/>

      <!-- Defense / Attack Split -->
      <div class="control-group" id="troop-split-group">
        <div class="control-header">
          <span>🛡️ Defense vs 🔥 Attack</span>
          <span id="off-pct" class="ratio-percent">50% / 50%</span>
        </div>
        <div class="split-bar">
          <div id="split-def" class="split-segment split-defense" style="width:50%"></div>
          <div id="split-atk" class="split-segment split-attack" style="width:50%"></div>
        </div>
        <input id="slider-off" class="custom-slider" type="range" min="0" max="100" value="50" />
        <div class="slider-labels">
          <span id="def-count">Defending: 0</span>
          <span id="atk-count">Attacking: 0</span>
        </div>
      </div>

      <hr class="panel-divider"/>

      <!-- Target -->
      <div class="target-panel">
        <div class="target-title">🎯 CURRENT MISSION</div>
        <div id="target-status" class="target-status">
          Target: None<br/>
          <span class="target-instructions">Right-click map to Launch Attack</span>
        </div>
      </div>
    `;
    this.layer.appendChild(this.factionPanel);

    // ── Slider bindings ────────────────────────────────────────────────────
    const workerSlider = this.factionPanel.querySelector("#slider-worker");
    workerSlider.addEventListener("input", () => {
      const pf = this.state.factions.get(this.state.playerFactionId);
      if (!pf) return;
      pf.workerRatio = workerSlider.value / 100;
    });

    const offSlider = this.factionPanel.querySelector("#slider-off");
    offSlider.addEventListener("input", () => {
      const pf = this.state.factions.get(this.state.playerFactionId);
      if (!pf) return;
      pf.offensiveRatio = offSlider.value / 100;
    });
  }

  // ─── Radial menu ───────────────────────────────────────────────────────────

  _setupRadialMenu() {
    this.radialMenu = document.createElement("div");
    this.radialMenu.className = "radial-menu";
    this.radialMenu.style.display = "none";
    this.radialMenu.innerHTML = `
      <div class="radial-center"></div>
    `;
    this.layer.appendChild(this.radialMenu);

    // Define menu buttons with angle offset
    this.radialButtons = [
      {
        label: "🏗️",
        tooltip: "Build",
        action: () => this._openBuildingMenu(),
        angle: 0,
      },
      {
        label: "⚔️",
        tooltip: "Attack",
        action: () => this._commandAttack(),
        angle: 90,
      },
      {
        label: "🔍",
        tooltip: "Info",
        action: () => this._showTileInfo(),
        angle: 180,
      },
      {
        label: "🚫",
        tooltip: "Cancel",
        action: () => this._hideRadialMenu(),
        angle: 270,
      },
    ];

    this.radialButtons.forEach((def) => {
      const btn = document.createElement("button");
      btn.className = "radial-btn";
      btn.textContent = def.label;
      btn.title = def.tooltip;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        def.action();
        this._hideRadialMenu();
      });
      this.radialMenu.appendChild(btn);
    });
  }

  _showRadialMenu(sx, sy) {
    this.radialMenu.style.left = `${sx}px`;
    this.radialMenu.style.top = `${sy}px`;
    this.radialMenu.style.display = "block";

    const radius = 70;
    const btns = this.radialMenu.querySelectorAll(".radial-btn");
    this.radialButtons.forEach((def, i) => {
      const rad = ((def.angle - 90) * Math.PI) / 180;
      const x = Math.cos(rad) * radius - 30;
      const y = Math.sin(rad) * radius - 30;
      btns[i].style.transform = `translate(${x}px, ${y}px)`;
    });
  }

  _hideRadialMenu() {
    this.radialMenu.style.display = "none";
  }

  // ─── Building Menu ─────────────────────────────────────────────────────────

  _openBuildingMenu() {
    // Remove any old modal
    const old = this.layer.querySelector(".building-menu-modal");
    if (old) old.remove();

    const pf = this.state.factions.get(this.state.playerFactionId);
    if (!pf) return;

    // Category tabs
    const categories = [...new Set(Object.values(BUILDINGS).map((b) => b.tab))];

    const modal = document.createElement("div");
    modal.className = "building-menu-modal";

    const container = document.createElement("div");
    container.className = "building-menu-container";
    modal.appendChild(container);

    // Header
    const header = document.createElement("div");
    header.className = "building-menu-header";
    header.innerHTML = `
      <h2>🏗️ Build</h2>
      <button class="building-menu-close-btn">✕</button>
    `;
    container.appendChild(header);
    header
      .querySelector(".building-menu-close-btn")
      .addEventListener("click", () => modal.remove());

    // Tabs
    const tabs = document.createElement("div");
    tabs.className = "building-menu-tabs";
    categories.forEach((cat, idx) => {
      const btn = document.createElement("button");
      btn.className = "building-tab-btn" + (idx === 0 ? " active" : "");
      btn.textContent = cat;
      btn.addEventListener("click", () => {
        tabs
          .querySelectorAll(".building-tab-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderGrid(cat);
      });
      tabs.appendChild(btn);
    });
    container.appendChild(tabs);

    // Grid
    const grid = document.createElement("div");
    grid.className = "building-menu-grid";
    container.appendChild(grid);

    const renderGrid = (cat) => {
      grid.innerHTML = "";
      const entries = Object.entries(BUILDINGS).filter(([, b]) => b.tab === cat);
      entries.forEach(([typeId, def]) => {
        const card = document.createElement("div");
        card.className = "building-card";
        card.dataset.buildingType = typeId;

        // Check affordability & limits
        const canAfford = (pf.gold || 0) >= def.goldCost;
        let atLimit = false;
        if (def.unique) {
          const existing = (this.state.buildings || []).filter(
            (b) =>
              b.type === typeId && b.factionId === this.state.playerFactionId,
          );
          if (existing.length > 0) atLimit = true;
        }
        if (!canAfford || atLimit) card.classList.add("disabled");

        // Top row: icon + name + cost
        const top = document.createElement("div");
        top.className = "building-card-top";
        top.innerHTML = `
          <div class="building-icon-box">${def.icon || "🏠"}</div>
          <div class="building-info-box">
            <div class="building-name">
              ${def.name}
              ${def.unique ? '<span class="building-badge unique">Unique</span>' : ""}
            </div>
            <div class="building-cost">💰 ${def.goldCost}</div>
          </div>
        `;
        card.appendChild(top);

        // Stats row
        if (def.stats) {
          const statsRow = document.createElement("div");
          statsRow.className = "building-stats";
          statsRow.innerHTML = def.stats;
          card.appendChild(statsRow);
        }

        // Effect
        if (def.effect) {
          const effectEl = document.createElement("div");
          effectEl.className = "building-effect";
          effectEl.textContent = def.effect;
          card.appendChild(effectEl);
        }

        // Terrain requirement
        if (def.terrainReq) {
          const terrEl = document.createElement("div");
          terrEl.className = "building-terrain-req";
          terrEl.textContent = `Requires: ${def.terrainReq} terrain`;
          card.appendChild(terrEl);
        }

        // Disable reason
        if (!canAfford) {
          const errEl = document.createElement("div");
          errEl.className = "building-error";
          errEl.textContent = `Need ${def.goldCost - (pf.gold || 0)} more gold`;
          card.appendChild(errEl);
        }
        if (atLimit) {
          const errEl = document.createElement("div");
          errEl.className = "building-error";
          errEl.textContent = "Already built (unique)";
          card.appendChild(errEl);
        }

        // Click handler
        if (!card.classList.contains("disabled")) {
          card.addEventListener("click", () => {
            this._placeBuilding(def, typeId);
            modal.remove();
          });
        }

        grid.appendChild(card);
      });
    };

    renderGrid(categories[0]);
    this.layer.appendChild(modal);

    // Close on backdrop click
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  _placeBuilding(def, typeId) {
    if (!this.radialTarget) return;
    const { gx, gy } = this.radialTarget;
    this._doPlaceBuilding(typeId || def.type || def.id, gx, gy);
  }

  /**
   * Enter building placement mode.
   * The next left-click on the map will place the selected building.
   */
  enterPlacementMode(opts) {
    if (!opts || !opts.type) return;

    this._placementMode = {
      type: opts.type,
      buildingDef: BUILDINGS[opts.type],
    };

    // Show a visual cursor change
    this.renderer.canvas.style.cursor = 'crosshair';

    // Listen for the next click on the canvas
    this._placementClickHandler = (e) => {
      if (e.button !== 0) return; // Left click only
      const rect = this.renderer.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const tile = this.renderer.screenToTile(sx, sy);
      if (tile) {
        this._doPlaceBuilding(this._placementMode.type, tile.gx, tile.gy);
      }
      this._exitPlacementMode();
    };

    this.renderer.canvas.addEventListener('click', this._placementClickHandler);
  }

  _exitPlacementMode() {
    this._placementMode = null;
    this.renderer.canvas.style.cursor = '';
    if (this._placementClickHandler) {
      this.renderer.canvas.removeEventListener('click', this._placementClickHandler);
      this._placementClickHandler = null;
    }
  }

  /**
   * Core building placement: emit BUILD_REQUEST for the engine to process.
   */
  _doPlaceBuilding(type, x, y) {
    const factionId = this.state.playerFactionId;
    if (!factionId) return;

    // Check for existing indicator at this tile
    if (this.state.hasBuildingIndicator && this.state.hasBuildingIndicator(x, y)) {
      return; // Tile already occupied by another building indicator
    }

    const buildingDef = BUILDINGS[type];
    if (!buildingDef) return;

    // Find the emoji for this building type
    const BUILDING_EMOJIS = {
      barracks: "💂", fortress: "🏰", airbase_1: "🛫", airbase_2: "🛫", airbase_3: "🛫",
      missile_launcher: "🚀", missile_defense: "🛡️", port: "⚓",
      farm: "🌾", market: "🪙", mine_iron: "⛏️", mine_coal: "🪨", lumber_mill: "🪓",
      national_bank: "🏦", customs_house: "🏢",
      coal_plant: "🏭", solar_farm: "☀️", wind_farm: "💨", hydro_dam: "🌊",
      fossil_plant: "🔥", geothermal: "🌋", nuclear_plant: "⚛️",
      science_lab: "🧪", theological_academy: "⛪", civic_hall: "🏛️",
      powder_mill: "💥", foundry: "⚒️", blast_furnace: "🔥", rolling_mill: "⚙️",
      robotics_lab: "🤖", auto_war_factory: "🤖⚔️",
      temple: "🛕", scripture_house: "📜", monastery_university: "🏫", great_archive: "📚",
      keep: "🏯", tax_office: "✍️", parliament: "🏛️", propaganda_ministry: "📢",
      war_economy_bureau: "📈", grand_shrine: "⛩️", tithe_collector: "💰",
      order_commandery: "🛡️⚔️", reliquary: "🏺", crusade_hall: "⚔️🚩",
      pilgrim_road: "🛣️", theocratic_palace: "👑", inquisition_office: "👁️",
    };
    const emoji = buildingDef.icon || BUILDING_EMOJIS[type] || "🏗️";

    // Emit BUILD_REQUEST for the engine to process
    this.eventBus.emit(Events.BUILD_REQUEST, {
      type,
      x,
      y,
      factionId,
      emoji,
    });
  }

  // ─── Commands ──────────────────────────────────────────────────────────────

  _commandAttack() {
    if (!this.radialTarget) return;
    const { gx, gy } = this.radialTarget;

    const pf = this.state.factions.get(this.state.playerFactionId);
    if (!pf) return;

    // Validate target tile
    const tileData = this.state.getTile(gx, gy);
    if (!tileData) return;
    if (tileData.owner === pf.factionIndex) {
      alert("You cannot attack your own territory!");
      return;
    }
    if (tileData.terrain === 4) {
      alert("Cannot attack deep water!");
      return;
    }

    // Check available troops
    const send = Math.min(
      800,
      Math.floor((pf.totalTroops || 0) * pf.offensiveRatio) || 100,
    );
    if (send <= 0) {
      alert("You have no attacking troops! Increase your Attack Ratio and Troop Ratio in the Faction Command panel.");
      return;
    }

    // Create army at faction's spawn and issue move order toward target
    const army = this.state.createArmy(pf.id, pf.spawnX, pf.spawnY, send, true);
    army.targetX = gx;
    army.targetY = gy;
    army.status = "moving";
    pf.totalTroops = Math.max(0, (pf.totalTroops || 0) - send);

    // Set attack target for map rendering
    pf.attackTarget = { x: gx, y: gy };

    this.eventBus.emit("attack:launched", { factionId: pf.id, targetX: gx, targetY: gy, troopCount: send });
  }

  _showTileInfo() {
    if (!this.radialTarget) return;
    const { gx, gy } = this.radialTarget;
    const terrain = this.state.getTerrain(gx, gy);
    const owner = this.state.getTileOwnerIndex(gx, gy);
    console.log(`Tile (${gx},${gy}) terrain=${terrain} owner=${owner}`);
  }

  // ─── Listeners ─────────────────────────────────────────────────────────────

  _setupListeners() {
    // Right-click shows radial menu
    this.renderer.canvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const rect = this.renderer.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const tile = this.renderer.screenToTile(sx, sy);
      if (tile) {
        this.radialTarget = tile;
        this._showRadialMenu(sx, sy);
      }
    });

    // Left-click hides radial
    this.renderer.canvas.addEventListener("click", () => {
      this._hideRadialMenu();
    });

    // Update on tick
    this.eventBus.on(Events.TICK, () => this._update());
  }

  _update() {
    const pf = this.state.factions.get(this.state.playerFactionId);
    if (!pf) return;

    // Resources
    document.getElementById("res-gold").textContent = Math.floor(
      pf.gold || 0,
    );
    const energyNet = (pf.energyProduction || 0) - (pf.energyConsumption || 0);
    const energySign = energyNet >= 0 ? "+" : "";
    document.getElementById("res-prod").textContent =
      `${Math.floor(pf.energy || 0)} (${energySign}${Math.floor(energyNet)})`;
    document.getElementById("res-pop").textContent = Math.floor(
      pf.population || 0,
    );
    document.getElementById("res-research").textContent = Math.floor(
      pf.sciencePoints || 0,
    );
    document.getElementById("res-troops").textContent = Math.floor(
      pf.totalTroops || 0,
    );
    document.getElementById("res-shield").textContent =
      pf.shieldValue !== undefined ? pf.shieldValue : "—";

    // Season
    const seasonNames = ["🌸 Spring", "☀️ Summer", "🍂 Autumn", "❄️ Winter"];
    const seasonIdx =
      Math.floor(this.state.currentTick / (this.state.ticksPerSeason || 300)) %
      4;
    document.getElementById("res-season").textContent = seasonNames[seasonIdx];

    // Faction Panel
    const pop = Math.floor(pf.population || 0);
    this.factionPanel.querySelector("#panel-pop").textContent = pop;
    this.factionPanel.querySelector("#panel-max-pop").textContent =
      pf.maxPopulation !== undefined ? Math.floor(pf.maxPopulation).toLocaleString() : "—";
    this.factionPanel.querySelector("#panel-shield").textContent =
      pf.shieldValue !== undefined ? pf.shieldValue : "—";

    const wr = pf.workerRatio ?? 0.5;
    const workers = Math.floor(pop * wr);
    const troops = pop - workers;
    this.factionPanel.querySelector("#worker-pct").textContent =
      `${Math.round(wr * 100)}% / ${Math.round((1 - wr) * 100)}%`;
    this.factionPanel.querySelector("#split-worker").style.width =
      `${wr * 100}%`;
    this.factionPanel.querySelector("#split-troop").style.width =
      `${(1 - wr) * 100}%`;
    this.factionPanel.querySelector("#worker-count").textContent =
      `Workers: ${workers}`;
    this.factionPanel.querySelector("#troop-count").textContent =
      `Troops: ${troops}`;

    const or = pf.offensiveRatio ?? 0.5;
    const def = Math.floor(troops * (1 - or));
    const atk = troops - def;
    this.factionPanel.querySelector("#off-pct").textContent =
      `${Math.round((1 - or) * 100)}% / ${Math.round(or * 100)}%`;
    this.factionPanel.querySelector("#split-def").style.width =
      `${(1 - or) * 100}%`;
    this.factionPanel.querySelector("#split-atk").style.width =
      `${or * 100}%`;
    this.factionPanel.querySelector("#def-count").textContent =
      `Defending: ${def}`;
    this.factionPanel.querySelector("#atk-count").textContent =
      `Attacking: ${atk}`;

    // Disable troop split if no troops
    const troopGroup = this.factionPanel.querySelector("#troop-split-group");
    if (troops <= 0) troopGroup.classList.add("disabled");
    else troopGroup.classList.remove("disabled");

    // Target
    const targetEl = this.factionPanel.querySelector("#target-status");
    if (pf.attackTarget) {
      targetEl.innerHTML = `
        <span class="target-active-badge">ACTIVE</span>
        Target: (${pf.attackTarget.x}, ${pf.attackTarget.y})<br/>
        <span class="target-instructions-active">Troops en route — right-click to redirect</span>
      `;
    } else {
      targetEl.innerHTML = `
        Target: None<br/>
        <span class="target-instructions">Right-click map to Launch Attack</span>
      `;
    }
  }
}