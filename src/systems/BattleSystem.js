import { BaseSystem } from './BaseSystem.js';
import { 
  BATTLE_PROXIMITY_CHECK, MOMENTUM_DELTA_MAX, MOMENTUM_WIN_ATK, MOMENTUM_WIN_DEF, 
  TERRAIN_DEF_MOD, URBAN_COMBAT_PENALTY, OFFENSIVE_TROOP_MOD, DEFENSIVE_TROOP_MOD, GARRISON_TROOP_MOD,
  AIRCRAFT_COMBAT_BONUS
} from '../config/constants.js';
import { distance } from '../utils/helpers.js';
import { Events } from '../engine/EventBus.js';

export class BattleSystem extends BaseSystem {
  tick(currentTick) {
    this.detectProximityBattles();
    this.resolveActiveBattles();
  }

  detectProximityBattles() {
    const armies = Array.from(this.state.armies.values()).filter(a => a.status === 'moving' || a.status === 'holding');
    
    // O(n^2) proximity check (simplified since array is small for MVP, should use spatial grid later)
    for (let i = 0; i < armies.length; i++) {
      for (let j = i + 1; j < armies.length; j++) {
        const a1 = armies[i];
        const a2 = armies[j];

        // Skip if already in the same battle or from non-hostile factions
        if (a1.battleId && a1.battleId === a2.battleId) continue;
        if (!this.state.isHostile(a1.factionId, a2.factionId)) continue;

        const dist = distance(a1.x, a1.y, a2.x, a2.y);
        if (dist < (a1.influenceRadius + a2.influenceRadius)) {
          // Collision! Start or join battle
          if (a1.battleId && !a2.battleId) {
            this.joinBattle(a2, a1.battleId);
          } else if (!a1.battleId && a2.battleId) {
            this.joinBattle(a1, a2.battleId);
          } else if (!a1.battleId && !a2.battleId) {
            // New battle
            // Identify attacker vs defender based on whose territory it is
            const tile = this.state.getTile(a1.x, a1.y);
            let attacker = a1;
            let defender = a2;
            
            // If it's a2's territory, a1 is attacking
            if (tile && tile.owner > 0) {
              const ownerFaction = this.state.getFactionByIndex(tile.owner);
              if (ownerFaction && ownerFaction.id === a2.factionId) {
                attacker = a1; defender = a2;
              } else {
                attacker = a2; defender = a1;
              }
            }

            const bx = (a1.x + a2.x) / 2;
            const by = (a1.y + a2.y) / 2;
            
            const battle = this.state.createBattle(bx, by, [attacker.factionId], [defender.factionId]);
            a1.battleId = battle.id;
            a2.battleId = battle.id;
            a1.status = 'battling';
            a2.status = 'battling';
            
            this.eventBus.emit(Events.BATTLE_START, { battleId: battle.id });
          }
        }
      }
    }
  }

  joinBattle(army, battleId) {
    const battle = this.state.battles.get(battleId);
    if (!battle) return;
    
    // Check if they join attackers or defenders
    // For simplicity, if they are hostile to the defender, they join attacker
    if (this.state.isHostile(army.factionId, battle.defenderFactionIds[0])) {
      if (!battle.attackerFactionIds.includes(army.factionId)) {
        battle.attackerFactionIds.push(army.factionId);
      }
    } else {
      if (!battle.defenderFactionIds.includes(army.factionId)) {
        battle.defenderFactionIds.push(army.factionId);
      }
    }
    
    army.battleId = battle.id;
    army.status = 'battling';
  }

  resolveActiveBattles() {
    for (const battle of this.state.battles.values()) {
      if (battle.status !== 'active') continue;

      this.updateBattleStrength(battle);

      // Calculate momentum delta
      // GDD: momentumDelta = ((AtkStr - DefStr) / (AtkStr + DefStr)) × 0.05
      const totalStr = battle.attackerStrength + battle.defenderStrength;
      let delta = 0;
      if (totalStr > 0) {
        delta = ((battle.attackerStrength - battle.defenderStrength) / totalStr) * MOMENTUM_DELTA_MAX;
      }
      
      // Momentum goes from 0 to 1. (0 = attacker wins, 1 = defender wins)
      // Actually, if attacker > defender, delta is positive. 
      // But GDD says: NewMomentum <= 0.15 (attacker wins), >= 0.85 (defender wins)
      // So if attacker is stronger, momentum should go DOWN.
      // Let's invert the delta.
      delta = -delta; 
      
      battle.momentum = Math.max(0, Math.min(1, battle.momentum + delta));

      this.eventBus.emit(Events.BATTLE_TICK, { battleId: battle.id });

      // Check win conditions
      if (battle.momentum <= MOMENTUM_WIN_ATK) {
        this.resolveWin('attacker', battle);
      } else if (battle.momentum >= MOMENTUM_WIN_DEF) {
        this.resolveWin('defender', battle);
      }
    }
  }

  updateBattleStrength(battle) {
    let atkStr = 0;
    let defStr = 0;

    // Get terrain modifier at battle center
    const terrain = this.state.getTerrain(battle.x, battle.y);
    const defTerrainMod = TERRAIN_DEF_MOD[terrain] || 0;

    // We'll calculate base str from armies involved
    const armies = Array.from(this.state.armies.values()).filter(a => a.battleId === battle.id);
    
    for (const army of armies) {
      if (battle.attackerFactionIds.includes(army.factionId)) {
        // Attacker
        atkStr += army.troopCount * OFFENSIVE_TROOP_MOD;
        // Apply air bonus
        atkStr *= (1 + army.aircraftAttached * AIRCRAFT_COMBAT_BONUS);
      } else {
        // Defender
        defStr += army.troopCount * OFFENSIVE_TROOP_MOD; // if it's a mobile army defending
      }
    }

    // Apply terrain bonus to defenders
    defStr *= (1 + defTerrainMod);

    battle.attackerStrength = atkStr;
    battle.defenderStrength = defStr;
  }

  resolveWin(winner, battle) {
    battle.status = 'resolved';
    
    const loserFactions = winner === 'attacker' ? battle.defenderFactionIds : battle.attackerFactionIds;
    
    const armies = Array.from(this.state.armies.values()).filter(a => a.battleId === battle.id);
    
    for (const army of armies) {
      // Free them from battle
      army.battleId = null;
      
      if (loserFactions.includes(army.factionId)) {
        // Apply losses
        const momentumGap = Math.abs(battle.momentum - 0.5) * 2;
        const lossRate = 0.30 + (0.10 * momentumGap);
        army.troopCount = Math.max(0, Math.floor(army.troopCount * (1 - lossRate)));
        
        if (army.troopCount <= 0) {
          this.state.armies.delete(army.id);
        } else {
          // Issue retreat
          // Find nearest friendly tile (for MVP, just send them to their spawn or opposite direction)
          const faction = this.state.factions.get(army.factionId);
          if (faction) {
            army.targetX = faction.spawnX;
            army.targetY = faction.spawnY;
            army.status = 'retreating';
            army.retreatEndTick = this.state.currentTick + (15 * 20); // 15 sec
          }
        }
      } else {
        // Winners hold
        army.status = 'holding';
      }
    }
    
    this.eventBus.emit(Events.BATTLE_RESOLVE, { battleId: battle.id, winner });
  }
}
