import { BaseSystem } from './BaseSystem.js';
import { TICK_RATE } from '../config/constants.js';

export class EconomySystem extends BaseSystem {
  tick(currentTick) {
    if (currentTick % TICK_RATE === 0) {
      this.updateEconomy();
    }
  }

  updateEconomy() {
    for (const faction of this.state.factions.values()) {
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      // Reset dynamic values
      let energyProduction = 0;
      let energyConsumption = 0;
      let goldIncome = 0;
      let faithIncome = 0;
      let scienceIncome = 0;
      let civicIncome = 0;

      // Sum up building effects
      const buildings = this.state.buildings.filter(b => b.factionId === faction.id && b.isActive);
      for (const b of buildings) {
        if (b.type === 'coal_plant') energyProduction += 70;
        if (b.type === 'solar_farm') {
          let mod = 1.0;
          if (this.state.season === 'summer') mod = 1.5;
          if (this.state.season === 'winter') mod = 0.5;
          energyProduction += 35 * mod;
        }
        if (b.type === 'market') goldIncome += 28;
        if (b.type === 'science_lab') { scienceIncome += 18; energyConsumption += 30; }
        // ... extend for all buildings based on BuildingData
      }

      faction.energyProduction = energyProduction;
      faction.energyConsumption = energyConsumption;

      // Update energy reserve
      faction.energy += (energyProduction - energyConsumption) / 60; // per second rate

      // Update other resources
      faction.gold += goldIncome / 60;
      faction.sciencePoints += scienceIncome / 60;
      faction.faithPoints += faithIncome / 60;
      faction.civicPoints += civicIncome / 60;
    }
  }
}
