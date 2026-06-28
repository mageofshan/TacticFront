import { BUILDINGS, getBuildingsForTab, canBuild } from "../../../core/config/buildingData.js";

// Mapping building IDs to premium looking emojis
const BUILDING_EMOJIS = {
  barracks: "💂",
  fortress: "🏰",
  airbase_1: "🛫",
  airbase_2: "🛫",
  airbase_3: "🛫",
  missile_launcher: "🚀",
  missile_defense: "🛡️",
  port: "⚓",
  farm: "🌾",
  market: "🪙",
  mine_iron: "⛏️",
  mine_coal: "🪨",
  lumber_mill: "🪓",
  national_bank: "🏦",
  customs_house: "🏢",
  coal_plant: "🏭",
  solar_farm: "☀️",
  wind_farm: "💨",
  hydro_dam: "🌊",
  fossil_plant: "🔥",
  geothermal: "🌋",
  nuclear_plant: "⚛️",
  science_lab: "🧪",
  theological_academy: "⛪",
  civic_hall: "🏛️",
  powder_mill: "💥",
  foundry: "⚒️",
  blast_furnace: "🔥",
  rolling_mill: "⚙️",
  robotics_lab: "🤖",
  auto_war_factory: "🤖⚔️",
  temple: "🛕",
  scripture_house: "📜",
  monastery_university: "🏫",
  great_archive: "📚",
  keep: "🏯",
  tax_office: "✍️",
  parliament: "🏛️",
  propaganda_ministry: "📢",
  war_economy_bureau: "📈",
  grand_shrine: "⛩️",
  tithe_collector: "💰",
  order_commandery: "🛡️⚔️",
  reliquary: "🏺",
  crusade_hall: "⚔️🚩",
  pilgrim_road: "🛣️",
  theocratic_palace: "👑",
  inquisition_office: "👁️"
};

export class BuildingMenu {
  constructor(uiManager) {
    this.uiManager = uiManager;
    this.element = document.createElement("div");
    this.element.className = "building-menu-modal";
    this.element.style.display = "none";

    this.currentTab = "military"; // default tab

    // Prevent map interactions when interacting with the menu
    this.element.addEventListener("mousedown", (e) => e.stopPropagation());
    this.element.addEventListener("click", (e) => e.stopPropagation());
    this.element.addEventListener("wheel", (e) => e.stopPropagation());
    this.element.addEventListener("contextmenu", (e) => e.stopPropagation());

    this.render();
  }

  show() {
    this.element.style.display = "flex";
    this.update();
  }

  hide() {
    this.element.style.display = "none";
  }

  setTab(tab) {
    this.currentTab = tab;
    this.update();
  }

  render() {
    this.element.innerHTML = `
      <div class="building-menu-container">
        <div class="building-menu-header">
          <h2>🏗️ Construction Yard</h2>
          <button class="building-menu-close-btn" id="ui-building-menu-close">✕</button>
        </div>
        
        <div class="building-menu-tabs">
          <button class="building-tab-btn" data-tab="military">Military</button>
          <button class="building-tab-btn" data-tab="economic">Economic</button>
          <button class="building-tab-btn" data-tab="energy">Energy</button>
          <button class="building-tab-btn" data-tab="research">Research</button>
        </div>

        <div class="building-menu-grid" id="ui-building-grid">
          <!-- Building cards will be inserted here -->
        </div>
      </div>
    `;

    this._bind();
  }

  _bind() {
    // Close button
    this.element.querySelector("#ui-building-menu-close").addEventListener("click", () => {
      this.hide();
    });

    // Tab buttons
    const tabBtns = this.element.querySelectorAll(".building-tab-btn");
    tabBtns.forEach(btn => {
      btn.addEventListener("click", (e) => {
        const tab = e.target.getAttribute("data-tab");
        this.setTab(tab);
      });
    });
  }

