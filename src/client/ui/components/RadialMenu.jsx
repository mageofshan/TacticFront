import { Events } from "../../../core/engine/EventBus.js";
import { TerritorySystem } from "../../../core/systems/TerritorySystem.js";

export class RadialMenu {
  constructor(uiManager) {
    this.uiManager = uiManager;
    this.element = document.createElement("div");
    this.element.className = "radial-menu";
    this.element.style.display = "none";
    this.element.style.position = "absolute";
    this.element.style.width = "160px";
    this.element.style.height = "160px";
    this.element.style.borderRadius = "50%";
    this.element.style.pointerEvents = "auto";
    this.placementMode = null; // { type }

    this.targetTile = null;

    this.render();
  }

  render() {
    // Render 3-sector radial menu using simple buttons positioned as sectors
    this.element.innerHTML = `
      <div style="position:absolute;left:0;top:0;width:100%;height:100%;border-radius:50%;background:rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;">
        <div id="sector-army" style="position:absolute;left:50%;top:10%;transform:translateX(-50%);width:60px;height:40px;background:rgba(255,255,255,0.06);border-radius:6px;display:flex;align-items:center;justify-content:center;">⚔️ Attack</div>
        <div id="sector-build" style="position:absolute;right:10%;top:50%;transform:translateY(-50%);width:60px;height:40px;background:rgba(255,255,255,0.06);border-radius:6px;display:flex;align-items:center;justify-content:center;">🏗️ Build</div>
        <div id="sector-close" style="position:absolute;left:10%;top:50%;transform:translateY(-50%);width:60px;height:40px;background:rgba(255,255,255,0.06);border-radius:6px;display:flex;align-items:center;justify-content:center;">❌ Close</div>
      </div>
      <div style="position:absolute;left:50%;top:50%;width:18px;height:18px;transform:translate(-50%,-50%);background:rgba(255,255,255,0.9);border-radius:50%;"></div>
    `;

    this._bind();
  }

  _bind() {
    this.element.querySelector("#sector-army").addEventListener("click", () => {
      this.launchAttack();
      this.hide();
    });

    this.element
      .querySelector("#sector-build")
      .addEventListener("click", () => {
        // Open the building selection menu
        if (this.uiManager && this.uiManager.showBuildingMenu) {
          this.uiManager.showBuildingMenu();
        }
      });

    this.element
      .querySelector("#sector-close")
      .addEventListener("click", () => {
        this.hide();
      });
  }

  show(x, y, tile) {
    this.targetTile = tile;
    this.element.style.left = `${x}px`;
    this.element.style.top = `${y}px`;
    this.element.style.display = "block";
  }

  hide() {
    this.element.style.display = "none";
    this.targetTile = null;
  }

  launchAttack() {
    const pf = this.uiManager.engine.state.getPlayerFaction();
    if (!pf || !this.targetTile) return;

    const tileData = this.uiManager.engine.state.getTile(
      this.targetTile.gx,
      this.targetTile.gy,
    );
    if (!tileData) return;

    if (tileData.owner === pf.factionIndex) {
      alert("You cannot attack your own territory!");
      return;
    }

    if (tileData.terrain === 4) {
      alert("Cannot attack deep water!");
      return;
    }

    if (pf.offensiveTroops <= 0) {
      alert("You have no attacking troops! Increase your Attack Ratio and Troop Ratio in the Faction Command panel.");
      return;
    }

    const state = this.uiManager.engine.state;
    if (!TerritorySystem.isTargetReachableByLand(state, pf, this.targetTile.gx, this.targetTile.gy)) {
      alert("Target is unreachable by land or is blocked by other countries!");
      return;
    }

    pf.attackTarget = { x: this.targetTile.gx, y: this.targetTile.gy };
    this.uiManager.eventBus.emit("attack:launched", { target: pf.attackTarget });
  }
}
