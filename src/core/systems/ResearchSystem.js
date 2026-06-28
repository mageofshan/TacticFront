import { BaseSystem } from './BaseSystem.js';
import { TICK_RATE } from '../config/constants.js';
import { RESEARCH_NODES } from '../config/researchData.js';

export class ResearchSystem extends BaseSystem {
  tick(currentTick) {
    if (currentTick % TICK_RATE === 0) {
      this.updateResearch();
    }
  }

  updateResearch() {
    for (const faction of this.state.factions.values()) {
      const rp = this.state.research.get(faction.id);
      if (!rp || !rp.researching) continue;

      const node = RESEARCH_NODES[rp.researching];
      if (!node) continue;

      // Increment progress (1 tick = 1 second of progress in updateResearch since it's 1Hz)
      rp.progress += 1;

      // Apply action boost modifier dynamically if condition met (for MVP, standard duration)
      if (rp.progress >= node.durationSec) {
        rp.completed.add(node.id);
        rp.researching = null;
        rp.progress = 0;
        // Apply unlocks
      }
    }
  }

  startResearch(factionId, nodeId) {
    const rp = this.state.research.get(factionId);
    if (!rp || rp.researching) return false;

    const node = RESEARCH_NODES[nodeId];
    if (!node) return false;

    // Check cost
    const faction = this.state.factions.get(factionId);
    if (node.track === 'science' && faction.sciencePoints >= node.pointCost) {
      faction.sciencePoints -= node.pointCost;
      rp.researching = nodeId;
      rp.progress = 0;
      return true;
    }
    // Handle other tracks
    return false;
  }
}
