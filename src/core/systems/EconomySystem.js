// ═══════════════════════════════════════════════════════════════
// ECONOMY SYSTEM — Phase 4.6
// Processes all building types from buildingData, resource chains,
// energy surplus/deficit, building upkeep, and per-second rates.
// ═══════════════════════════════════════════════════════════════

import { BaseSystem } from './BaseSystem.js';
import { BUILDINGS } from '../config/buildingData.js';
import {
  TICK_RATE,
  ENERGY_SURPLUS_THRESHOLD,
  ENERGY_SURPLUS_BONUS,
  ENERGY_DEFICIT_MILD,
  ENERGY_DEFICIT_CRITICAL,
  ENERGY_CRITICAL_COMBAT_PENALTY,
  TROOP_UPKEEP_PER_MIN,
  BUILDING_UPKEEP_RATE,
} from '../config/constants.js';
import { Events } from '../engine/EventBus.js';

// ─── Field mapping: building definition → faction property ───────────
// Unconditional outputs (always applied, no resource inputs required)
const OUTPUT_FIELDS = {
  goldOutput:       'gold',
  scienceOutput:    'sciencePoints',
  faithOutput:      'faithPoints',
  civicOutput:      'civicPoints',
  ironOutput:       'iron',
  woodOutput:       'wood',
  coalOutput:       'coal',
  gunpowderOutput:  'gunpowder',
  moraleOutput:     'morale',
};

export class EconomySystem extends BaseSystem {
  /**
   * Called every tick by the game engine.
   * Runs the full economy update once per second.
   */
  tick(currentTick) {
    if (currentTick % TICK_RATE === 0) {
      this.updateEconomy(currentTick);
    }
  }

