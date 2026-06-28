// ═══════════════════════════════════════════════════════════════
// GAME STATE — Central authoritative state store
// ═══════════════════════════════════════════════════════════════

import {
  STARTING_GOLD,
  STARTING_ENERGY,
  STARTING_POPULATION,
  FACTION_COLORS,
} from "../config/constants.js";

let nextId = 1;
export function generateId() {
  return `id_${nextId++}_${Math.random().toString(36).slice(2, 8)}`;
}

export class GameState {
  constructor() {
    this.sessionId = generateId();
    this.status = "lobby"; // lobby | voting | active | ended
    this.currentTick = 0;
    this.tickRate = 20;
    this.gameSpeed = 1; // multiplier for dev testing

    // ── MAP ──────────────────────────────────────────────
    this.mapWidth = 0;
    this.mapHeight = 0;
    this.mapSizeKey = "small";
    this.chunks = new Map(); // "cx,cy" → Uint8Array(32*32*4)
    this.cities = []; // { id, x, y, tier, garrison, factionId }

    // ── FACTIONS ─────────────────────────────────────────
    this.factions = new Map(); // id → FactionState
    this.playerFactionId = null;
    this.eliminatedFactions = new Set();

    // ── ARMIES ───────────────────────────────────────────
    this.armies = new Map(); // id → ArmyState

    // ── BATTLES ──────────────────────────────────────────
    this.battles = new Map(); // id → BattleState

    // ── BUILDINGS ────────────────────────────────────────
    this.buildings = []; // Array of BuildingState

    // ── BUILDING INDICATORS ──────────────────────────────
    this.buildingIndicators = []; // { id, factionId, x, y, type, emoji }

    // ── FLEETS ───────────────────────────────────────────
    this.fleets = new Map(); // id → FleetState

    // ── TRADE SHIPS ──────────────────────────────────────
    this.tradeShips = [];

    // ── ALLIANCES ────────────────────────────────────────
    this.alliances = new Map(); // id → AllianceState

    // ── RESEARCH ─────────────────────────────────────────
    this.research = new Map(); // factionId → { completed: Set, researching: nodeId|null, progress: 0 }

    // ── WEATHER ──────────────────────────────────────────
    this.season = "spring";
    this.weather = "clear";
    this.seasonTick = 0;
    this.weatherEndTick = 0;
    this.nextWeatherTick = 0;

    // ── MISSILES IN FLIGHT ───────────────────────────────
    this.missiles = []; // { id, type, fromX, fromY, toX, toY, launchTick, impactTick, factionId }

    // ── NOTIFICATIONS ────────────────────────────────────
    this.notifications = [];

    // ── VICTORY ──────────────────────────────────────────
    this.victoryProgress = {}; // factionId → { domination, economic, military, diplomatic }
    this.winner = null;
    this.winCondition = null;
  }

  // ── FACTION HELPERS ──────────────────────────────────────
  createFaction(opts = {}) {
    const id = generateId();
    const colorIdx = this.factions.size % FACTION_COLORS.length;
    const faction = {
      id,
      sessionId: this.sessionId,
      userId: opts.userId || null,
      botType: opts.botType || null, // 'simple' | 'nation' | null
      name: opts.name || `Faction ${this.factions.size + 1}`,
      factionColor: opts.color || FACTION_COLORS[colorIdx],
      factionIndex: this.factions.size + 1, // 1-based for tile byte encoding

      // Resources
      gold: opts.gold ?? STARTING_GOLD,
      energy: opts.energy ?? STARTING_ENERGY,
      energyProduction: 0,
      energyConsumption: 0,
      sciencePoints: 0,
      faithPoints: 0,
      civicPoints: 0,
      morale: 100,
      population: opts.population ?? STARTING_POPULATION,

      // Resources chain
      iron: 0,
      coal: 0,
      steel: 0,
      refinedSteel: 0,
      gunpowder: 0,
      wood: 0,
      weapons: 0,
      circuits: 0,

      // Sliders
      workerRatio: 0.5,
      offensiveRatio: 0.5,
      reinforcementPriority: false,
      airPriority: "balanced",
      armyMode: "balanced",

      // Diplomacy
      foreignPolicy: new Map(), // targetFactionId → 'neutral'|'hostile'|'trade_partner'|'allied'
      hasBrokenAlliance: false,

      // Spawn
      spawnX: opts.spawnX || 0,
      spawnY: opts.spawnY || 0,
      attackTarget: null, // { x, y }

      // Stats
      totalTilesOwned: 0,
      totalTroops: 0,
      offensiveTroops: 0,
      defensiveTroops: 0,
      tradeRoutes: 0,
      activeWars: new Set(),
      activePorts: 0,
    };

    this.factions.set(id, faction);
    this.research.set(id, {
      completed: new Set(),
      researching: null,
      progress: 0,
      startTick: 0,
    });
    this.victoryProgress[id] = {
      domination: 0,
      dominationTick: 0,
      economic: false,
      military: false,
      diplomatic: 0,
    };

    return faction;
  }

