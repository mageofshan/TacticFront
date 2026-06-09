import { BaseSystem } from './BaseSystem.js';

export class VictorySystem extends BaseSystem {
  tick(currentTick) {
    if (currentTick % 20 === 0) { // Check every second
      this.checkVictory();
    }
  }

  checkVictory() {
    for (const faction of this.state.factions.values()) {
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      const totalTiles = this.state.mapWidth * this.state.mapHeight;
      const ownershipRatio = faction.totalTilesOwned / totalTiles;

      if (ownershipRatio >= 0.90) {
        this.state.winner = faction.id;
        this.state.winCondition = 'Domination';
      }
      
      if (faction.gold >= 500000 && faction.activePorts >= 5) { // missing trade partners check
        this.state.winner = faction.id;
        this.state.winCondition = 'Economic';
      }
    }

    // Last standing check
    if (this.state.factions.size - this.state.eliminatedFactions.size === 1) {
      for (const faction of this.state.factions.values()) {
        if (!this.state.eliminatedFactions.has(faction.id)) {
          this.state.winner = faction.id;
          this.state.winCondition = 'Military';
        }
      }
    }
  }
}
