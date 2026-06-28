import { BaseSystem } from "./BaseSystem.js";
import {
  CAPTURE_THRESHOLD_BASE,
  OFFENSIVE_TROOP_MOD,
  DEFENSIVE_TROOP_MOD,
  REINFORCE_DEFENSE_BONUS,
  TERRAIN,
} from "../config/constants.js";
import { Events } from "../engine/EventBus.js";

// Terrain priority for wave-propagation (lower = higher priority)
const TERRAIN_PRIORITY = {
  [TERRAIN.GRASSLAND]: 0,
  [TERRAIN.FOREST]:    1,
  [TERRAIN.DESERT]:    2,
  [TERRAIN.SNOW]:      3,
  [TERRAIN.MOUNTAIN]:  4,
  [TERRAIN.RIVER]:     2,
};

// Terrain speed multipliers (GDD)
// Plains: +10% velocity bonus, Mountains: -25% penalty
const TERRAIN_SPEED_MOD = {
  [TERRAIN.GRASSLAND]: 1.10,
  [TERRAIN.FOREST]:    1.00,
  [TERRAIN.DESERT]:    1.00,
  [TERRAIN.SNOW]:      0.90,
  [TERRAIN.MOUNTAIN]:  0.75,
  [TERRAIN.RIVER]:     1.00,
};

// Terrain combat loss modifiers (GDD)
// Plains: -10% loss reduction, Highlands: +10% penalty, Mountains: +30% penalty
const TERRAIN_LOSS_MOD = {
  [TERRAIN.GRASSLAND]: 0.90,
  [TERRAIN.FOREST]:    1.10,
  [TERRAIN.DESERT]:    1.00,
  [TERRAIN.SNOW]:      1.00,
  [TERRAIN.MOUNTAIN]:  1.30,
  [TERRAIN.RIVER]:     1.05,
};

const DIRS_4 = [[-1,0],[1,0],[0,-1],[0,1]];

