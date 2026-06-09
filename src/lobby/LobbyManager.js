import { SPAWN_MIN_DISTANCE, SPAWN_EDGE_MARGIN } from "../config/constants.js";

export class LobbyManager {
  constructor(state, eventBus, renderer) {
    this.state = state;
    this.eventBus = eventBus;
    this.renderer = renderer;
    this.overlay = null;
    this._clickHandler = this._onCanvasClick.bind(this);
    this.selected = new Map(); // factionId -> { x,y }
  }

  async startSpawnSelection(playerFactionId, durationSec = 90) {
    return new Promise((resolve) => {
      this._createOverlay(durationSec);
      this.playerFactionId = playerFactionId;
      this.renderer.canvas.addEventListener("click", this._clickHandler);

      // Start/Ctrl flow: auto-assign spawns when countdown ends but do NOT auto-start the game.
      // The overlay will expose a 'Start Game' button the user must press to proceed.
      this.countdownInterval = setInterval(() => {
        this.remaining--;
        this._updateOverlay();
        if (this.remaining <= 0) {
          this._finishSelection();
          // Enable start button but do not resolve until user presses Start
          const startBtn = this.overlay.querySelector("#lobby-start-btn");
          if (startBtn) startBtn.disabled = false;
          clearInterval(this.countdownInterval);
        }
      }, 1000);

      // Hook start button
      this._startResolver = () => {
        // Remove overlay and resolve
        if (this.overlay && this.overlay.parentElement)
          this.overlay.parentElement.removeChild(this.overlay);
        this.renderer.canvas.removeEventListener("click", this._clickHandler);
        resolve(this.selected);
      };
    });
  }

  _createOverlay(durationSec) {
    this.remaining = durationSec;
    this.overlay = document.createElement("div");
    this.overlay.className = "lobby-overlay";
    Object.assign(this.overlay.style, {
      position: "absolute",
      left: "12px",
      top: "50px",
      padding: "10px 14px",
      background: "rgba(0,0,0,0.7)",
      color: "#fff",
      zIndex: 10000,
    });
    this.overlay.innerHTML = `
      <div style="font-size:16px; margin-bottom:6px"><strong>Spawn Selection</strong></div>
      <div id="lobby-timer">${this.remaining}s</div>
      <div style="margin-top:6px">Click on a land tile to claim your spawn. Auto-assign in ${this.remaining}s.</div>
      <div style="margin-top:8px">
        <label style="display:block; margin-bottom:6px; font-size:13px">Player name</label>
        <input id="lobby-username" placeholder="Your name" style="width:180px; padding:6px; border-radius:4px; border:1px solid #444;" />
      </div>
      <div style="margin-top:8px">
        <button id="lobby-start-btn" disabled style="padding:8px 12px; font-weight:700; background:#28a745; color:#fff; border:none; border-radius:4px; cursor:pointer">Start Game</button>
        <button id="lobby-assign-btn" style="margin-left:8px; padding:8px 12px; background:#444; color:#fff; border:none; border-radius:4px; cursor:pointer">Auto-Assign Now</button>
      </div>`;
    document.body.appendChild(this.overlay);

    // Bind buttons
    const startBtn = this.overlay.querySelector("#lobby-start-btn");
    startBtn.addEventListener("click", () => {
      // Ensure single-use: disable immediately and resolve once
      if (startBtn.disabled) return;
      startBtn.disabled = true;
      startBtn.innerText = "Starting...";
      // apply username to player faction
      const nameInput = this.overlay.querySelector("#lobby-username");
      if (nameInput && nameInput.value && this.state.playerFactionId) {
        const pf = this.state.factions.get(this.state.playerFactionId);
        if (pf) pf.name = nameInput.value;
      }
      if (this._startResolver) this._startResolver();
    });
    this.overlay
      .querySelector("#lobby-assign-btn")
      .addEventListener("click", () => {
        // Force finish selection (assign unassigned) and enable start
        this._finishSelection();
        if (startBtn) startBtn.disabled = false;
        clearInterval(this.countdownInterval);
      });

    // Allow pressing Enter in username to enable start once selection finished
    const nameInput = this.overlay.querySelector("#lobby-username");
    if (nameInput) {
      nameInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          // no-op; user must click Start — but set focus feedback
          nameInput.blur();
        }
      });
    }
  }

  _updateOverlay() {
    const el = this.overlay.querySelector("#lobby-timer");
    if (el) el.innerText = `${this.remaining}s`;
  }

  _onCanvasClick(e) {
    const rect = this.renderer.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const tile = this.renderer.screenToTile(sx, sy);
    if (!tile) return;

    const gx = tile.gx;
    const gy = tile.gy;
    const terrain = this.state.getTerrain(gx, gy);
    // Reject water/coast
    if (terrain === undefined || terrain === null) return;
    // TERRAIN constants are numeric; 4/5 are water/coast but we keep simple check: require not water or coast (4/5)
    if (terrain === 4 || terrain === 5) return;

    // Check distance from other selected spawns
    for (const f of this.state.factions.values()) {
      if (f.spawnX && f.spawnY) {
        const dx = f.spawnX - gx;
        const dy = f.spawnY - gy;
        const d2 = dx * dx + dy * dy;
        if (d2 < SPAWN_MIN_DISTANCE * SPAWN_MIN_DISTANCE) {
          // too close
          return;
        }
      }
    }

    // Accept selection
    const pf = this.state.factions.get(this.playerFactionId);
    if (pf) {
      pf.spawnX = gx;
      pf.spawnY = gy;
      this.state.setTileOwner(gx, gy, pf.factionIndex, 255);
      this.selected.set(pf.id, { x: gx, y: gy });
      // Visual feedback: center camera
      this.renderer.centerOnWithZoom(
        gx,
        gy,
        Math.min(4, this.renderer.zoom * 1.2),
      );
      // finish early
      this._finishSelection();
    }
  }

  _finishSelection() {
    this.renderer.canvas.removeEventListener("click", this._clickHandler);
    clearInterval(this.countdownInterval);
    if (this.overlay && this.overlay.parentElement)
      this.overlay.parentElement.removeChild(this.overlay);

    // Auto-assign any factions without spawn to nearest unclaimed capital or random valid tile
    const unassigned = [];
    for (const f of this.state.factions.values()) {
      if (!f.spawnX || !f.spawnY) unassigned.push(f);
    }

    for (const f of unassigned) {
      // Try to find an unclaimed capital
      const city = this.state.cities.find(
        (c) => c.tier === "capital" && !c.factionId,
      );
      if (city) {
        f.spawnX = city.x;
        f.spawnY = city.y;
        city.factionId = f.id;
        this.state.setTileOwner(city.x, city.y, f.factionIndex, 255);
      } else {
        // fallback: random valid tile
        for (let tries = 0; tries < 500; tries++) {
          const rx = Math.floor(Math.random() * this.state.mapWidth);
          const ry = Math.floor(Math.random() * this.state.mapHeight);
          const terr = this.state.getTerrain(rx, ry);
          if (terr !== 4 && terr !== 5) {
            f.spawnX = rx;
            f.spawnY = ry;
            this.state.setTileOwner(rx, ry, f.factionIndex, 255);
            break;
          }
        }
      }
    }
  }
}