  // ── ARMY HELPERS ─────────────────────────────────────────
  /**
   * Create an army.
   * If targetX/targetY are provided, places the army on the front line
   * nearest to that target (not at the spawn point). The front line is
   * the border between this faction's territory and unowned/enemy tiles.
   * This implements "attack at the whole front" — no path from spawn.
   */
  createArmy(factionId, x, y, troopCount, isOffensive = true, targetX = null, targetY = null) {
    const id = generateId();

    // If a target is specified, place at the front line nearest to that target
    let placeX = x, placeY = y;
    if (targetX !== null && targetY !== null) {
      const front = this.findNearestFrontTile(factionId, targetX, targetY);
      if (front) {
        placeX = front.x;
        placeY = front.y;
      }
    }

    const army = {
      id,
      sessionId: this.sessionId,
      factionId,
      x: placeX,
      y: placeY,
      vx: 0,
      vy: 0,
      troopCount,
      isOffensive,
      influenceRadius: 5,
      status: "holding", // holding | battling | retreating
      targetX: placeX,
      targetY: placeY,
      battleId: null,
      aircraftAttached: 0,
      retreatEndTick: 0,
    };
    this.armies.set(id, army);
    return army;
  }

  // ── BATTLE HELPERS ───────────────────────────────────────
  createBattle(x, y, attackerFactionIds, defenderFactionIds, domain = "land") {
    const id = generateId();
    const battle = {
      id,
      sessionId: this.sessionId,
      x,
      y,
      momentum: 0.5,
      startTick: this.currentTick,
      attackerFactionIds: [...attackerFactionIds],
      defenderFactionIds: [...defenderFactionIds],
      attackerStrength: 0,
      defenderStrength: 0,
      status: "active",
      domain,
      name: `Battle at (${Math.round(x)}, ${Math.round(y)})`,
    };
    this.battles.set(id, battle);
    return battle;
  }

  // ── BUILDING HELPERS ─────────────────────────────────────
  createBuilding(factionId, x, y, type, level = 1) {
    const id = generateId();
    const building = {
      id,
      sessionId: this.sessionId,
      factionId,
      x,
      y,
      type,
      level,
      isActive: true,
      constructionTick: this.currentTick,
    };
    this.buildings.push(building);
    return building;
  }

  // ── BUILDING INDICATOR HELPERS ──────────────────────────
  /**
   * Add a building placement indicator (5×5 pixel circle at tile center).
   * Also checks for collision — returns false if another indicator already occupies the tile.
   */
  addBuildingIndicator(factionId, x, y, type, emoji) {
    // Collision check: prevent placing on a tile that already has an indicator
    if (this.hasBuildingIndicator(x, y)) return null;

    const id = generateId();
    const indicator = {
      id,
      factionId,
      x, y,
      type,
      emoji: emoji || '🏗️',
      createdAtTick: this.currentTick,
    };
    this.buildingIndicators.push(indicator);
    return indicator;
  }

  /**
   * Check if a tile already has a building indicator.
   */
  hasBuildingIndicator(x, y) {
    return this.buildingIndicators.some(
      ind => Math.floor(ind.x) === Math.floor(x) && Math.floor(ind.y) === Math.floor(y)
    );
  }