export class TerritorySystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.captureProgress = new Map(); // "x,y" -> { progress, lastTick }
  }

  tick(currentTick) {
    this.processWavePropagation();
    // Periodically clean up orphaned capture progress entries (stale > 100 ticks)
    if (currentTick % 100 === 0) {
      this._cleanOrphanedCaptureProgress(currentTick);
    }
  }

  _cleanOrphanedCaptureProgress(currentTick) {
    for (const [key, entry] of this.captureProgress) {
      if (currentTick - entry.lastTick > 100) {
        this.captureProgress.delete(key);
      }
    }
  }

  /**
   * Wave-propagation territory expansion into unclaimed land.
   * For each army, expands outward into unclaimed (owner=0) tiles using
   * terrain priority: Plains → Forest → Desert/Snow → Mountain.
   * Enemy territory is captured through battle resolution, not per-pixel.
   * Armies stay at the front; they do NOT follow the captured tiles.
   */
  processWavePropagation() {
    const armies = Array.from(this.state.armies.values()).filter(
      (a) => a.status === "moving" || a.status === "holding",
    );

    for (const army of armies) {
      const faction = this.state.factions.get(army.factionId);
      if (!faction) continue;

      const cx = Math.floor(army.x);
      const cy = Math.floor(army.y);
      const radius = Math.ceil(army.influenceRadius || 5);

      // ── Diamond scan for territory expansion ────────────────
      // Instead of BFS from army position (which produces a straight-line
      // expansion toward the target), we scan a diamond-shaped area around
      // the army, find ALL owned tiles, then collect their unowned neighbors.
      // This ensures expansion happens from every owned edge within the
      // influence radius, not just along the army's movement path.
      const ownedTiles = [];
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const dist = Math.abs(dx) + Math.abs(dy);
          if (dist > radius) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= this.state.mapWidth || ny >= this.state.mapHeight) continue;
          const tile = this.state.getTile(nx, ny);
          if (!tile) continue;
          if (tile.terrain === TERRAIN.WATER || tile.terrain === TERRAIN.COAST) continue;
          if (tile.owner === faction.factionIndex) {
            ownedTiles.push({ x: nx, y: ny });
          }
        }
      }

      // Collect frontier tiles: unowned neighbors of owned tiles within radius
      const candidates = [];
      const seen = new Set();
      for (const ot of ownedTiles) {
        for (const [dx, dy] of DIRS_4) {
          const nx = ot.x + dx;
          const ny = ot.y + dy;
          const nk = `${nx},${ny}`;
          if (seen.has(nk)) continue;
          seen.add(nk);

          if (nx < 0 || ny < 0 || nx >= this.state.mapWidth || ny >= this.state.mapHeight) continue;
          const nTile = this.state.getTile(nx, ny);
          if (!nTile) continue;
          if (nTile.terrain === TERRAIN.WATER || nTile.terrain === TERRAIN.COAST) continue;
          if (nTile.owner === faction.factionIndex) continue; // Already owned

          // Count owned neighbors for flanking bonus
          let ownedNeighbors = 0;
          for (const [ddx, ddy] of DIRS_4) {
            const nnx = nx + ddx;
            const nny = ny + ddy;
            const nnTile = this.state.getTile(nnx, nny);
            if (nnTile && nnTile.owner === faction.factionIndex) ownedNeighbors++;
          }

          candidates.push({
            x: nx, y: ny,
            terrain: nTile.terrain,
            ownedNeighbors,
            priority: TERRAIN_PRIORITY[nTile.terrain] ?? 99,
            dist: Math.abs(nx - cx) + Math.abs(ny - cy),
          });
        }
      }

      // Sort candidates: first by terrain priority (plains first), then by flanking (more neighbors first)
      candidates.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return b.ownedNeighbors - a.ownedNeighbors;
      });

      // Process up to influenceRadius tiles per tick per army
      const maxCapturesPerTick = Math.max(1, Math.floor(army.influenceRadius));
      let capturedCount = 0;

      for (const cand of candidates) {
        if (capturedCount >= maxCapturesPerTick) break;

        const speedMod = TERRAIN_SPEED_MOD[cand.terrain] ?? 1.0;
        const atkPower = army.troopCount * OFFENSIVE_TROOP_MOD * speedMod;

        const tile = this.state.getTile(cand.x, cand.y);
        if (!tile || tile.owner === faction.factionIndex) continue;

        // Only capture unclaimed tiles through wave propagation.
        // Enemy territory is captured through battle resolution.
        if (tile.owner !== 0) continue;

        this.captureTile(cand.x, cand.y, faction, army, atkPower, cand.ownedNeighbors, cand.terrain);
        capturedCount++;
      }
    }
  }

  captureTile(x, y, faction, army, atkPower, ownedNeighbors, terrainType) {
    const tile = this.state.getTile(x, y);
    if (!tile) return;

    if (tile.owner === faction.factionIndex) return;
    if (tile.terrain === TERRAIN.WATER) return;

    const key = `${x},${y}`;
    let entry = this.captureProgress.get(key);
    if (!entry) {
      entry = { progress: 0, lastTick: this.state.currentTick };
      this.captureProgress.set(key, entry);
    }

    // Compute defender strength from tile reinforcement
    const baseDef = tile.reinforcement || 0;
    const defPower = baseDef * DEFENSIVE_TROOP_MOD * REINFORCE_DEFENSE_BONUS;

    // Flanking bonus: each owned neighbor adds 15% capture speed
    const flankingBonus = 1 + (ownedNeighbors - 1) * 0.15;

    // Terrain loss modifier affects how many troops are "consumed" capturing
    const lossMod = TERRAIN_LOSS_MOD[terrainType] ?? 1.0;

    // Progress delta per tick
    const netPower = Math.max(0.1, (atkPower * flankingBonus) - defPower);
    const delta = (netPower / 50) * lossMod;
    entry.progress += delta;
    entry.lastTick = this.state.currentTick;

    const threshold = CAPTURE_THRESHOLD_BASE + baseDef * 0.25;

    if (entry.progress >= threshold) {
      // Captured!
      const newReinf = Math.min(255, Math.round(army.troopCount * 0.3));
      const prevOwner = tile.owner;
      this.state.setTileOwner(x, y, faction.factionIndex, newReinf);
      this.captureProgress.delete(key);

      faction.totalTilesOwned++;
      if (prevOwner > 0) {
        const oldOwner = this.state.getFactionByIndex(prevOwner);
        if (oldOwner) oldOwner.totalTilesOwned--;
      }

      // Check if this tile has a city — update ownership
      const capturedCity = this.state.cities.find(
        c => Math.floor(c.x) === x && Math.floor(c.y) === y && c.factionId !== faction.id
      );
      if (capturedCity) {
        const prevCityOwner = this.state.factions.get(capturedCity.factionId);
        capturedCity.factionId = faction.id;
        if (this.eventBus) {
          this.eventBus.emit(Events.CITY_CAPTURED, {
            cityId: capturedCity.id,
            x, y,
            tier: capturedCity.tier,
            newOwnerId: faction.id,
            prevOwnerId: prevCityOwner?.id || null,
          });
        }
      }

      this.state.eventBus?.emit("map:chunk_dirty", {
        cx: Math.floor(x / 32),
        cy: Math.floor(y / 32),
      });
    }
  }
}
