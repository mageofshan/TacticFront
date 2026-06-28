// ═══════════════════════════════════════════════════════════════
// SIMPLE BOT AI — Basic AI that deploys armies to the front
// Attacks emerge from the front line, not from spawn along a path
// ═══════════════════════════════════════════════════════════════

import { Events } from "../engine/EventBus.js";
import { randInt } from "../utils/helpers.js";
import { SIMPLE_BOT_TICK_INTERVAL } from "../config/constants.js";

export class SimpleBotAI {
  constructor(state, eventBus) {
    this.state = state;
    this.eventBus = eventBus;
  }

  tick(currentTick) {
    if (currentTick % SIMPLE_BOT_TICK_INTERVAL !== 0) return;

    for (const faction of this.state.factions.values()) {
      if (faction.botType !== "simple") continue;
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      const availableTroops = Math.floor(faction.totalTroops || 0);
      if (availableTroops > 500 && Math.random() < 0.6) {
        const send = Math.max(100, Math.floor(availableTroops * 0.25));

        // Pick a random point on the map as target
        const tx = randInt(0, Math.max(0, this.state.mapWidth - 1));
        const ty = randInt(0, Math.max(0, this.state.mapHeight - 1));

        // Create army at the front line nearest to target (not at spawn)
        const army = this.state.createArmy(
          faction.id,
          faction.spawnX,
          faction.spawnY,
          send,
          true,      // isOffensive
          tx, ty,    // target — places at front nearest to here
        );
        army.status = "holding";

        faction.totalTroops = Math.max(0, faction.totalTroops - send);
        this.eventBus.emit(Events.ARMY_SPAWNED, { armyId: army.id });
      }

      if (Math.random() < 0.05) {
        faction.workerRatio = Math.max(
          0.2,
          Math.min(0.8, faction.workerRatio + (Math.random() * 0.08 - 0.04)),
        );
      }
    }
  }
}
