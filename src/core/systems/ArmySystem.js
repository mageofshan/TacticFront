// ═══════════════════════════════════════════════════════════════════
// ARMY SYSTEM — Front-based army management
// No pixel-by-pixel movement. Armies are deployed at the front
// line (border with enemy/unowned territory) and stay there.
// Unclaimed territory expands via TerritorySystem wave propagation;
// enemy territory is captured through battle resolution.
// ═══════════════════════════════════════════════════════════════════

import { BaseSystem } from './BaseSystem.js';

export class ArmySystem extends BaseSystem {
  tick(currentTick) {
    // Armies hold position at the front. They do NOT move pixel-by-pixel.
    // Retreating armies move back toward spawn (only path-based movement).
    for (const army of this.state.armies.values()) {
      if (army.status === 'retreating') {
        this.moveRetreat(army);
      }
    }
  }

  /**
   * Move a retreating army back toward its faction spawn.
   * This is the only path-based movement — pulling back, not attacking.
   */
  moveRetreat(army) {
    const faction = this.state.factions.get(army.factionId);
    if (!faction) return;

    const dx = faction.spawnX - army.x;
    const dy = faction.spawnY - army.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist <= 1) {
      army.x = faction.spawnX;
      army.y = faction.spawnY;
      army.status = 'holding';
      return;
    }

    // Retreat speed: 2 tiles per tick (faster than old advance)
    const speed = Math.min(2, dist);
    army.x += (dx / dist) * speed;
    army.y += (dy / dist) * speed;
  }

  /**
   * Deploy an army to the front line nearest to (targetX, targetY).
   * Instead of walking a path, the army appears at the front.
   * If the army was in battle, it disengages first.
   */
  issueMoveOrder(armyId, targetX, targetY) {
    const army = this.state.armies.get(armyId);
    if (!army || army.status === 'battling') return;

    // Find nearest front-line tile for this faction near the target
    const front = this.state.findNearestFrontTile(army.factionId, targetX, targetY);
    if (front) {
      army.x = front.x;
      army.y = front.y;
      army.targetX = front.x;
      army.targetY = front.y;
      army.status = 'holding';
    }
  }

  /**
   * Retreat an army back to spawn or a safe position.
   */
  issueRetreatOrder(armyId, tx, ty) {
    const army = this.state.armies.get(armyId);
    if (!army) return;

    if (tx !== undefined && ty !== undefined) {
      army.targetX = tx;
      army.targetY = ty;
    } else {
      // Default: retreat to faction spawn
      const faction = this.state.factions.get(army.factionId);
      if (faction) {
        army.targetX = faction.spawnX;
        army.targetY = faction.spawnY;
      }
    }
    army.battleId = null;
    army.status = 'retreating';
  }
}