  /**
   * Remove a building indicator by id.
   */
  removeBuildingIndicator(id) {
    const idx = this.buildingIndicators.findIndex(ind => ind.id === id);
    if (idx !== -1) {
      this.buildingIndicators.splice(idx, 1);
      return true;
    }
    return false;
  }

  // ── FLEET HELPERS ────────────────────────────────────────
  createFleet(factionId, x, y, destroyers = 0, carriers = 0) {
    const id = generateId();
    const fleet = {
      id,
      sessionId: this.sessionId,
      factionId,
      x,
      y,
      destroyerCount: destroyers,
      carrierCount: carriers,
      aircraftAttached: carriers * 4,
      status: "moving",
      influenceRadius: 8,
      battleId: null,
      targetX: x,
      targetY: y,
    };
    this.fleets.set(id, fleet);
    return fleet;
  }

  // ── ALLIANCE HELPERS ─────────────────────────────────────
  createAlliance(faction1Id, faction2Id) {
    const id = generateId();
    const alliance = {
      id,
      sessionId: this.sessionId,
      faction1Id,
      faction2Id,
      formedTick: this.currentTick,
      expiresTick: this.currentTick + 5 * 60 * this.tickRate,
      status: "active",
    };
    this.alliances.set(id, alliance);
    return alliance;
  }

  // ── TILE ACCESS ──────────────────────────────────────────
  getTile(x, y) {
    if (x < 0 || y < 0 || x >= this.mapWidth || y >= this.mapHeight)
      return null;
    const cx = Math.floor(x / 32);
    const cy = Math.floor(y / 32);
    const key = `${cx},${cy}`;
    const chunk = this.chunks.get(key);
    if (!chunk) return null;
    const lx = x - cx * 32;
    const ly = y - cy * 32;
    const idx = (ly * 32 + lx) * 4;
    return {
      owner: chunk[idx],
      reinforcement: chunk[idx + 1],
      terrain: chunk[idx + 2],
      building: chunk[idx + 3],
    };
  }

  setTileOwner(x, y, ownerIdx, reinforcement) {
    if (x < 0 || y < 0 || x >= this.mapWidth || y >= this.mapHeight) return;
    const cx = Math.floor(x / 32);
    const cy = Math.floor(y / 32);
    const key = `${cx},${cy}`;
    const chunk = this.chunks.get(key);
    if (!chunk) return;
    const lx = x - cx * 32;
    const ly = y - cy * 32;
    const idx = (ly * 32 + lx) * 4;
    chunk[idx] = ownerIdx;
    if (reinforcement !== undefined) chunk[idx + 1] = reinforcement;
    // If a territoryLayer is attached to the state, update it immediately
    if (
      this.territoryLayer &&
      typeof this.territoryLayer.setOwner === "function"
    ) {
      this.territoryLayer.setOwner(x, y, ownerIdx);
    }
  }

