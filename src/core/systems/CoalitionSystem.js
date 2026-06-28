import { BaseSystem } from "./BaseSystem.js";
import { ALLIANCE_DURATION_SEC } from "../config/constants.js";

export class CoalitionSystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.lastCheck = 0;
    this.checkInterval = 20 * 5; // every 5 seconds
  }

  tick(currentTick) {
    if (currentTick - this.lastCheck < this.checkInterval) return;
    this.lastCheck = currentTick;

    // Find dominant faction by tile count
    let leader = null;
    let maxTiles = 0;
    let totalTiles = 0;
    for (const f of this.state.factions.values()) {
      totalTiles += f.totalTilesOwned || 0;
      if ((f.totalTilesOwned || 0) > maxTiles) {
        maxTiles = f.totalTilesOwned || 0;
        leader = f;
      }
    }

    if (!leader) return;

    const leaderPct = totalTiles > 0 ? maxTiles / totalTiles : 0;

    // If leader is not too dominant (<15% margin), try to form coalitions of small neighbors
    if (leaderPct < 0.15) {
      // For each small faction, if it's adjacent to leader and not allied, form alliance
      for (const f of this.state.factions.values()) {
        if (f.id === leader.id) continue;
        if ((f.totalTilesOwned || 0) < maxTiles * 0.5) {
          // create alliance if not exists
          const hasAlliance = Array.from(this.state.alliances.values()).some(
            (a) => {
              return (
                (a.faction1Id === f.id && a.faction2Id === leader.id) ||
                (a.faction1Id === leader.id && a.faction2Id === f.id)
              );
            },
          );
          if (!hasAlliance) {
            this.state.createAlliance(f.id, leader.id);
          }
        }
      }
    }
  }
}
