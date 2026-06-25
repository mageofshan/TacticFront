// ═══════════════════════════════════════════════════════════════
// SIMPLE BOT AI — Basic faction AI for expansion and building
// ═══════════════════════════════════════════════════════════════

export class SimpleBotAI {
  constructor(state, eventBus) {
    this.state = state;
    this.eventBus = eventBus;
  }

  tick(currentTick) {
    // Simple AI runs every 30 ticks
    if (currentTick % 30 !== 0) return;

    for (const faction of this.state.factions.values()) {
      if (!faction.botType) continue; // skip player

      // Simple AI: adjust ratios occasionally
      if (currentTick % 120 === 0) {
        // Vary worker ratio between 0.3 and 0.6
        faction.workerRatio = 0.3 + Math.random() * 0.3;
        // Vary offense ratio between 0.3 and 0.7
        faction.offensiveRatio = 0.3 + Math.random() * 0.4;
      }

      // Simple AI: pick a random attack target occasionally
      if (currentTick % 240 === 0 && Math.random() < 0.5) {
        // Find a random enemy tile to target
        const targets = [];
        for (const other of this.state.factions.values()) {
          if (other.id === faction.id) continue;
          if (other.spawnX && other.spawnY) {
            targets.push({ x: other.spawnX, y: other.spawnY });
          }
        }
        if (targets.length > 0) {
          const t = targets[Math.floor(Math.random() * targets.length)];
          faction.attackTargetX = t.x;
          faction.attackTargetY = t.y;
        }
      }
    }
  }
}