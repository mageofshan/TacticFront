import { BaseSystem } from './BaseSystem.js';
import { ARMY_BASE_SPEED, TERRAIN_MOVE_MOD, SEASON_MODS, WEATHER_MODS, CHUNK_SIZE } from '../config/constants.js';
import { distance, angle, clamp } from '../utils/helpers.js';

export class ArmySystem extends BaseSystem {
  tick(currentTick) {
    for (const army of this.state.armies.values()) {
      if (army.status === 'moving' || army.status === 'retreating') {
        this.moveArmy(army);
      }
    }
  }

  moveArmy(army) {
    const dist = distance(army.x, army.y, army.targetX, army.targetY);
    if (dist <= 0.1) {
      army.x = army.targetX;
      army.y = army.targetY;
      army.status = 'holding';
      return;
    }

    // Calculate speed modifiers
    const terrain = this.state.getTerrain(army.x, army.y);
    const terrainMod = TERRAIN_MOVE_MOD[terrain] || 1.0;
    
    let weatherMod = 1.0;
    if (this.state.season === 'winter') weatherMod += (SEASON_MODS.winter.snowMove || 0);
    if (this.state.weather === 'blizzard') weatherMod += (WEATHER_MODS.blizzard.allMovement || 0);
    
    // GDD Base speed: 0.8 tiles/tick on flat
    let speed = ARMY_BASE_SPEED * terrainMod * Math.max(0.1, weatherMod);

    if (army.status === 'retreating') {
      speed *= 1.5; // Retreats are faster
    }

    const ratio = Math.min(1, speed / dist);
    army.x += (army.targetX - army.x) * ratio;
    army.y += (army.targetY - army.y) * ratio;
  }

  issueMoveOrder(armyId, tx, ty) {
    const army = this.state.armies.get(armyId);
    if (army && army.status !== 'battling') {
      army.targetX = tx;
      army.targetY = ty;
      army.status = 'moving';
    }
  }

  issueRetreatOrder(armyId, tx, ty) {
    const army = this.state.armies.get(armyId);
    if (army) {
      army.targetX = tx;
      army.targetY = ty;
      army.status = 'retreating';
      army.battleId = null; // Detach from battle
    }
  }
}
