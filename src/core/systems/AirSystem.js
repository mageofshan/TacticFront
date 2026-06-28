import { BaseSystem } from './BaseSystem.js';
import { AIRCRAFT_COMBAT_BONUS, CARRIER_AIRCRAFT_BONUS } from '../config/constants.js';
import { distance } from '../utils/helpers.js';

export class AirSystem extends BaseSystem {
  tick(currentTick) {
    if (currentTick % 10 === 0) { // Every 0.5s
      this.assignAircraft();
    }
  }

  assignAircraft() {
    for (const faction of this.state.factions.values()) {
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      // Find all airbases owned by this faction
      const airbases = this.state.buildings.filter(
        b => b.type.startsWith('airbase') && b.factionId === faction.id && b.isActive
      );

      // Calculate total aircraft capacity
      let totalAircraft = 0;
      for (const base of airbases) {
        const level = base.type === 'airbase_1' ? 1 : base.type === 'airbase_2' ? 2 : 3;
        const capacity = level === 1 ? 4 : level === 2 ? 7 : 10;
        totalAircraft += capacity;
      }

      if (totalAircraft === 0) continue;

      // Find armies to attach aircraft to based on air priority
      const armies = Array.from(this.state.armies.values()).filter(
        a => a.factionId === faction.id && a.status !== 'battling'
      );

      if (armies.length === 0) continue;

      // Distribute aircraft among armies
      // Priority: based on airPriority setting ('balanced', 'offensive', 'defensive')
      const priority = faction.airPriority || 'balanced';

      let sortedArmies;
      if (priority === 'offensive') {
        sortedArmies = armies.filter(a => a.isOffensive).concat(armies.filter(a => !a.isOffensive));
      } else if (priority === 'defensive') {
        sortedArmies = armies.filter(a => !a.isOffensive).concat(armies.filter(a => a.isOffensive));
      } else {
        // Balanced: sort by troop count (more troops = higher priority)
        sortedArmies = [...armies].sort((a, b) => b.troopCount - a.troopCount);
      }

      // Distribute aircraft
      let remaining = totalAircraft;
      for (const army of sortedArmies) {
        if (remaining <= 0) break;
        const assign = Math.min(remaining, Math.ceil(totalAircraft / sortedArmies.length));
        army.aircraftAttached = (army.aircraftAttached || 0) + assign;
        remaining -= assign;
      }
    }
  }

  /**
   * Get air combat bonus for a specific army
   */
  getAirCombatBonus(army) {
    const attached = army.aircraftAttached || 0;
    if (attached <= 0) return 1.0;
    return 1 + attached * AIRCRAFT_COMBAT_BONUS;
  }

  /**
   * Get carrier-based air bonus for a fleet
   */
  getCarrierAirBonus(fleet) {
    const carriers = fleet.carrierCount || 0;
    if (carriers <= 0) return 1.0;
    return 1 + carriers * CARRIER_AIRCRAFT_BONUS;
  }
}