  // Claim a filled circular area (inclusive) centered at gx,gy with radius r (tiles).
  // Sets owner and optional reinforcement for every tile inside the circle.
  // Updates faction.totalTilesOwned for the claiming faction.
  claimCircle(cx, cy, r, ownerIdx, reinforcement = 0) {
    const w = this.mapWidth;
    const h = this.mapHeight;
    const updates = [];
    const r2 = r * r;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(w - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(h - 1, Math.ceil(cy + r));
    let claimedCount = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          // Update chunk buffer directly
          const ccx = Math.floor(x / 32);
          const ccy = Math.floor(y / 32);
          const key = `${ccx},${ccy}`;
          const chunk = this.chunks.get(key);
          if (!chunk) continue;
          const lx = x - ccx * 32;
          const ly = y - ccy * 32;
          const idx = (ly * 32 + lx) * 4;
          // Skip water and coast tiles — they are not claimable
          if (chunk[idx + 2] === 4 || chunk[idx + 2] === 5) continue;
          const prevOwner = chunk[idx];
          if (prevOwner !== ownerIdx) {
            // Tile changes ownership:
            // 1. Decrement previous owner's count if it was owned
            if (prevOwner > 0) {
              const oldFaction = this.getFactionByIndex(prevOwner);
              if (oldFaction) oldFaction.totalTilesOwned = Math.max(0, (oldFaction.totalTilesOwned || 1) - 1);
            }
            // 2. Set new owner
            chunk[idx] = ownerIdx;
            claimedCount++;
            if (reinforcement !== undefined) chunk[idx + 1] = reinforcement;
            updates.push({ x, y, owner: ownerIdx });
          }
        }
      }
    }
    // Update faction tile count
    for (const f of this.factions.values()) {
      if (f.factionIndex === ownerIdx) {
        f.totalTilesOwned = (f.totalTilesOwned || 0) + claimedCount;
        break;
      }
    }
    // Batch update territory layer if present
    if (
      this.territoryLayer &&
      typeof this.territoryLayer.setOwnersBatch === "function"
    ) {
      this.territoryLayer.setOwnersBatch(updates);
    } else if (
      this.territoryLayer &&
      typeof this.territoryLayer.setOwner === "function"
    ) {
      for (const u of updates) this.territoryLayer.setOwner(u.x, u.y, u.owner);
    }
  }

  // ── FRONT-LINE UTILITIES ─────────────────────────────────

  /**
   * Find the front-line tile for this faction in the direction of (targetX, targetY).
   * "Front" = an owned tile that borders unowned or enemy territory.
   *
   * Algorithm: ray-cast from the faction's territory center toward the target.
   * Walk tile-by-tile along the ray until we leave owned tiles; return the last
   * owned tile (the front in that direction). Much faster than spiral search.
   *
   * @param {string} factionId
   * @param {number} targetX
   * @param {number} targetY
   * @returns {{ x: number, y: number } | null}
   */
  findNearestFrontTile(factionId, targetX, targetY) {
    const faction = this.factions.get(factionId);
    if (!faction) return null;
    const ownerIdx = faction.factionIndex;

    // Use faction spawn as the territory center
    const cx = faction.spawnX || 0;
    const cy = faction.spawnY || 0;

    // Direction from center toward target
    let dx = targetX - cx;
    let dy = targetY - cy;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1) return { x: Math.floor(cx), y: Math.floor(cy) };
    dx /= len;
    dy /= len;

    // Walk along the ray tile-by-tile until we leave owned territory
    let prevOwned = null;
    for (let step = 0; step < Math.max(this.mapWidth, this.mapHeight); step++) {
      const x = Math.floor(cx + dx * step);
      const y = Math.floor(cy + dy * step);
      if (x < 0 || y < 0 || x >= this.mapWidth || y >= this.mapHeight) break;

      const tile = this.getTile(x, y);
      if (tile && tile.owner === ownerIdx) {
        prevOwned = { x, y };
      } else {
        // We've left owned territory. The front is the last owned tile.
        break;
      }
    }

    // If no owned tile found on the ray, search radially around the target
    if (!prevOwned) {
      // Search small radius around target
      for (let r = 1; r <= 20; r++) {
        for (let dx2 = -r; dx2 <= r; dx2++) {
          for (let dy2 = -r; dy2 <= r; dy2++) {
            if (Math.abs(dx2) !== r && Math.abs(dy2) !== r) continue;
            const x = Math.floor(targetX) + dx2;
            const y = Math.floor(targetY) + dy2;
            if (x < 0 || y < 0 || x >= this.mapWidth || y >= this.mapHeight) continue;
            const tile = this.getTile(x, y);
            if (tile && tile.owner === ownerIdx) {
              return { x, y };
            }
          }
        }
      }
      return null;
    }

    return prevOwned;
  }

  /**
   * Find the front-line tile that borders a SPECIFIC enemy faction.
   * Ray-cast from faction center toward the enemy's position.
   */
  findNearestBorderTile(factionId, enemyFactionId, targetX, targetY) {
    const faction = this.factions.get(factionId);
    const enemy = this.factions.get(enemyFactionId);
    if (!faction || !enemy) return null;
    const ownerIdx = faction.factionIndex;
    const enemyIdx = enemy.factionIndex;

    const cx = faction.spawnX || 0;
    const cy = faction.spawnY || 0;
    let dx = targetX - cx;
    let dy = targetY - cy;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1) return { x: Math.floor(cx), y: Math.floor(cy) };
    dx /= len;
    dy /= len;

    // Walk along ray until we leave owned territory, then check if
    // the frontier tile borders the enemy faction specifically
    let prevOwned = null;
    for (let step = 0; step < Math.max(this.mapWidth, this.mapHeight); step++) {
      const x = Math.floor(cx + dx * step);
      const y = Math.floor(cy + dy * step);
      if (x < 0 || y < 0 || x >= this.mapWidth || y >= this.mapHeight) break;

      const tile = this.getTile(x, y);
      if (tile && tile.owner === ownerIdx) {
        prevOwned = { x, y };
      } else {
        // Check if the first non-owned tile is enemy territory
        if (tile && tile.owner === enemyIdx && prevOwned) {
          return prevOwned; // This is the border with the enemy
        }
        break;
      }
    }
    return null;
  }

  getTerrain(x, y) {
    const tile = this.getTile(x, y);
    return tile ? tile.terrain : -1;
  }

  getTileOwnerIndex(x, y) {
    const tile = this.getTile(x, y);
    return tile ? tile.owner : -1;
  }

  // ── FACTION LOOKUPS ──────────────────────────────────────
  getFactionByIndex(idx) {
    for (const f of this.factions.values()) {
      if (f.factionIndex === idx) return f;
    }
    return null;
  }

  getPlayerFaction() {
    return this.factions.get(this.playerFactionId);
  }

  isHostile(factionAId, factionBId) {
    if (factionAId === factionBId) return false;
    // Check for active alliance
    for (const alliance of this.alliances.values()) {
      if (alliance.status === "active") {
        if (
          (alliance.faction1Id === factionAId &&
            alliance.faction2Id === factionBId) ||
          (alliance.faction1Id === factionBId &&
            alliance.faction2Id === factionAId)
        ) {
          return false;
        }
      }
    }
    return true; // everyone is hostile unless allied
  }

  // ── PRUNING (prevent unbounded memory growth) ────────────
  /**
   * Prune resolved/inactive data that accumulates over time.
   * Called periodically from the engine to prevent lag from unbounded growth.
   */
  prune() {
    // 1. Remove resolved battles (keep last 50 for history/replay)
    const resolvedBattles = [];
    for (const [id, battle] of this.battles) {
      if (battle.status !== 'active') {
        resolvedBattles.push(id);
      }
    }
    // Keep at most the 50 most recent resolved battles
    const keep = 50;
    if (resolvedBattles.length > keep) {
      const toRemove = resolvedBattles.slice(0, resolvedBattles.length - keep);
      for (const id of toRemove) {
        this.battles.delete(id);
      }
    }

    // 2. Remove inactive buildings (destroyed by nuke, etc.)
    this.buildings = this.buildings.filter(b => b.isActive);

    // 3. Remove destroyed cities (factionId === null from nuke blast)
    this.cities = this.cities.filter(c => c.factionId !== null);

    // 4. Remove inactive trade ships
    this.tradeShips = this.tradeShips.filter(s => s.active);

    // 5. Cap notifications to last 100
    if (this.notifications.length > 100) {
      this.notifications = this.notifications.slice(-100);
    }

    // 6. Remove eliminated faction entries from research and victoryProgress
    for (const fId of this.eliminatedFactions) {
      this.research.delete(fId);
      delete this.victoryProgress[fId];
    }
  }

  // ── SERIALIZATION (for future Supabase sync) ─────────────
  toJSON() {
    return {
      sessionId: this.sessionId,
      currentTick: this.currentTick,
      mapWidth: this.mapWidth,
      mapHeight: this.mapHeight,
      season: this.season,
      weather: this.weather,
      factions: [...this.factions.values()],
      armies: [...this.armies.values()],
      battles: [...this.battles.values()],
      buildings: this.buildings,
    };
  }
}
