import { SPAWN_MIN_DISTANCE, SPAWN_RADIUS, SPAWN_REINFORCEMENT } from "../../core/config/constants.js";

export class LobbyManager {
  constructor(state, eventBus, renderer) {
    this.state = state;
    this.eventBus = eventBus;
    this.renderer = renderer;
    this.overlay = null;
    this._clickHandler = this._onCanvasClick.bind(this);
    this.playerHasPicked = false;
  }

  /**
   * Phase 2: Show in-map spawn-selection overlay with a countdown.
   * Bots stagger-pick their spawns during the first 2 seconds.
   * Player clicks a land tile to select their spawn.
   * Resolves once countdown hits 0 (or early if player picks and timer < 3s).
   *
   * @param {string} playerFactionId
   * @param {number} durationSec - countdown length in seconds (default 10)
   * @returns {Promise<void>}
   */
  async startSpawnSelection(playerFactionId, durationSec = 10) {
    return new Promise((resolve) => {
      this.playerFactionId = playerFactionId;
      this.remaining = durationSec;
      this.playerHasPicked = false;
      this._resolve = resolve;

      // Build and show overlay
      this._createOverlay();

      // Enable canvas clicks so the player can pick a spot
      this.renderer.canvas.addEventListener("click", this._clickHandler);

      // Schedule bot spawn picks, staggered over the first 2 seconds
      this._scheduleBotPicks();

      // Start the countdown
      this.countdownInterval = setInterval(() => {
        this.remaining--;
        this._updateCountdown();
        if (this.remaining <= 0) {
          this._finish();
        }
      }, 1000);
    });
  }

  // ─── Overlay ────────────────────────────────────────────────────────────────

  _createOverlay() {
    this.overlay = document.createElement("div");
    this.overlay.className = "spawn-overlay";
    this.overlay.innerHTML = `
      <div class="spawn-overlay-title">Spawn Selection</div>
      <div class="spawn-overlay-prompt">Click a land tile to choose your starting location</div>
      <div id="spawn-countdown" class="spawn-overlay-countdown">${this.remaining}</div>
      <div id="spawn-status" class="spawn-overlay-status waiting">Waiting for your selection…</div>
    `;
    // Overlay sits inside #game-container so position:absolute works
    document.getElementById("game-container").appendChild(this.overlay);
  }

  _updateCountdown() {
    const el = this.overlay && this.overlay.querySelector("#spawn-countdown");
    if (!el) return;
    el.textContent = this.remaining;
    // Trigger CSS pulse animation by toggling the class
    el.classList.remove("pulse");
    void el.offsetWidth; // reflow
    el.classList.add("pulse");
  }

  _setStatus(text, isWaiting = false) {
    const el = this.overlay && this.overlay.querySelector("#spawn-status");
    if (!el) return;
    el.textContent = text;
    el.className = "spawn-overlay-status" + (isWaiting ? " waiting" : "");
  }

  _removeOverlay() {
    if (this.overlay && this.overlay.parentElement) {
      this.overlay.parentElement.removeChild(this.overlay);
      this.overlay = null;
    }
  }

  // ─── Bot picks ──────────────────────────────────────────────────────────────

  _scheduleBotPicks() {
    const bots = [];
    for (const f of this.state.factions.values()) {
      if (f.id !== this.playerFactionId) bots.push(f);
    }

    // Spread bot picks across [200ms … 2000ms] so it feels simultaneous-ish
    bots.forEach((bot, i) => {
      const delay = 200 + (i / Math.max(bots.length - 1, 1)) * 1800;
      setTimeout(() => {
        if (!this.overlay) return; // countdown already finished
        this._assignBotSpawn(bot);
      }, delay);
    });
  }

  _assignBotSpawn(faction) {
    // Try unclaimed capital cities first
    const city = this.state.cities.find(
      (c) => c.tier === "capital" && !c.factionId,
    );
    if (city) {
      this._claimSpawn(faction, city.x, city.y);
      city.factionId = faction.id;
      return;
    }

    // Fallback: random valid land tile far enough from existing spawns
    for (let tries = 0; tries < 1000; tries++) {
      const rx = SPAWN_RADIUS + Math.floor(Math.random() * (this.state.mapWidth  - SPAWN_RADIUS * 2));
      const ry = SPAWN_RADIUS + Math.floor(Math.random() * (this.state.mapHeight - SPAWN_RADIUS * 2));
      const terr = this.state.getTerrain(rx, ry);
      if (terr === 4 || terr === 5 || terr === undefined || terr === null) continue;
      if (!this._isFarEnough(rx, ry)) continue;
      this._claimSpawn(faction, rx, ry);
      return;
    }
  }

  _claimSpawn(faction, x, y) {
    faction.spawnX = x;
    faction.spawnY = y;
    this.state.claimCircle(x, y, SPAWN_RADIUS, faction.factionIndex, SPAWN_REINFORCEMENT);
  }

  // ─── Player click ────────────────────────────────────────────────────────────

  _onCanvasClick(e) {
    if (this.playerHasPicked) return;

    const rect = this.renderer.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const tile = this.renderer.screenToTile(sx, sy);
    if (!tile) return;

    const { gx, gy } = tile;
    const terrain = this.state.getTerrain(gx, gy);
    // Reject water / coast (terrain 4 = water, 5 = coast)
    if (terrain === undefined || terrain === null || terrain === 4 || terrain === 5) return;

    // Reject if too close to an existing spawn
    if (!this._isFarEnough(gx, gy)) {
      this._setStatus("⚠ Too close to another spawn — pick elsewhere", true);
      return;
    }

    // Accept
    const pf = this.state.factions.get(this.playerFactionId);
    if (!pf) return;

    this.playerHasPicked = true;
    this._claimSpawn(pf, gx, gy);

    // Center camera on chosen spot
    this.renderer.centerOnWithZoom(gx, gy, Math.min(4, this.renderer.zoom * 1.2));

    this._setStatus("✓ Spawn selected! Starting soon…");

    // Remove click handler — player is done
    this.renderer.canvas.removeEventListener("click", this._clickHandler);

    // If very little time remains, finish immediately
    if (this.remaining <= 2) {
      this._finish();
    }
  }

  // ─── Finish ──────────────────────────────────────────────────────────────────

  _finish() {
    if (!this.overlay) return; // already finished
    clearInterval(this.countdownInterval);
    this.renderer.canvas.removeEventListener("click", this._clickHandler);

    // Auto-assign any faction that still has no spawn
    for (const f of this.state.factions.values()) {
      if (!f.spawnX || !f.spawnY) {
        this._assignBotSpawn(f);
      }
    }

    this._removeOverlay();
    if (this._resolve) {
      this._resolve();
      this._resolve = null;
    }
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  _isFarEnough(gx, gy) {
    for (const f of this.state.factions.values()) {
      if (f.spawnX && f.spawnY) {
        const dx = f.spawnX - gx;
        const dy = f.spawnY - gy;
        if (dx * dx + dy * dy < SPAWN_MIN_DISTANCE * SPAWN_MIN_DISTANCE) return false;
      }
    }
    return true;
  }
}
