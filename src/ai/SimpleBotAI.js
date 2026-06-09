import { Events } from "../engine/EventBus.js";
import { randInt } from "../utils/helpers.js";
import { SIMPLE_BOT_TICK_INTERVAL } from "../config/constants.js";

export class SimpleBotAI {
  constructor(state, eventBus) {
    this.state = state;
    this.eventBus = eventBus;
  }

  tick(currentTick) {
    // Rate limit AI actions
    if (currentTick % SIMPLE_BOT_TICK_INTERVAL !== 0) return;

    for (const faction of this.state.factions.values()) {
      if (faction.botType !== "simple") continue;
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      const availableTroops = Math.floor(faction.totalTroops || 0);
      // If they have at least some troops, occasionally spawn an army
      if (availableTroops > 500 && Math.random() < 0.6) {
        const send = Math.max(100, Math.floor(availableTroops * 0.25));
        const tx = randInt(0, Math.max(0, this.state.mapWidth - 1));
        const ty = randInt(0, Math.max(0, this.state.mapHeight - 1));

        const army = this.state.createArmy(
          faction.id,
          faction.spawnX,
          faction.spawnY,
          send,
          true,
        );
        army.targetX = tx;
        army.targetY = ty;
        army.status = "moving";

        faction.totalTroops = Math.max(0, faction.totalTroops - send);
        this.eventBus.emit(Events.ARMY_SPAWNED, { armyId: army.id });
      }

      // Slider fuzzing
      if (Math.random() < 0.05) {
        faction.workerRatio = Math.max(
          0.2,
          Math.min(0.8, faction.workerRatio + (Math.random() * 0.08 - 0.04)),
        );
      }
    }
  }
}
