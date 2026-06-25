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
  createArmy(factionId, x, y, troopCount, isOffensive = true) {
    const id = generateId();
    const army = {
      id,
      sessionId: this.sessionId,
      factionId,
      x,
      y,
      vx: 0,
      vy: 0,
      troopCount,
      isOffensive,
      influenceRadius: 5,
      status: "holding", // moving | battling | retreating | holding
      targetX: x,
      targetY: y,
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
  claimCircle(cx, cy, r, ownerIdx, reinforcement = 0) {
    const w = this.mapWidth;
    const h = this.mapHeight;
    const updates = [];
    const r2 = r * r;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(w - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(h - 1, Math.ceil(cy + r));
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
          chunk[idx] = ownerIdx;
          if (reinforcement !== undefined) chunk[idx + 1] = reinforcement;
          updates.push({ x, y, owner: ownerIdx });
        }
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

  getTerrain(x, y) {
    const tile = this.getTile(x, y);
    return tile ? tile.terrain : -1;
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
