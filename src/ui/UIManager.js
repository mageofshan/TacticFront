import { Events } from "../engine/EventBus.js";
import { TopBar } from "./components/TopBar.js";
import { RadialMenu } from "./components/RadialMenu.jsx";
// We'll add RadialMenu and ActionPanel later

export class UIManager {
  constructor(layerId, engine, renderer, eventBus) {
    this.layer = document.getElementById(layerId);
    this.engine = engine;
    this.renderer = renderer;
    this.eventBus = eventBus;

    // Components
    this.topBar = new TopBar(this);
    this.radialMenu = new RadialMenu(this);

    this.init();
  }

  init() {
    this.layer.appendChild(this.topBar.element);
    this.layer.appendChild(this.radialMenu.element);
    this.placementMode = null;
    this._placementPreview = null;

    // Update UI every tick
    this.eventBus.on(Events.TICK, () => {
      this.topBar.update(this.engine.state);
    });

    // Map Interaction
    this.renderer.canvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const rect = this.renderer.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const tile = this.renderer.screenToTile(x, y);

      this.radialMenu.show(x, y, tile);
    });

    // Left click hides menu
    this.renderer.canvas.addEventListener("click", (e) => {
      if (this.placementMode) {
        // place building at clicked tile
        const rect = this.renderer.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const tile = this.renderer.screenToTile(sx, sy);
        this._placeBuildingAt(tile);
        this.exitPlacementMode();
        return;
      }
      this.radialMenu.hide();
    });
    // preview mousemove while in placement mode
    this.renderer.canvas.addEventListener("mousemove", (e) => {
      if (!this.placementMode) return;
      // could render preview; for MVP we'll change cursor
      this.renderer.canvas.style.cursor = "crosshair";
    });
  }

  enterPlacementMode(mode) {
    this.placementMode = mode; // e.g., { type: 'outpost' }
    // Visual cue
    this.renderer.canvas.style.cursor = "crosshair";
  }

  exitPlacementMode() {
    this.placementMode = null;
    this.renderer.canvas.style.cursor = "default";
  }

  _placeBuildingAt(tile) {
    if (!tile) return;
    const state = this.engine.state;
    const pf = state.getPlayerFaction();
    if (!pf) return;
    // For now support only 'outpost'
    if (this.placementMode && this.placementMode.type === "outpost") {
      // simple cost check
      const cost = 200;
      if (pf.gold < cost) {
        alert("Not enough gold to build Outpost.");
        return;
      }
      pf.gold -= cost;
      // create building and claim area
      const b = state.createBuilding(pf.id, tile.gx, tile.gy, "outpost", 1);
      // Outpost claims small area
      const radius = 3;
      const reinforcement = 200;
      state.claimCircle(
        tile.gx,
        tile.gy,
        radius,
        pf.factionIndex,
        reinforcement,
      );
      this.eventBus.emit("building:placed", { buildingId: b.id });
    }
  }
}
