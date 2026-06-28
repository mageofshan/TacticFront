import { Events } from "../../../core/engine/EventBus.js";

export class FactionPanel {
  constructor(uiManager) {
    this.uiManager = uiManager;
    this.element = document.createElement("div");
    this.element.className = "faction-panel";
    
    // Prevent mouse clicks on the panel from panning or zooming the map
    this.element.addEventListener("mousedown", (e) => e.stopPropagation());
    this.element.addEventListener("click", (e) => e.stopPropagation());
    this.element.addEventListener("wheel", (e) => e.stopPropagation());
    this.element.addEventListener("contextmenu", (e) => e.stopPropagation());

    this.render();
  }

  render() {
    this.element.innerHTML = `
      <div class="faction-panel-header">
        <span class="panel-badge" id="ui-faction-color-dot"></span>
        <span class="panel-title" id="ui-faction-name">FACTION COMMAND</span>
      </div>
      
      <div class="stat-row">
        <span>👥 Population:</span>
        <strong id="ui-panel-population">0</strong>
      </div>
      
      <hr class="panel-divider" />
      
      <!-- Population Allocation Slider -->
      <div class="control-group">
        <div class="control-header">
          <span>💼 Workers vs ⚔️ Troops</span>
          <span id="ui-pop-ratio-text" class="ratio-percent">50% / 50%</span>
        </div>
        <div class="split-bar" id="ui-pop-split-bar">
          <div class="split-segment split-left" style="width: 50%;"></div>
          <div class="split-segment split-right" style="width: 50%;"></div>
        </div>
        <input type="range" id="ui-slider-worker-ratio" class="custom-slider" min="0" max="100" value="50" />
        <div class="slider-labels">
          <span id="ui-panel-workers-count">Workers: 0</span>
          <span id="ui-panel-troops-count">Troops: 0</span>
        </div>
      </div>

      <!-- Attack Ratio Slider -->
      <div class="control-group" id="ui-attack-control-group">
        <div class="control-header">
          <span>🛡️ Defense vs 🔥 Attack</span>
          <span id="ui-attack-ratio-text" class="ratio-percent">50% / 50%</span>
        </div>
        <div class="split-bar" id="ui-attack-split-bar">
          <div class="split-segment split-defense" style="width: 50%;"></div>
          <div class="split-segment split-attack" style="width: 50%;"></div>
        </div>
        <input type="range" id="ui-slider-attack-ratio" class="custom-slider" min="0" max="100" value="50" />
        <div class="slider-labels">
          <span id="ui-panel-defending-count">Defending: 0</span>
          <span id="ui-panel-attacking-count">Attacking: 0</span>
        </div>
      </div>

      <hr class="panel-divider" />

      <!-- Attack Target Indicator -->
      <div class="target-panel">
        <div class="target-title">🎯 CURRENT MISSION</div>
        <div class="target-status" id="ui-panel-target-status">
          Target: None<br/>
          <span class="target-instructions">Right-click map to Launch Attack</span>
        </div>
        <button id="ui-btn-cancel-attack" class="panel-btn" style="display: none;">Cancel Attack</button>
      </div>
    `;

    this._bind();
  }

  _bind() {
    const workerSlider = this.element.querySelector("#ui-slider-worker-ratio");
    const attackSlider = this.element.querySelector("#ui-slider-attack-ratio");
    const cancelBtn = this.element.querySelector("#ui-btn-cancel-attack");

    workerSlider.addEventListener("input", (e) => {
      const val = parseFloat(e.target.value) / 100;
      const state = this.uiManager.engine.state;
      const pf = state.getPlayerFaction();
      if (pf) {
        // Set workerRatio
        pf.workerRatio = val;
        this.update(state);
      }
    });

    attackSlider.addEventListener("input", (e) => {
      const val = parseFloat(e.target.value) / 100;
      const state = this.uiManager.engine.state;
      const pf = state.getPlayerFaction();
      if (pf) {
        // Set offensiveRatio (which acts as Attack Ratio)
        pf.offensiveRatio = val;
        this.update(state);
      }
    });

    cancelBtn.addEventListener("click", () => {
      const state = this.uiManager.engine.state;
      const pf = state.getPlayerFaction();
      if (pf) {
        pf.attackTarget = null;
        this.update(state);
      }
    });
  }

