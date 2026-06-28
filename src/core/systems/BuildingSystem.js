import { BaseSystem } from './BaseSystem.js';
import { BUILDINGS, canBuild } from '../config/buildingData.js';
import { TICK_RATE, CITY_TIER_LEVELS, CITY_POPULATION_INCREASE } from '../config/constants.js';
import { Events } from '../engine/EventBus.js';

const CONSTRUCTION_TICKS_BASE = 10 * TICK_RATE; // 10 seconds base construction

// City upgrade costs and times per tier
const CITY_UPGRADE_COSTS = {
  town:    { gold: 2000, ticks: 30 * TICK_RATE },
  city:    { gold: 8000, ticks: 60 * TICK_RATE },
  capital: null, // cannot upgrade past capital
};

export class BuildingSystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.constructionQueue = []; // { factionId, buildingId, x, y, type, remainingTicks, building }
    this.upgradeQueue = []; // { factionId, cityId, fromTier, toTier, remainingTicks }
    this.productionTimers = new Map(); // "factionId:type" -> accumulated ticks
  }

  tick(currentTick) {
    this.processConstruction();
    this.processUpgrades(currentTick);
  }

  processConstruction() {
    const completed = [];

    for (let i = 0; i < this.constructionQueue.length; i++) {
      const job = this.constructionQueue[i];
      job.remainingTicks--;

      if (job.remainingTicks <= 0) {
        completed.push(i);
      }
    }

    // Complete jobs (reverse order to preserve indices)
    for (let i = completed.length - 1; i >= 0; i--) {
      const idx = completed[i];
      const job = this.constructionQueue[idx];
      this.finalizeConstruction(job);
      this.constructionQueue.splice(idx, 1);
    }
  }

  processUpgrades(currentTick) {
    const completed = [];

    for (let i = 0; i < this.upgradeQueue.length; i++) {
      const job = this.upgradeQueue[i];
      job.remainingTicks--;

      if (job.remainingTicks <= 0) {
        completed.push(i);
      }
    }

    for (let i = completed.length - 1; i >= 0; i--) {
      const idx = completed[i];
      const job = this.upgradeQueue[idx];
      this.finalizeUpgrade(job);
      this.upgradeQueue.splice(idx, 1);
    }
  }

  finalizeUpgrade(job) {
    const city = this.state.cities.find(c => c.id === job.cityId);
    if (!city) return;

    city.tier = job.toTier;

    this.eventBus.emit(Events.CITY_UPGRADED, {
      factionId: job.factionId,
      cityId: job.cityId,
      x: city.x,
      y: city.y,
      fromTier: job.fromTier,
      toTier: job.toTier,
    });
  }

  /**
   * Place a building: validate, deduct costs, start construction timer.
   */
  placeBuilding(factionId, x, y, type) {
    const faction = this.state.factions.get(factionId);
    if (!faction) return null;

    const buildingDef = BUILDINGS[type];
    if (!buildingDef) return null;

    // Validate using the data-driven helper
    if (!canBuild(type, faction, this.state)) return null;

    // Check terrain requirements
    if (buildingDef.terrainReq) {
      const tile = this.state.getTile(x, y);
      if (!tile) return null;
      const terrainNames = { coast: 5, river: 7, mountain: 2 };
      const reqTerrainIdx = terrainNames[buildingDef.terrainReq];
      if (reqTerrainIdx !== undefined && tile.terrain !== reqTerrainIdx) {
        return null; // Wrong terrain
      }
    }

    // Deduct costs
    faction.gold -= buildingDef.goldCost || 0;
    if (buildingDef.workers) {
      faction.population = Math.max(0, (faction.population || 0) - buildingDef.workers);
    }

    // Create the building (inactive until construction completes)
    const building = this.state.createBuilding(factionId, x, y, type);
    building.isActive = false;

    // Calculate construction time (base time, could be modified by research)
    const constructionTicks = CONSTRUCTION_TICKS_BASE;

    // Add to construction queue
    this.constructionQueue.push({
      factionId,
      buildingId: building.id,
      x,
      y,
      type,
      remainingTicks: constructionTicks,
      building,
    });

    this.eventBus.emit(Events.CONSTRUCTION_STARTED, {
      factionId,
      type,
      x,
      y,
      buildingId: building.id,
      completionTick: this.state.currentTick + constructionTicks,
    });

    return building;
  }

  finalizeConstruction(job) {
    const building = job.building;
    if (!building) return;

    building.isActive = true;

    this.eventBus.emit(Events.CONSTRUCTION_COMPLETED, {
      factionId: job.factionId,
      type: job.type,
      x: job.x,
      y: job.y,
      buildingId: building.id,
    });
  }

  /**
   * Upgrade a city to the next tier.
   * GDD §7.1: Upgrading cities scales the cityBonus component of the max population formula.
   * Tier progression: town → city → capital (capital is max).
   */
  upgradeCity(factionId, cityId) {
    const faction = this.state.factions.get(factionId);
    if (!faction) return false;

    const city = this.state.cities.find(c => c.id === cityId && c.factionId === factionId);
    if (!city) return false;

    const cost = CITY_UPGRADE_COSTS[city.tier];
    if (!cost) return false; // Already at max tier

    // Check if already being upgraded
    if (this.upgradeQueue.some(j => j.cityId === cityId)) return false;

    // Check affordability
    if (faction.gold < cost.gold) return false;

    // Deduct cost
    faction.gold -= cost.gold;

    const tierOrder = ['town', 'city', 'capital'];
    const currentIdx = tierOrder.indexOf(city.tier);
    const nextTier = tierOrder[currentIdx + 1];
    if (!nextTier) return false;

    this.upgradeQueue.push({
      factionId,
      cityId,
      fromTier: city.tier,
      toTier: nextTier,
      remainingTicks: cost.ticks,
    });

    this.eventBus.emit(Events.CITY_UPGRADE_STARTED, {
      factionId,
      cityId,
      x: city.x,
      y: city.y,
      fromTier: city.tier,
      toTier: nextTier,
      completionTick: this.state.currentTick + cost.ticks,
    });

    return true;
  }

  /**
   * Get all active buildings of a certain type for a faction.
   */
  getBuildingsByType(factionId, type) {
    return this.state.buildings.filter(
      b => b.factionId === factionId && b.type === type && b.isActive
    );
  }

  /**
   * Get the total energy consumed/produced for a faction.
   */
  getEnergyBalance(factionId) {
    let production = 0;
    let consumption = 0;

    for (const b of this.state.buildings) {
      if (b.factionId !== factionId || !b.isActive) continue;
      const def = BUILDINGS[b.type];
      if (!def) continue;

      // Energy production
      if (def.energyOutput) {
        let mod = 1.0;
        if (def.weatherMod) {
          // Apply weather modifiers
          if (def.weatherMod[this.state.weather]) {
            mod = def.weatherMod[this.state.weather];
          } else if (def.weatherMod[this.state.season]) {
            mod = def.weatherMod[this.state.season];
          }
        }
        production += def.energyOutput * mod;
      }

      // Energy consumption
      if (def.energyUse) {
        consumption += def.energyUse;
      }
    }

    return { production, consumption, net: production - consumption };
  }
}
