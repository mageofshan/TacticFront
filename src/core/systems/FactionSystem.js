import { BaseSystem } from "./BaseSystem.js";
import {
  TICK_RATE,
  POP_GROWTH_RATES,
  GOLD_PER_WORKER_MIN,
  POP_BASE_EXPONENT,
  POP_BASE_SCALE,
  POP_BASE_FLOOR,
  CITY_POPULATION_INCREASE,
  POP_OPTIMAL_RATIO,
  POP_OPTIMAL_GROWTH_BONUS,
  CITY_TIER_LEVELS,
} from "../config/constants.js";
import { Events } from "../engine/EventBus.js";

export class FactionSystem extends BaseSystem {
  /**
   * Compute the maximum population a faction can sustain.
   * GDD: basePop = (numTilesOwned)^0.6 × 1000 + 50,000,000
   *       cityBonus = sum(CityLevels) × 25,000
   */
  computeMaxPopulation(faction) {
    const tiles = Math.max(1, faction.totalTilesOwned || 0);
    const basePop = Math.pow(tiles, POP_BASE_EXPONENT) * POP_BASE_SCALE + POP_BASE_FLOOR;

    // Sum city level bonuses from owned cities
    let cityLevelSum = 0;
    for (const city of this.state.cities) {
      if (city.factionId === faction.id) {
        const level = CITY_TIER_LEVELS[city.tier] || 1;
        cityLevelSum += level;
      }
    }
    const cityBonus = cityLevelSum * CITY_POPULATION_INCREASE;

    return basePop + cityBonus;
  }

  /**
   * Compute shield indicator value (troop density).
   * GDD: shieldValue = round(defendingTroops / numTilesOwned × 10)
   */
  computeShieldValue(faction) {
    const tiles = Math.max(1, faction.totalTilesOwned || 0);
    return Math.round((faction.defensiveTroops || 0) / tiles * 10);
  }

  tick(currentTick) {
    if (currentTick % TICK_RATE === 0) {
      this.updatePerSecond();
    }
  }

  updatePerSecond() {
    for (const faction of this.state.factions.values()) {
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      // 1. Compute population cap and apply growth
      const maxPop = this.computeMaxPopulation(faction);

      // Base growth rate scales with worker ratio
      let growthRate = 4.0 * faction.workerRatio;

      // Optimal growth bonus: if we're near 50% of max capacity, reproduction accelerates
      const capacityRatio = maxPop > 0 ? faction.population / maxPop : 0;
      const optimalFactor = 1 + POP_OPTIMAL_GROWTH_BONUS * (1 - Math.abs(capacityRatio - POP_OPTIMAL_RATIO) / POP_OPTIMAL_RATIO);
      growthRate *= Math.max(0.5, optimalFactor);

      // Weather modifiers
      if (this.state.season === "spring") growthRate *= 1.1;

      // Clamp population so it does not exceed the cap
      let popGrowth = growthRate;
      if (faction.population + popGrowth > maxPop) {
        popGrowth = Math.max(0, maxPop - faction.population);
      }
      faction.population += popGrowth;

      // 2. Base Gold Income (workers)
      const workers = faction.population * faction.workerRatio;
      // GDD: Gold/sec = (workers * 0.045) / 60
      const goldPerSec = (workers * GOLD_PER_WORKER_MIN) / 60;
      faction.gold += goldPerSec;

      // 3. Dynamic Troop & Role Distribution
      faction.totalTroops = faction.population * (1 - faction.workerRatio);
      faction.offensiveTroops = faction.totalTroops * faction.offensiveRatio;
      faction.defensiveTroops = faction.totalTroops * (1 - faction.offensiveRatio);

      // 4. Shield value (troop density)
      faction.shieldValue = this.computeShieldValue(faction);

      // 5. Track max population for UI
      faction.maxPopulation = maxPop;

      this.eventBus.emit(Events.RESOURCE_CHANGED, { factionId: faction.id });
    }
  }

  setWorkerRatio(factionId, ratio) {
    const faction = this.state.factions.get(factionId);
    if (faction) {
      faction.workerRatio = Math.max(0, Math.min(1, ratio)); // Clamp between 0.0 and 1.0
    }
  }

  setOffensiveRatio(factionId, ratio) {
    const faction = this.state.factions.get(factionId);
    if (faction) {
      faction.offensiveRatio = Math.max(0, Math.min(1, ratio)); // Clamp between 0.0 and 1.0
    }
  }

  setArmyMode(factionId, mode) {
    const faction = this.state.factions.get(factionId);
    if (faction && ["concentrated", "balanced", "dispersed"].includes(mode)) {
      faction.armyMode = mode;
    }
  }
}