  // ═════════════════════════════════════════════════════════════════
  // MAIN ECONOMY UPDATE — runs at 1 Hz (every TICK_RATE ticks)
  // ═════════════════════════════════════════════════════════════════
  updateEconomy(currentTick) {
    const scale = 1 / 60; // buildingData values are per-minute → per-second

    for (const faction of this.state.factions.values()) {
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      // ── Per-faction accumulators ────────────────────────────
      let energyProduction = 0;
      let energyConsumption = 0;

      // Reset per-tick modifiers that get accumulated across buildings
      delete faction.tradeGoldBonus;
      faction.troopGenBonus = 0;
      faction.goldPenalty = 0;
      faction.energySurplusBonus = 0;
      faction.energyDeficitPenalty = 0;
      faction.energyCriticalPenalty = 0;
      faction.healBonus = 0;

      // Gather active, non-offline buildings
      const buildings = this.state.buildings.filter(b =>
        b.factionId === faction.id &&
        b.isActive &&
        (!b.offlineUntilTick || b.offlineUntilTick <= this.state.currentTick)
      );

      // ──────────────────────────────────────────────────────────
      // PASS 1: Process each building's contributions
      // ──────────────────────────────────────────────────────────
      for (const b of buildings) {
        const def = BUILDINGS[b.type];
        if (!def) continue;

        // ── 1. ENERGY PRODUCTION (with weather / season mods) ──
        if (def.energyOutput) {
          let mod = 1.0;
          if (def.weatherMod) {
            // Check weather first, then fall back to season
            if (this.state.weather && def.weatherMod[this.state.weather] !== undefined) {
              mod = def.weatherMod[this.state.weather];
            } else if (this.state.season && def.weatherMod[this.state.season] !== undefined) {
              mod = def.weatherMod[this.state.season];
            }
          }
          energyProduction += def.energyOutput * mod;
        }

        // ── 2. ENERGY CONSUMPTION ──────────────────────────────
        if (def.energyUse) {
          energyConsumption += def.energyUse;
        }

        // ── 3. UNCONDITIONAL RESOURCE OUTPUTS ──────────────────
        // gold, science, faith, civic, iron, wood, coal, gunpowder, morale
        for (const [field, prop] of Object.entries(OUTPUT_FIELDS)) {
          if (def[field]) {
            const amount = def[field] * scale;
            if (prop === 'morale') {
              faction.morale = Math.min(100, (faction.morale || 0) + amount);
            } else {
              faction[prop] += amount;
            }
          }
        }

        // ── 4. POPULATION OUTPUT (Farm, with spring bonus) ────
        if (def.popOutput) {
          let popMod = 1.0;
          if (this.state.season === 'spring' && def.springBonus) {
            popMod += def.springBonus;
          }
          faction.population += def.popOutput * scale * popMod;
        }

        // ── 5. MARKET — gold + trade route bonus ───────────────
        if (b.type === 'market' && def.tradeRouteBonus) {
          faction.gold += def.tradeRouteBonus * (faction.tradeRoutes || 0) * scale;
        }

        // ── 6. TAX OFFICE — gold per owned region ──────────────
        if (b.type === 'tax_office' && def.goldPerRegion) {
          faction.gold += def.goldPerRegion * (faction.totalTilesOwned || 0) * scale;
        }

        // ── 7. CUSTOMS HOUSE — trade gold bonus (modifier, not per-sec income) ──
        if (b.type === 'customs_house' && def.tradeGoldBonus) {
          faction.tradeGoldBonus = (faction.tradeGoldBonus || 1.0) + def.tradeGoldBonus;
        }

        // ── 8. TITHE COLLECTOR — faith-based gold income ───────
        if (b.type === 'tithe_collector' && def.faithToGoldRatio) {
          const goldFromFaith = ((faction.faithPoints || 0) / def.faithToGoldRatio) * scale;
          faction.gold += goldFromFaith;
        }

        // ── 9. WAR ECONOMY BUREAU — troop gen bonus / gold penalty ──
        if (b.type === 'war_economy_bureau') {
          if (def.troopGenBonus) faction.troopGenBonus += def.troopGenBonus;
          if (def.goldPenalty) faction.goldPenalty += def.goldPenalty;
        }

        // ── 10. KEEP — defensive troop output, heal bonus ──────
        if (b.type === 'keep') {
          if (def.healBonus) faction.healBonus = Math.max(faction.healBonus || 0, def.healBonus);
        }

        // ═══════════════════════════════════════════════════════
        // RESOURCE CHAIN BUILDINGS (conditional on inputs)
        // ═══════════════════════════════════════════════════════

        // ── 11. IRON-BASED PROCESSING ──────────────────────────
        // Foundry:   ironInput → processedIronOutput + weaponsOutput
        // Blast Furnace: ironInput → steelOutput
        if (def.ironInput) {
          const needed = def.ironInput * scale;
          if ((faction.iron || 0) >= needed) {
            faction.iron -= needed;
            if (def.processedIronOutput) faction.iron += def.processedIronOutput * scale;
            if (def.weaponsOutput) faction.weapons += def.weaponsOutput * scale;
            if (def.steelOutput) faction.steel += def.steelOutput * scale;
          }
        }

        // ── 12. STEEL-BASED PROCESSING ─────────────────────────
        // Rolling Mill: steelInput → refinedSteelOutput
        if (def.steelInput) {
          const needed = def.steelInput * scale;
          if ((faction.steel || 0) >= needed) {
            faction.steel -= needed;
            if (def.refinedSteelOutput) faction.refinedSteel += def.refinedSteelOutput * scale;
          }
        }

        // ── 13. ROBOTICS LAB — steel → circuits ────────────────
        if (b.type === 'robotics_lab') {
          const steelCost = 3 * scale;   // consume 3 steel per second
          const circuitYield = (def.droneOutput || 2) * scale;
          if ((faction.steel || 0) >= steelCost) {
            faction.steel -= steelCost;
            faction.circuits += circuitYield;
          }
        }

        // ── 14. CRUSADE HALL — gold + faith → zealots ─────────
        if (b.type === 'crusade_hall') {
          const goldCost   = (def.goldConsume  || 40) * scale;
          const faithCost  = (def.faithConsume || 30) * scale;
          if ((faction.gold || 0) >= goldCost && (faction.faithPoints || 0) >= faithCost) {
            faction.gold -= goldCost;
            faction.faithPoints -= faithCost;
            const zealots = (def.zealotOutput || 8) * scale;
            faction.offensiveTroops += zealots;
            faction.totalTroops += zealots;
          }
        }

        // ═══════════════════════════════════════════════════════
        // TROOP OUTPUTS
        // ═══════════════════════════════════════════════════════

        // ── 15. BARRACKS / AUTO WAR FACTORY — generic troop output ──
        if (def.troopOutput) {
          const troops = def.troopOutput * scale;
          faction.totalTroops += troops;
          faction.offensiveTroops += troops * (faction.offensiveRatio || 0.5);
          faction.defensiveTroops += troops * (1 - (faction.offensiveRatio || 0.5));
        }

        // ── 16. KEEP — defensive troop output ─────────────────
        if (def.defTroopOutput) {
          const troops = def.defTroopOutput * scale;
          faction.defensiveTroops += troops;
          faction.totalTroops += troops;
        }

        // ── 17. ORDER COMMANDERY — holy knight output ─────────
        if (def.holyKnightOutput) {
          const knights = def.holyKnightOutput * scale;
          faction.offensiveTroops += knights;
          faction.totalTroops += knights;
        }

        // ── 18. BUILDING UPKEEP ───────────────────────────────
        // 15 % of goldCost per hour  →  (goldCost × 0.15) ÷ 3600 per second
        if (def.goldCost) {
          const upkeep = (def.goldCost * BUILDING_UPKEEP_RATE) / 3600;
          faction.gold -= upkeep;
        }
      }

      // ──────────────────────────────────────────────────────────
      // PASS 2: Post-processing (depends on accumulated values)
      // ──────────────────────────────────────────────────────────

      // ── 19. NATIONAL BANK — compound interest ────────────────
      // compoundInterval is in seconds, and we run at 1 Hz
      for (const b of buildings) {
        const def = BUILDINGS[b.type];
        if (!def || !def.compoundRate || !def.compoundInterval) continue;
        if (!b._economy_lastCompoundTick) {
          b._economy_lastCompoundTick = currentTick;
        }
        const elapsedSec = (currentTick - b._economy_lastCompoundTick) / TICK_RATE;
        if (elapsedSec >= def.compoundInterval) {
          const interest = (faction.gold || 0) * def.compoundRate;
          faction.gold += interest;
          b._economy_lastCompoundTick = currentTick;
        }
      }

      // ── 20. TROOP UPKEEP ────────────────────────────────────
      const troopUpkeep = (faction.totalTroops || 0) * TROOP_UPKEEP_PER_MIN * scale;
      faction.gold -= troopUpkeep;

      // ── 21. WAR ECONOMY BUREAU — global gold penalty ────────
      // goldPenalty is negative (e.g. -0.30 = -30 %)
      if (faction.goldPenalty) {
        faction.gold += faction.gold * faction.goldPenalty;   // subtract penalty
      }

      // ── 22. STORE ENERGY STATS ON FACTION ───────────────────
      faction.energyProduction   = energyProduction;
      faction.energyConsumption  = energyConsumption;

      // ── 23. UPDATE ENERGY RESERVE ───────────────────────────
      const energyNet = (energyProduction - energyConsumption) * scale;
      faction.energy = (faction.energy || 0) + energyNet;

      // ── 24. ENERGY SURPLUS / DEFICIT EFFECTS ───────────────
      if (energyConsumption > 0) {
        const ratio = (energyProduction - energyConsumption) / energyConsumption;
        if (ratio >= ENERGY_SURPLUS_THRESHOLD) {
          // Surplus > 20 % → +5 % production bonus
          faction.energySurplusBonus = ENERGY_SURPLUS_BONUS;
        } else if (ratio <= ENERGY_DEFICIT_CRITICAL) {
          // Critical deficit < -30 % → combat penalty -25 %
          faction.energyCriticalPenalty = ENERGY_CRITICAL_COMBAT_PENALTY;
        } else if (ratio <= ENERGY_DEFICIT_MILD) {
          // Mild deficit < -10 % → production penalty
          faction.energyDeficitPenalty = -0.10;
        }
      }

      // ── 25. FIRE RESOURCE CHANGED EVENT ─────────────────────
      this.eventBus.emit(Events.RESOURCE_CHANGED, { factionId: faction.id });
    }
  }
}
