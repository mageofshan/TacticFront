// ═══════════════════════════════════════════════════════════════
// MAP RENDERER — HTML5 Canvas with offscreen chunk caching
// ═══════════════════════════════════════════════════════════════

import {
  CHUNK_SIZE,
  TERRAIN_COLORS,
  MIN_ZOOM,
  MAX_ZOOM,
  ZOOM_IN_FACTOR,
  ZOOM_OUT_FACTOR,
} from "../../core/config/constants.js";
import { hexToRgb, clamp } from "../../core/utils/helpers.js";

export class MapRenderer {
  constructor(canvas, state, eventBus) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.state = state;
    this.eventBus = eventBus;

    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.dragging = false;
    this.dragButton = -1;

    // Camera rubber-band / auto-center
    this.autoCenter = false;
    this.centerTargetX = null;
    this.centerTargetY = null;
    this.centerVelocityX = 0;
    this.centerVelocityY = 0;
    this.springStiffness = 0.02;  // spring constant
    this.springDamping = 0.85;    // velocity damping per frame
    this.centerDeadZone = 5;      // pixels — stop jittering when close enough

    this.cache = new Map(); // chunk_key → OffscreenCanvas
    this.dirty = new Set(); // chunks needing re-render (legacy)
    this.rebuildQueue = new Set(); // chunk keys scheduled for rebuild
    this.rebuildPerFrame = 3; // throttle: rebuild up to N chunks per frame
    this._rebuildsThisFrame = 0; // metric
    this.worker = null;
    this.pendingWorker = new Map(); // key -> true
    this._fpsHistory = [];
    this._lastRenderTs = performance.now();
    this._initWorker();
    this.hoveredTile = null;
    this.selectedArmy = null;

    // ── Minimap cache ──────────────────────────────────────
    this._minimapCache = null; // OffscreenCanvas for cached minimap
    this._minimapDirty = true; // rebuild minimap on first frame
    this._lastMinimapVpKey = ''; // viewport hash for rect-only updates

    this._bindEvents();
    // small UI banner for worker/debug messages
    this._banner = null;
    this._debugPanel = null;
    this._lastWorkerError = null;
    this._initDebugPanel();

