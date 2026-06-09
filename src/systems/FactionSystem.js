import { BaseSystem } from "./BaseSystem.js";
import {
  TICK_RATE,
  POP_GROWTH_RATES,
  STARTING_GOLD,
  GOLD_PER_WORKER_MIN,
} from "../config/constants.js";
import { Events } from "../engine/EventBus.js";

export class FactionSystem extends BaseSystem {
  tick(currentTick) {
    if (currentTick % TICK_RATE === 0) {
      this.updatePerSecond();
    }
  }

  updatePerSecond() {
    for (const faction of this.state.factions.values()) {
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      // 1. Calculate base population growth
      const growthRate =
        POP_GROWTH_RATES[faction.workerRatio.toFixed(2)] || 2.0;
      let popGrowth = growthRate;

      // Weather modifiers
      if (this.state.season === "spring") popGrowth *= 1.1;
      // Farm bonus etc applied in EconomySystem

      faction.population += popGrowth;

      // 2. Base Gold Income (workers)
      const workers = faction.population * faction.workerRatio;
      // GDD: Gold/min = population × worker_ratio × 0.045
      // Which means Gold/sec = (workers * 0.045) / 60
      const goldPerSec = (workers * GOLD_PER_WORKER_MIN) / 60;
      faction.gold += goldPerSec;

      // 3. Troop generation (simple MVP formula)
      // Derived from GDD table: troops/sec ≈ population * (1 - workerRatio) * 0.004
      const troopPerSec =
        faction.population * (1 - faction.workerRatio) * 0.004;
      faction.totalTroops = (faction.totalTroops || 0) + troopPerSec;

      // Update total troops
      faction.offensiveTroops = faction.totalTroops * faction.offensiveRatio;
      faction.defensiveTroops =
        faction.totalTroops * (1 - faction.offensiveRatio);

      this.eventBus.emit(Events.RESOURCE_CHANGED, { factionId: faction.id });
    }
  }

  setWorkerRatio(factionId, ratio) {
    const faction = this.state.factions.get(factionId);
    if (faction) {
      faction.workerRatio = Math.max(0.1, Math.min(0.8, ratio)); // Clamp between 0.1 and 0.8
    }
  }

  setOffensiveRatio(factionId, ratio) {
    const faction = this.state.factions.get(factionId);
    if (faction) {
      faction.offensiveRatio = Math.max(0, Math.min(1, ratio));
    }
  }

  setArmyMode(factionId, mode) {
    const faction = this.state.factions.get(factionId);
    if (faction && ["concentrated", "balanced", "dispersed"].includes(mode)) {
      faction.armyMode = mode;
    }
  }
}
