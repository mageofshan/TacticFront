import { BaseSystem } from './BaseSystem.js';

export class BuildingSystem extends BaseSystem {
  tick(currentTick) {
    // Handling construction times and periodic outputs
  }

  placeBuilding(factionId, x, y, type) {
    const b = this.state.createBuilding(factionId, x, y, type);
    // Deduct cost
    // We would look up buildingData.js here
    return b;
  }
}