  update() {
    const state = this.uiManager.engine.state;
    const pf = state.getPlayerFaction();
    if (!pf) return;

    // Update active tab styling
    const tabBtns = this.element.querySelectorAll(".building-tab-btn");
    tabBtns.forEach(btn => {
      const tab = btn.getAttribute("data-tab");
      if (tab === this.currentTab) {
        btn.classList.add("active");
      } else {
        btn.classList.remove("active");
      }
    });

    // Load buildings for this tab
    const buildings = getBuildingsForTab(this.currentTab);
    const grid = this.element.querySelector("#ui-building-grid");
    grid.innerHTML = "";

    buildings.forEach(b => {
      const isAffordable = pf.gold >= b.goldCost;
      let hasResearch = true;
      let researchName = "";

      if (b.researchReq) {
        const rp = state.research.get(pf.id);
        hasResearch = rp && rp.completed.has(b.researchReq);
        // Find research name from game config if we want, or just format the key
        researchName = b.researchReq.replace("sci_", "Science: ").replace("theo_", "Theology: ").replace("gov_", "Gov: ").replace("rel_", "Religion: ");
      }

      // Check upgrades
      let hasParent = true;
      if (b.requires) {
        const parentBuilding = state.buildings.find(
          bld => bld.factionId === pf.id && bld.type === b.requires
        );
        hasParent = !!parentBuilding;
      }

      // Check unique
      let isUniqueSatisfied = true;
      if (b.unique) {
        const existing = state.buildings.filter(
          bld => bld.factionId === pf.id && bld.type === b.id
        );
        isUniqueSatisfied = existing.length === 0;
      }

      const meetsPrereqs = hasResearch && hasParent && isUniqueSatisfied;
      const canBuildThis = meetsPrereqs && isAffordable;

      const emoji = BUILDING_EMOJIS[b.id] || "🏢";

      const card = document.createElement("div");
      card.className = `building-card ${!canBuildThis ? "disabled" : ""}`;
      
      let badgeHtml = "";
      if (b.unique) {
        badgeHtml = `<span class="building-badge unique">Unique</span>`;
      } else if (b.requires) {
        badgeHtml = `<span class="building-badge upgrade">Upgrade</span>`;
      }

      let errorMsgHtml = "";
      if (!isUniqueSatisfied) {
        errorMsgHtml = `<span class="building-error">Already built (Max 1)</span>`;
      } else if (!hasResearch) {
        errorMsgHtml = `<span class="building-error">Locked: ${researchName}</span>`;
      } else if (!hasParent) {
        const parentName = BUILDINGS[b.requires]?.name || b.requires;
        errorMsgHtml = `<span class="building-error">Requires ${parentName}</span>`;
      } else if (!isAffordable) {
        errorMsgHtml = `<span class="building-error">Need ${b.goldCost - pf.gold} Gold</span>`;
      }

      let terrainReqHtml = "";
      if (b.terrainReq) {
        terrainReqHtml = `<div class="building-terrain-req">Terrain: ${b.terrainReq}</div>`;
      }

      card.innerHTML = `
        <div class="building-card-top">
          <div class="building-icon-box">${emoji}</div>
          <div class="building-info-box">
            <div class="building-name">${b.name} ${badgeHtml}</div>
            <div class="building-cost">🪙 ${b.goldCost} Gold</div>
          </div>
        </div>
        <div class="building-stats">
          ${b.workers ? `<span>👷 ${b.workers} Workers</span>` : ""}
          ${b.energyUse ? `<span>⚡ ${b.energyUse} Energy</span>` : ""}
          ${b.energyOutput ? `<span>⚡ +${b.energyOutput} Energy</span>` : ""}
        </div>
        <div class="building-effect">${b.effect || `Generates resources or defense.`}</div>
        ${terrainReqHtml}
        ${errorMsgHtml}
      `;

      if (canBuildThis) {
        card.addEventListener("click", () => {
          this.uiManager.enterPlacementMode({ type: b.id });
          this.hide();
        });
      }

      grid.appendChild(card);
    });
  }
}