  update(state) {
    const pf = state.getPlayerFaction();
    if (!pf) return;

    // Header updates
    document.getElementById("ui-faction-name").innerText = pf.name.toUpperCase();
    document.getElementById("ui-faction-color-dot").style.background = pf.factionColor;

    // Population counts
    const pop = Math.floor(pf.population);
    document.getElementById("ui-panel-population").innerText = pop.toLocaleString();

    // Population slider updates
    const workerRatio = pf.workerRatio;
    const workerPct = Math.round(workerRatio * 100);
    const troopPct = 100 - workerPct;

    const workerSlider = document.getElementById("ui-slider-worker-ratio");
    if (document.activeElement !== workerSlider) {
      workerSlider.value = workerPct;
    }

    document.getElementById("ui-pop-ratio-text").innerText = `${workerPct}% / ${troopPct}%`;
    
    // Split bar
    const popSplitLeft = this.element.querySelector("#ui-pop-split-bar .split-left");
    const popSplitRight = this.element.querySelector("#ui-pop-split-bar .split-right");
    popSplitLeft.style.width = `${workerPct}%`;
    popSplitRight.style.width = `${troopPct}%`;

    // Counts
    const workers = Math.floor(pf.population * workerRatio);
    const troops = Math.floor(pf.population * (1 - workerRatio));
    document.getElementById("ui-panel-workers-count").innerText = `Workers: ${workers.toLocaleString()}`;
    document.getElementById("ui-panel-troops-count").innerText = `Troops: ${troops.toLocaleString()}`;

    // Attack Ratio slider updates
    const attackSliderGroup = document.getElementById("ui-attack-control-group");
    if (troops <= 0) {
      attackSliderGroup.classList.add("disabled");
      document.getElementById("ui-slider-attack-ratio").disabled = true;
      document.getElementById("ui-attack-ratio-text").innerText = "No Troops";
      document.getElementById("ui-panel-defending-count").innerText = "Defending: 0";
      document.getElementById("ui-panel-attacking-count").innerText = "Attacking: 0";
    } else {
      attackSliderGroup.classList.remove("disabled");
      const attackSlider = document.getElementById("ui-slider-attack-ratio");
      attackSlider.disabled = false;

      const attackRatio = pf.offensiveRatio;
      const attackPct = Math.round(attackRatio * 100);
      const defensePct = 100 - attackPct;

      if (document.activeElement !== attackSlider) {
        attackSlider.value = attackPct;
      }

      document.getElementById("ui-attack-ratio-text").innerText = `${defensePct}% / ${attackPct}%`;

      // Split bar
      const attackSplitLeft = this.element.querySelector("#ui-attack-split-bar .split-defense");
      const attackSplitRight = this.element.querySelector("#ui-attack-split-bar .split-attack");
      attackSplitLeft.style.width = `${defensePct}%`;
      attackSplitRight.style.width = `${attackPct}%`;

      // Counts
      const attacking = Math.floor(troops * attackRatio);
      const defending = Math.floor(troops * (1 - attackRatio));
      document.getElementById("ui-panel-defending-count").innerText = `Defending: ${defending.toLocaleString()}`;
      document.getElementById("ui-panel-attacking-count").innerText = `Attacking: ${attacking.toLocaleString()}`;
    }

    // Target status updates
    const targetStatus = document.getElementById("ui-panel-target-status");
    const cancelBtn = document.getElementById("ui-btn-cancel-attack");

    if (pf.attackTarget) {
      targetStatus.innerHTML = `
        <span class="target-active-badge">ATTACK ACTIVE</span><br/>
        Target Coordinates: <strong>(${pf.attackTarget.x}, ${pf.attackTarget.y})</strong><br/>
        <span class="target-instructions-active">Offensive forces concentrated on target path.</span>
      `;
      cancelBtn.style.display = "block";
    } else {
      targetStatus.innerHTML = `
        Target: None<br/>
        <span class="target-instructions">Right-click map to Launch Attack</span>
      `;
      cancelBtn.style.display = "none";
    }
  }
}