    // Listen for territory changes so chunks get rebuilt when ownership changes
    if (this.eventBus) {
      this.eventBus.on('map:chunk_dirty', (payload) => {
        if (payload && typeof payload.cx === 'number' && typeof payload.cy === 'number') {
          this.markDirty(payload.cx, payload.cy);
        }
      });
    }
  }

  _initWorker() {
    try {
      // Use bundler-friendly worker URL
      this.worker = new Worker(new URL("./chunkWorker.js", import.meta.url), {
        type: "module",
      });
      // Error handlers for robustness
      this.worker.onerror = (err) => {
        console.error("Chunk worker runtime error", err);
        this._setBanner(
          "Chunk worker error — falling back to main-thread rendering",
        );
        try {
          this.worker.terminate();
        } catch (e) {}
        this.worker = null;
      };
      this.worker.onmessageerror = (err) => {
        console.error("Chunk worker message error", err);
        this._setBanner("Chunk worker message error — falling back");
        try {
          this.worker.terminate();
        } catch (e) {}
        this.worker = null;
      };
      this.worker.onmessage = (ev) => {
        const { key, bitmap, error } = ev.data;
        if (error) {
          console.error("Chunk worker error", error);
          this._lastWorkerError = String(error);
          this._setBanner(`Chunk worker error: ${error}`);
          this.pendingWorker.delete(key);
          return;
        }
        // Convert ImageBitmap to OffscreenCanvas for drawing
        const off = new OffscreenCanvas(CHUNK_SIZE, CHUNK_SIZE);
        const ctx = off.getContext("2d");
        ctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        ctx.drawImage(bitmap, 0, 0);
        this.cache.set(key, off);
        this.dirty.delete(key);
        this.pendingWorker.delete(key);
        this.rebuildQueue.delete(key); // CRITICAL FIX: remove from rebuild queue to prevent infinite loop
      };
    } catch (e) {
      console.warn(
        "Worker creation failed, falling back to main-thread rebuilds",
        e,
      );
      this._setBanner("Worker unavailable — using main-thread rendering");
      this.worker = null;
    }
  }

  _initDebugPanel() {
    try {
      this._debugPanel = document.createElement("div");
      Object.assign(this._debugPanel.style, {
        position: "absolute",
        right: "12px",
        bottom: "12px",
        padding: "8px 10px",
        background: "rgba(0,0,0,0.6)",
        color: "#fff",
        zIndex: 20000,
        fontFamily: "monospace",
        fontSize: "12px",
        borderRadius: "6px",
        maxWidth: "220px",
      });
      this._debugPanel.innerHTML = "Debug: initializing...";
      document.body.appendChild(this._debugPanel);
      // update loop
      this._debugInterval = setInterval(() => {
        if (!this._debugPanel) return;
        const chunks =
          this.state && this.state.chunks ? this.state.chunks.size : 0;
        const cache = this.cache ? this.cache.size : 0;
        const pending = this.pendingWorker ? this.pendingWorker.size : 0;
        const rebuild = this.rebuildQueue ? this.rebuildQueue.size : 0;
        this._debugPanel.innerText = `chunks:${chunks}\ncache:${cache}\npending:${pending}\nrebuildQ:${rebuild}\nworkerErr:${this._lastWorkerError || "-"} `;
      }, 800);
    } catch (e) {
      // ignore in non-browser contexts
    }
  }

  _setBanner(msg) {
    try {
      if (!this._banner) {
        this._banner = document.createElement("div");
        Object.assign(this._banner.style, {
          position: "absolute",
          left: "12px",
          bottom: "12px",
          padding: "6px 10px",
          background: "rgba(200,50,50,0.9)",
          color: "#fff",
          zIndex: 20000,
          fontFamily: "sans-serif",
          fontSize: "12px",
          borderRadius: "4px",
        });
        document.body.appendChild(this._banner);
      }
      this._banner.innerText = msg;
      // auto-hide after 6s
      clearTimeout(this._bannerTimer);
      this._bannerTimer = setTimeout(() => {
        if (this._banner && this._banner.parentElement)
          this._banner.parentElement.removeChild(this._banner);
        this._banner = null;
      }, 6000);
    } catch (e) {
      // ignore DOM errors in non-browser env
    }
  }

  // Expose debug stats for console inspection
  getDebugStats() {
    return {
      chunks: this.state && this.state.chunks ? this.state.chunks.size : 0,
      cache: this.cache ? this.cache.size : 0,
      pending: this.pendingWorker ? this.pendingWorker.size : 0,
      rebuildQueue: this.rebuildQueue ? this.rebuildQueue.size : 0,
      lastWorkerError: this._lastWorkerError,
    };
  }

  invalidateAll() {
    this.cache.clear();
    this.dirty.clear();
    this.rebuildQueue.clear();
  }

  /**
   * Mark minimap as needing a full rebuild (call when territory ownership changes).
   */
  markMinimapDirty() {
    this._minimapDirty = true;
  }

  markDirty(cx, cy) {
    const key = `${cx},${cy}`;
    this.dirty.add(key);
    this.rebuildQueue.add(key);
    this._minimapDirty = true;
  }

  markDirtyTile(gx, gy) {
    this.markDirty(Math.floor(gx / CHUNK_SIZE), Math.floor(gy / CHUNK_SIZE));
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.canvas.style.width = rect.width + "px";
    this.canvas.style.height = rect.height + "px";
    this.ctx.scale(dpr, dpr);
    this.displayWidth = rect.width;
    this.displayHeight = rect.height;
  }

  /**
   * Enable or disable auto-centering camera (rubber-band effect).
   */
  setAutoCenter(enabled) {
    this.autoCenter = enabled;
  }

  /**
   * Spring-damped camera update toward the center of the player's territory.
   * GDD §4: "Rubber-Band" Camera Effect — LERP with spring-damping vector.
   */
  _updateAutoCenter() {
    if (!this.autoCenter) return;
    if (!this.state) return;

    const playerFaction = this.state.getPlayerFaction();
    if (!playerFaction || playerFaction.totalTilesOwned < 10) return;

    // Compute center of mass from owned tiles (sample every N tiles for performance)
    let cx = 0, cy = 0, count = 0;
    const step = Math.max(1, Math.floor(playerFaction.totalTilesOwned / 500) + 1);
    const playerIdx = playerFaction.factionIndex;

    // Use cities as weighted anchor points (faster than scanning all tiles)
    const ownedCities = this.state.cities.filter(c => c.factionId === playerFaction.id);
    for (const city of ownedCities) {
      cx += city.x * 3; // Weight cities 3x
      cy += city.y * 3;
      count += 3;
    }

    // Also use army positions as weighted points
    const ownArmies = Array.from(this.state.armies.values())
      .filter(a => a.factionId === playerFaction.id);
    for (const army of ownArmies) {
      cx += army.x;
      cy += army.y;
      count++;
    }

    if (count === 0) return;

    const targetX = cx / count;
    const targetY = cy / count;

    // Convert world coords to screen coords for the spring calculation
    const screenTargetX = targetX * this.zoom + this.panX;
    const screenTargetY = targetY * this.zoom + this.panY;

    const screenCenterX = this.displayWidth / 2;
    const screenCenterY = this.displayHeight / 2;

    // Compute displacement from center
    const dx = screenTargetX - screenCenterX;
    const dy = screenTargetY - screenCenterY;

    // Dead zone — if we're close enough, stop
    if (Math.abs(dx) < this.centerDeadZone && Math.abs(dy) < this.centerDeadZone) {
      this.centerVelocityX = 0;
      this.centerVelocityY = 0;
      this.panX = screenCenterX - targetX * this.zoom;
      this.panY = screenCenterY - targetY * this.zoom;
      return;
    }

    // Spring force: F = -k * displacement
    const forceX = -this.springStiffness * dx;
    const forceY = -this.springStiffness * dy;

    // Update velocity with force and damping
    this.centerVelocityX = (this.centerVelocityX + forceX) * this.springDamping;
    this.centerVelocityY = (this.centerVelocityY + forceY) * this.springDamping;

    // Apply velocity to pan
    this.panX += this.centerVelocityX;
    this.panY += this.centerVelocityY;

    // Clamp to map bounds
    const maxPanX = 0;
    const maxPanY = 0;
    const minPanX = -(this.state.mapWidth * this.zoom - this.displayWidth);
    const minPanY = -(this.state.mapHeight * this.zoom - this.displayHeight);
    this.panX = Math.min(maxPanX, Math.max(minPanX, this.panX));
    this.panY = Math.min(maxPanY, Math.max(minPanY, this.panY));
  }

  /**
   * Main render frame
   */
  render() {
    const ctx = this.ctx;

    // Adaptive throttle: sample frame time every render
    const now = performance.now();
    const frameTime = now - this._lastRenderTs;
    this._lastRenderTs = now;
    this._adaptiveThrottle(frameTime);

    // Auto-center update (rubber-band camera)
    this._updateAutoCenter();
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear
    ctx.fillStyle = "#0a0e14";
    ctx.fillRect(0, 0, this.displayWidth, this.displayHeight);

    ctx.save();
    ctx.translate(this.panX, this.panY);
    ctx.scale(this.zoom, this.zoom);

    // Determine visible chunks and process rebuilds (keep cache work running)
    const visible = this._visibleChunks();
    this._processRebuilds(visible);

    // If a TerritoryLayer is available, draw it as the primary map layer using
    // the fast ImageData/putImageData path. This gives immediate, low-cost
    // ownership/terrain updates for low-end devices. We still keep rebuilds
    // running in the background so worker/main-thread chunk caches are
    // populated as a fallback.
    if (this.state && this.state.territoryLayer) {
      try {
        this.state.territoryLayer.drawToContext(this.ctx);
      } catch (e) {
        // If territory draw fails for any reason, fallback to chunk-by-chunk draw
        console.warn(
          "TerritoryLayer draw failed, falling back to chunk draw",
          e,
        );
        for (const [cx, cy] of visible) {
          this._renderChunk(cx, cy);
        }
      }
    } else {
      // Render visible chunks (legacy/path when TerritoryLayer not initialized)
      for (const [cx, cy] of visible) {
        this._renderChunk(cx, cy);
      }
    }

    // Render territory border outlines (marching squares style)
    this._renderBorders();

    // Render attack targets and paths
    this._renderAttackTargets();

    // Render battles
    this._renderBattles();

    // Render fleets
    this._renderFleets();

    // Render missiles in flight
    this._renderMissiles();

    // Render cities
    this._renderCities();

    // Render building placement indicators
    this._renderBuildingIndicators();

    ctx.restore();

    // ── UI overlay (not zoomed) ──
    this._renderMinimap();
    this._renderHoverHighlight();
  }

  // Process scheduled chunk rebuilds, prioritizing visible chunks
  _processRebuilds(visibleChunks) {
    this._rebuildsThisFrame = 0;
    if (this.rebuildQueue.size === 0) return;

    const visibleKeys = new Set(visibleChunks.map(([cx, cy]) => `${cx},${cy}`));
    // First, rebuild visible queued chunks
    const toProcess = [];
    for (const k of this.rebuildQueue) {
      if (visibleKeys.has(k)) toProcess.push(k);
      if (toProcess.length >= this.rebuildPerFrame) break;
    }
    // If still room, process non-visible queued chunks
    if (toProcess.length < this.rebuildPerFrame) {
      for (const k of this.rebuildQueue) {
        if (toProcess.length >= this.rebuildPerFrame) break;
        if (!visibleKeys.has(k)) toProcess.push(k);
      }
    }

    for (const key of toProcess) {
      const chunk = this.state.chunks.get(key);
      if (chunk) {
        // Prefer worker rasterization if available
        if (this.worker && !this.pendingWorker.has(key)) {
          // send typed array copy and faction colors
          const factions = [...this.state.factions.values()].map(
            (f) => f.factionColor,
          );
          const terrainColors = TERRAIN_COLORS;
          try {
              const chunkCopy = chunk.slice();
              try {
                this.worker.postMessage(
                  { key, chunk: chunkCopy, factions, terrainColors },
                  [chunkCopy.buffer],
                );
                this.pendingWorker.set(key, true);
                this.rebuildQueue.delete(key); // CRITICAL FIX: remove from queue immediately so it isn't re-processed
              } catch (postErr) {
              // Worker may have died or transfer failed — fallback to main-thread rebuild
              console.warn(
                "Worker postMessage failed, falling back to main-thread",
                postErr,
              );
              this._setBanner("Worker unavailable — rendering on main thread");
              try {
                this.worker.terminate();
              } catch (e) {}
              this.worker = null;
              this._rebuildChunkCache(key, chunk);
              this.rebuildQueue.delete(key);
              this._rebuildsThisFrame++;
            }
          } catch (e) {
            // Fallback to main-thread rebuild
            this._rebuildChunkCache(key, chunk);
            this.rebuildQueue.delete(key);
            this._rebuildsThisFrame++;
          }
        } else {
          this._rebuildChunkCache(key, chunk);
          this.rebuildQueue.delete(key);
          this._rebuildsThisFrame++;
        }
      } else {
        this.rebuildQueue.delete(key);
      }
    }
  }

  // Simple adaptive throttle: collect FPS samples and adjust rebuildPerFrame
  _adaptiveThrottle(frameTimeMs) {
    this._fpsHistory.push(frameTimeMs);
    if (this._fpsHistory.length > 30) this._fpsHistory.shift();
    const avg =
      this._fpsHistory.reduce((a, b) => a + b, 0) / this._fpsHistory.length;
    const fps = 1000 / Math.max(1, avg);
    // Target rebuilds based on fps: lower fps => reduce rebuilds
    if (fps >= 55) this.rebuildPerFrame = 4;
    else if (fps >= 45) this.rebuildPerFrame = 3;
    else if (fps >= 30) this.rebuildPerFrame = 2;
    else this.rebuildPerFrame = 1;
  }

  // ── CHUNK RENDERING ──────────────────────────────────────
  _renderChunk(cx, cy) {
    const key = `${cx},${cy}`;
    const chunk = this.state.chunks.get(key);
    if (!chunk) return;

    // If cache missing or marked dirty, request rebuild (worker/main-thread). Also draw a fast fallback
    // immediately so the player sees a map even if the heavy rasterization hasn't completed.
    if (this.dirty.has(key) || !this.cache.has(key)) {
      // schedule rebuild but also draw fallback now
      // Rebuild will occur in _processRebuilds or inline via _rebuildChunkCache
      this.rebuildQueue.add(key);
      this._drawChunkFallback(cx, cy, chunk);
      // continue — do not early return; if cache becomes available later, it'll be used next frame
      return;
    }

    const cached = this.cache.get(key);
    if (!cached) return;

    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(
      cached,
      cx * CHUNK_SIZE,
      cy * CHUNK_SIZE,
      CHUNK_SIZE,
      CHUNK_SIZE,
    );
  }

  _drawChunkFallback(cx, cy, chunk) {
    // Create (or reuse) a temporary canvas to build the ImageData and draw it using drawImage
    if (!this._tempCanvas) {
      this._tempCanvas = document.createElement("canvas");
      this._tempCanvas.width = CHUNK_SIZE;
      this._tempCanvas.height = CHUNK_SIZE;
      this._tempCtx = this._tempCanvas.getContext("2d");
    }

    const imgData = this._tempCtx.createImageData(CHUNK_SIZE, CHUNK_SIZE);
    const factions = [...this.state.factions.values()];

    for (let i = 0; i < CHUNK_SIZE * CHUNK_SIZE; i++) {
      const owner = chunk[i * 4];
      const reinf = chunk[i * 4 + 1];
      const terr = chunk[i * 4 + 2];

      const base = TERRAIN_COLORS[terr] || TERRAIN_COLORS[0];
      let r = base[0],
        g = base[1],
        b = base[2];

      if (owner > 0 && owner <= factions.length) {
        const fc = hexToRgb(factions[owner - 1].factionColor);
        const alpha = 0.4 + (reinf / 255) * 0.3;
        r = Math.round(base[0] * (1 - alpha) + fc.r * alpha);
        g = Math.round(base[1] * (1 - alpha) + fc.g * alpha);
        b = Math.round(base[2] * (1 - alpha) + fc.b * alpha);
      }

      imgData.data[i * 4] = r;
      imgData.data[i * 4 + 1] = g;
      imgData.data[i * 4 + 2] = b;
      imgData.data[i * 4 + 3] = 255;
    }

    this._tempCtx.putImageData(imgData, 0, 0);
    // draw with current transform (pan/zoom) applied
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(
      this._tempCanvas,
      cx * CHUNK_SIZE,
      cy * CHUNK_SIZE,
      CHUNK_SIZE,
      CHUNK_SIZE,
    );
  }

  _rebuildChunkCache(key, chunk) {
    // This is intentionally synchronous and somewhat heavy; it is throttled by _processRebuilds
    const imgData = new ImageData(CHUNK_SIZE, CHUNK_SIZE);
    const factions = [...this.state.factions.values()];

    for (let i = 0; i < CHUNK_SIZE * CHUNK_SIZE; i++) {
      const owner = chunk[i * 4];
      const reinf = chunk[i * 4 + 1];
      const terr = chunk[i * 4 + 2];

      const base = TERRAIN_COLORS[terr] || TERRAIN_COLORS[0];
      let r = base[0],
        g = base[1],
        b = base[2];

      if (owner > 0 && owner <= factions.length) {
        const fc = hexToRgb(factions[owner - 1].factionColor);
        const alpha = 0.4 + (reinf / 255) * 0.3;
        r = Math.round(base[0] * (1 - alpha) + fc.r * alpha);
        g = Math.round(base[1] * (1 - alpha) + fc.g * alpha);
        b = Math.round(base[2] * (1 - alpha) + fc.b * alpha);
      }

      imgData.data[i * 4] = r;
      imgData.data[i * 4 + 1] = g;
      imgData.data[i * 4 + 2] = b;
      imgData.data[i * 4 + 3] = 255;
    }

    const off = new OffscreenCanvas(CHUNK_SIZE, CHUNK_SIZE);
    off.getContext("2d").putImageData(imgData, 0, 0);
    this.cache.set(key, off);
    this.dirty.delete(key);
  }

  // Expose rebuild metric for overlay
  getAndResetRebuilds() {
    const v = this._rebuildsThisFrame;
    this._rebuildsThisFrame = 0;
    return v;
  }

  // ── ATTACK TARGETS & PATHS ───────────────────────────────
  _renderAttackTargets() {
    const ctx = this.ctx;
    const tick = this.state.currentTick;

    for (const faction of this.state.factions.values()) {
      if (this.state.eliminatedFactions.has(faction.id)) continue;
      if (!faction.attackTarget) continue;

      const tx = faction.attackTarget.x;
      const ty = faction.attackTarget.y;

      // Draw a line from the faction's spawn point to the target (semi-transparent dotted line)
      ctx.strokeStyle = faction.factionColor;
      ctx.lineWidth = 0.5;
      ctx.globalAlpha = 0.4;
      ctx.setLineDash([1, 1]);
      ctx.beginPath();
      ctx.moveTo(faction.spawnX, faction.spawnY);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw a pulsing target crosshair/reticle at (tx, ty)
      const pulse = 0.6 + Math.sin(tick * 0.15) * 0.4;
      ctx.strokeStyle = faction.factionColor;
      ctx.lineWidth = 0.4;
      ctx.globalAlpha = pulse;

      // Target circle
      ctx.beginPath();
      ctx.arc(tx, ty, 3, 0, Math.PI * 2);
      ctx.stroke();

      // Dotted outer circle
      ctx.setLineDash([1, 1]);
      ctx.beginPath();
      ctx.arc(tx, ty, 6 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Crosshair lines
      ctx.beginPath();
      ctx.moveTo(tx - 4, ty); ctx.lineTo(tx + 4, ty);
      ctx.moveTo(tx, ty - 4); ctx.lineTo(tx, ty + 4);
      ctx.stroke();

      ctx.globalAlpha = 1;
    }
  }

  // ── BATTLES ──────────────────────────────────────────────
  _renderBattles() {
    const ctx = this.ctx;
    const tick = this.state.currentTick;

    for (const battle of this.state.battles.values()) {
      if (battle.status !== "active") continue;

      const pulse = 0.5 + Math.sin(tick * 0.3) * 0.5;
      const radius = 4 + pulse * 2;

      // Pulsing battle icon
      ctx.globalAlpha = 0.6 + pulse * 0.4;
      ctx.strokeStyle = "#ff4444";
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.arc(battle.x, battle.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Crossed swords icon (simplified)
      ctx.fillStyle = "#ff4444";
      ctx.font = `${Math.max(3, 6)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚔", battle.x, battle.y);
      ctx.globalAlpha = 1;
    }
  }

  // ── FLEETS ───────────────────────────────────────────────
  _renderFleets() {
    const ctx = this.ctx;
    for (const fleet of this.state.fleets.values()) {
      const faction = this.state.factions.get(fleet.factionId);
      if (!faction) continue;

      ctx.fillStyle = faction.factionColor;
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 0.3;

      // Ship shape (triangle)
      ctx.beginPath();
      ctx.moveTo(fleet.x, fleet.y - 3);
      ctx.lineTo(fleet.x - 2, fleet.y + 2);
      ctx.lineTo(fleet.x + 2, fleet.y + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // ── MISSILES ─────────────────────────────────────────────
  _renderMissiles() {
    const ctx = this.ctx;
    const tick = this.state.currentTick;

    for (const missile of this.state.missiles) {
      const progress = clamp(
        (tick - missile.launchTick) / (missile.impactTick - missile.launchTick),
        0,
        1,
      );
      const mx = missile.fromX + (missile.toX - missile.fromX) * progress;
      const my = missile.fromY + (missile.toY - missile.fromY) * progress;

      // Missile trail
      ctx.strokeStyle = "#ff0000";
      ctx.lineWidth = 0.5;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([1, 1]);
      ctx.beginPath();
      ctx.moveTo(missile.fromX, missile.fromY);
      ctx.lineTo(mx, my);
      ctx.stroke();
      ctx.setLineDash([]);

      // Missile head
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ff4444";
      ctx.beginPath();
      ctx.arc(mx, my, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ── BORDERS (Marching Squares) ──────────────────────────
  _renderBorders() {
    const ctx = this.ctx;
    const viewport = this._visibleTileBounds();
    if (!viewport) return;

    const { minX, minY, maxX, maxY } = viewport;

    ctx.lineWidth = 0.35;
    ctx.lineCap = 'round';

    // For each visible tile, check 4-direction neighbors.
    // If neighbor has different owner, draw a line segment along the shared edge.
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const tile = this.state.getTile(x, y);
        if (!tile || tile.owner === 0) continue;

        const faction = this.state.getFactionByIndex(tile.owner);
        if (!faction) continue;

        ctx.strokeStyle = faction.factionColor;

        // Check right neighbor
        if (x + 1 <= maxX) {
          const right = this.state.getTile(x + 1, y);
          if (right && right.owner !== tile.owner) {
            ctx.beginPath();
            ctx.moveTo(x + 1, y);
            ctx.lineTo(x + 1, y + 1);
            ctx.stroke();
          }
        }

        // Check bottom neighbor
        if (y + 1 <= maxY) {
          const bottom = this.state.getTile(x, y + 1);
          if (bottom && bottom.owner !== tile.owner) {
            ctx.beginPath();
            ctx.moveTo(x, y + 1);
            ctx.lineTo(x + 1, y + 1);
            ctx.stroke();
          }
        }
      }
    }
  }

  /**
   * Compute the bounding box of visible tiles in the current viewport.
   */
  _visibleTileBounds() {
    if (!this.state) return null;
    // Inverse of the transform: screen → world
    const topLeft = this._screenToWorld(0, 0);
    const bottomRight = this._screenToWorld(this.displayWidth, this.displayHeight);

    return {
      minX: Math.max(0, Math.floor(topLeft.x) - 1),
      minY: Math.max(0, Math.floor(topLeft.y) - 1),
      maxX: Math.min(this.state.mapWidth - 1, Math.ceil(bottomRight.x) + 1),
      maxY: Math.min(this.state.mapHeight - 1, Math.ceil(bottomRight.y) + 1),
    };
  }

  _screenToWorld(sx, sy) {
    return {
      x: (sx - this.panX) / this.zoom,
      y: (sy - this.panY) / this.zoom,
    };
  }

  // ── CITIES ───────────────────────────────────────────────
  _renderCities() {
    const ctx = this.ctx;
    for (const city of this.state.cities) {
      const size = { town: 2, city: 3, capital: 4 }[city.tier];
      const faction = city.factionId
        ? this.state.factions.get(city.factionId)
        : null;

      ctx.fillStyle = faction ? faction.factionColor : "#888";
      ctx.strokeStyle = "#222";
      ctx.lineWidth = 0.3;

      // City square
      ctx.fillRect(city.x - size / 2, city.y - size / 2, size, size);
      ctx.strokeRect(city.x - size / 2, city.y - size / 2, size, size);

      if (this.zoom > 1.5) {
        ctx.fillStyle = "#fff";
        ctx.font = `${Math.max(2, 3)}px sans-serif`;
        ctx.textAlign = "center";
        const icon = { town: "🏘", city: "🏙", capital: "👑" }[city.tier];
        ctx.fillText(icon, city.x, city.y - size);
      }
    }
  }

  // ── BUILDING INDICATORS ──────────────────────────────────
  _renderBuildingIndicators() {
    if (!this.state || !this.state.buildingIndicators) return;
    const ctx = this.ctx;

    for (const ind of this.state.buildingIndicators) {
      // 5x5 pixel circle centered at the tile
      const radius = 2.5;

      // Semi-transparent background circle
      ctx.fillStyle = "rgba(255, 255, 100, 0.2)";
      ctx.strokeStyle = "rgba(255, 255, 100, 0.6)";
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      ctx.arc(ind.x + 0.5, ind.y + 0.5, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Emoji at center
      ctx.font = `${Math.max(2.5, 4)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText(ind.emoji || "🏗️", ind.x + 0.5, ind.y + 0.5);
    }
  }

  // ── MINIMAP ──────────────────────────────────────────────
  _renderMinimap() {
    const ctx = this.ctx;
    const mmW = 160,
      mmH = 120;
    const mmX = this.displayWidth - mmW - 12;
    const mmY = this.displayHeight - mmH - 12;

    const scaleX = mmW / this.state.mapWidth;
    const scaleY = mmH / this.state.mapHeight;

    // ── Cache the terrain/faction minimap to an offscreen canvas ──
    // Only rebuild when territory ownership changes (marked via markMinimapDirty)
    if (this._minimapDirty || !this._minimapCache) {
      if (!this._minimapCache) {
        this._minimapCache = new OffscreenCanvas(mmW, mmH);
      }
      const mCtx = this._minimapCache.getContext("2d");

      // Background
      mCtx.fillStyle = "rgba(10, 14, 20, 0.85)";
      mCtx.fillRect(0, 0, mmW, mmH);

      // Render mini terrain (very simplified — sample every N tiles)
      const step = Math.max(1, Math.floor(1 / Math.max(scaleX, scaleY)));
      const factions = [...this.state.factions.values()];

      for (let gy = 0; gy < this.state.mapHeight; gy += step) {
        for (let gx = 0; gx < this.state.mapWidth; gx += step) {
          const tile = this.state.getTile(gx, gy);
          if (!tile) continue;

          let color;
          if (tile.owner > 0 && tile.owner <= factions.length) {
            color = factions[tile.owner - 1].factionColor;
          } else {
            const base = TERRAIN_COLORS[tile.terrain] || [34, 85, 34];
            color = `rgb(${base[0]},${base[1]},${base[2]})`;
          }

          const px = gx * scaleX;
          const py = gy * scaleY;
          const pw = Math.max(1, step * scaleX);
          const ph = Math.max(1, step * scaleY);

          mCtx.fillStyle = color;
          mCtx.fillRect(px, py, pw, ph);
        }
      }

      // Draw cities on minimap (these rarely change, so include in cache)
      for (const city of this.state.cities) {
        const px = city.x * scaleX;
        const py = city.y * scaleY;
        const faction = city.factionId
          ? this.state.factions.get(city.factionId)
          : null;
        mCtx.fillStyle = faction
          ? faction.factionColor
          : "rgba(200, 200, 200, 0.8)";
        mCtx.beginPath();
        mCtx.arc(px, py, 1, 0, Math.PI * 2);
        mCtx.fill();
      }

      this._minimapDirty = false;
    }

    // ── Draw cached minimap to screen ──
    ctx.drawImage(this._minimapCache, mmX, mmY);

    // ── Border + viewport indicator (cheap, drawn every frame) ──
    ctx.strokeStyle = "rgba(100, 140, 200, 0.4)";
    ctx.lineWidth = 1;
    ctx.strokeRect(mmX, mmY, mmW, mmH);

    const vpLeft = -this.panX / this.zoom;
    const vpTop = -this.panY / this.zoom;
    const vpWidth = this.displayWidth / this.zoom;
    const vpHeight = this.displayHeight / this.zoom;

    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.strokeRect(
      mmX + vpLeft * scaleX,
      mmY + vpTop * scaleY,
      vpWidth * scaleX,
      vpHeight * scaleY,
    );
  }

  _renderHoverHighlight() {
    if (!this.hoveredTile) return;
    const ctx = this.ctx;
    const { gx, gy } = this.hoveredTile;

    // Transform to screen coordinates
    const sx = gx * this.zoom + this.panX;
    const sy = gy * this.zoom + this.panY;
    const sw = this.zoom;

    if (this.zoom > 2) {
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 1;
      ctx.strokeRect(sx, sy, sw, sw);
    }
  }

  // ── VISIBLE CHUNKS ───────────────────────────────────────
  _visibleChunks() {
    const result = [];
    const vpLeft = -this.panX / this.zoom;
    const vpTop = -this.panY / this.zoom;
    const vpRight = vpLeft + this.displayWidth / this.zoom;
    const vpBottom = vpTop + this.displayHeight / this.zoom;

    const minCX = Math.max(0, Math.floor(vpLeft / CHUNK_SIZE) - 1);
    const maxCX = Math.ceil(vpRight / CHUNK_SIZE) + 1;
    const minCY = Math.max(0, Math.floor(vpTop / CHUNK_SIZE) - 1);
    const maxCY = Math.ceil(vpBottom / CHUNK_SIZE) + 1;

    for (let cy = minCY; cy <= maxCY; cy++) {
      for (let cx = minCX; cx <= maxCX; cx++) {
        result.push([cx, cy]);
      }
    }
    return result;
  }

  // ── COORDINATE TRANSFORMS ────────────────────────────────
  screenToWorld(sx, sy) {
    return {
      x: (sx - this.panX) / this.zoom,
      y: (sy - this.panY) / this.zoom,
    };
  }

  screenToTile(sx, sy) {
    const w = this.screenToWorld(sx, sy);
    return { gx: Math.floor(w.x), gy: Math.floor(w.y) };
  }

  // ── INPUT BINDING ────────────────────────────────────────
  _bindEvents() {
    this.canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const f = e.deltaY < 0 ? ZOOM_IN_FACTOR : ZOOM_OUT_FACTOR;
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        this.panX = mx - f * (mx - this.panX);
        this.panY = my - f * (my - this.panY);
        this.zoom = clamp(this.zoom * f, MIN_ZOOM, MAX_ZOOM);
      },
      { passive: false },
    );

    this.canvas.addEventListener("mousedown", (e) => {
      if (e.button === 0 || e.button === 1) {
        this.dragging = true;
        this.dragButton = e.button;
      }
    });

    this.canvas.addEventListener("mousemove", (e) => {
      if (this.dragging) {
        this.panX += e.movementX;
        this.panY += e.movementY;
      }

      const rect = this.canvas.getBoundingClientRect();
      const tile = this.screenToTile(
        e.clientX - rect.left,
        e.clientY - rect.top,
      );
      this.hoveredTile = tile;
    });

    this.canvas.addEventListener("mouseup", () => {
      this.dragging = false;
      this.dragButton = -1;
    });

    this.canvas.addEventListener("mouseleave", () => {
      this.dragging = false;
      this.hoveredTile = null;
    });

    // Middle click: reset to player spawn
    this.canvas.addEventListener("auxclick", (e) => {
      if (e.button === 1) {
        const pf = this.state.getPlayerFaction();
        if (pf) {
          this.centerOn(pf.spawnX, pf.spawnY);
        }
      }
    });

    // Double click: reset to spawn
    this.canvas.addEventListener("dblclick", () => {
      const pf = this.state.getPlayerFaction();
      if (pf) {
        this.centerOn(pf.spawnX, pf.spawnY);
      }
    });
  }

  /**
   * Clean up all resources: intervals, workers, DOM elements, caches.
   * Call this when the game ends or the renderer is no longer needed.
   */
  destroy() {
    // Clear debug interval
    if (this._debugInterval) {
      clearInterval(this._debugInterval);
      this._debugInterval = null;
    }

    // Terminate worker
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch (e) {}
      this.worker = null;
    }

    // Remove DOM elements
    if (this._debugPanel && this._debugPanel.parentElement) {
      this._debugPanel.parentElement.removeChild(this._debugPanel);
    }
    if (this._banner && this._banner.parentElement) {
      this._banner.parentElement.removeChild(this._banner);
    }
    if (this._bannerTimer) {
      clearTimeout(this._bannerTimer);
    }

    // Clear caches
    this.cache.clear();
    this.dirty.clear();
    this.rebuildQueue.clear();
    if (this._minimapCache) {
      this._minimapCache = null;
    }

    // Nullify references for GC
    this.canvas = null;
    this.ctx = null;
    this.state = null;
    this.eventBus = null;
  }

  centerOn(x, y) {
    this.panX = this.displayWidth / 2 - x * this.zoom;
    this.panY = this.displayHeight / 2 - y * this.zoom;
  }

  centerOnWithZoom(x, y, zoom) {
    this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    // Use spring velocity for smooth transition
    this.centerTargetX = x;
    this.centerTargetY = y;
    this.centerVelocityX = 0;
    this.centerVelocityY = 0;
    // Snap if auto-center is off (instant reposition)
    if (!this.autoCenter) {
      this.centerOn(x, y);
    }
  }
}
