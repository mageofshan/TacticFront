// ═══════════════════════════════════════════════════════════════
// NATION AI — Higher-level strategic AI decisions
// ═══════════════════════════════════════════════════════════════

import { Events } from "../engine/EventBus.js";
import { BUILDING_DEFS } from "../config/buildingData.js";

export class NationAI {
  constructor(state, eventBus) {
    this.state = state;
    this.eventBus = eventBus;
  }

  tick(currentTick) {
    // Strategic AI runs every 100 ticks
    if (currentTick % 100 !== 0) return;

    for (const faction of this.state.factions.values()) {
      if (!faction.botType) continue;

      // Attempt to build structures if affordable
      this._tryBuild(faction, currentTick);
    }
  }

  _tryBuild(faction, currentTick) {
    const gold = faction.gold || 0;

    // Find a building we can afford and haven't reached limits for
    const candidates = BUILDING_DEFS.filter((def) => {
      if (def.cost > gold) return false;
      if (def.unique) {
        const built = (this.state.buildings || []).filter(
          (b) => b.type === def.type && b.factionId === faction.id,
        );
        if (built.length > 0) return false;
      }
      return true;
    });

    if (candidates.length === 0) return;

    // Pick a random candidate
    const def = candidates[Math.floor(Math.random() * candidates.length)];

    // Find a tile we own to build on
    const { x, y } = this._findOwnedTile(faction);
    if (x === -1) return;

    this.eventBus.emit(Events.BUILD_REQUEST, {
      type: def.type,
      x,
      y,
      factionId: faction.id,
    });
  }

  _findOwnedTile(faction) {
    // Search near spawn for an owned tile
    const cx = faction.spawnX || 0;
    const cy = faction.spawnY || 0;
    const searchRadius = 30;

    for (let tries = 0; tries < 200; tries++) {
      const rx = cx + Math.floor(Math.random() * searchRadius * 2) - searchRadius;
      const ry = cy + Math.floor(Math.random() * searchRadius * 2) - searchRadius;

      if (rx < 0 || rx >= this.state.mapWidth || ry < 0 || ry >= this.state.mapHeight)
        continue;

      if (this.state.getTileOwnerIndex(rx, ry) === faction.factionIndex) {
        return { x: rx, y: ry };
      }
    }

    return { x: -1, y: -1 };
  }
}