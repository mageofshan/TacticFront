import { Events } from "../../engine/EventBus.js";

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
        <div id="sector-army" style="position:absolute;left:50%;top:10%;transform:translateX(-50%);width:60px;height:40px;background:rgba(255,255,255,0.06);border-radius:6px;display:flex;align-items:center;justify-content:center;">⚔️ Army</div>
        <div id="sector-build" style="position:absolute;right:10%;top:50%;transform:translateY(-50%);width:60px;height:40px;background:rgba(255,255,255,0.06);border-radius:6px;display:flex;align-items:center;justify-content:center;">🏗️ Build</div>
        <div id="sector-close" style="position:absolute;left:10%;top:50%;transform:translateY(-50%);width:60px;height:40px;background:rgba(255,255,255,0.06);border-radius:6px;display:flex;align-items:center;justify-content:center;">❌ Close</div>
      </div>
      <div style="position:absolute;left:50%;top:50%;width:18px;height:18px;transform:translate(-50%,-50%);background:rgba(255,255,255,0.9);border-radius:50%;"></div>
    `;

    this._bind();
  }

  _bind() {
    this.element.querySelector("#sector-army").addEventListener("click", () => {
      this.spawnArmy();
      this.hide();
    });

    this.element
      .querySelector("#sector-build")
      .addEventListener("click", () => {
        // Enter placement mode for a simple Outpost build
        this.placementMode = { type: "outpost" };
        // Inform UIManager to enter placement mode so next click will place
        if (this.uiManager && this.uiManager.enterPlacementMode)
          this.uiManager.enterPlacementMode(this.placementMode);
        this.hide();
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

  spawnArmy() {
    const pf = this.uiManager.engine.state.getPlayerFaction();
    if (!pf || !this.targetTile) return;

    // Check if player owns the tile
    const tileData = this.uiManager.engine.state.getTile(
      this.targetTile.gx,
      this.targetTile.gy,
    );
    if (!tileData || tileData.owner !== pf.factionIndex) {
      alert("You can only spawn armies in your own territory!");
      return;
    }

    if (pf.totalTroops < 100) {
      alert("Not enough troops!");
      return;
    }

    pf.totalTroops -= 100;
    const army = this.uiManager.engine.state.createArmy(
      pf.id,
      this.targetTile.gx,
      this.targetTile.gy,
      100,
      true,
    );
    this.uiManager.eventBus.emit(Events.ARMY_SPAWNED, { armyId: army.id });
  }
}
