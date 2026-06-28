// ═══════════════════════════════════════════════════════════════════
// BATTLE SYSTEM — Front-based battle resolution
// Battles happen at the BORDER between hostile factions, not just
// where armies collide. The entire front is a battlefield.
// ──
// Two detection modes:
//   1. Border battles — hostile factions that share adjacent tiles
//   2. Proximity battles — armies that are near each other (legacy)
// ═══════════════════════════════════════════════════════════════════

import { BaseSystem } from './BaseSystem.js';
import {
  BATTLE_PROXIMITY_CHECK, MOMENTUM_DELTA_MAX, MOMENTUM_WIN_ATK, MOMENTUM_WIN_DEF,
  TERRAIN_DEF_MOD, OFFENSIVE_TROOP_MOD, DEFENSIVE_TROOP_MOD,
  AIRCRAFT_COMBAT_BONUS, TERRAIN,
} from '../config/constants.js';
import { distance } from '../utils/helpers.js';
import { Events } from '../engine/EventBus.js';

// Terrain loss modifiers (GDD §6)
const TERRAIN_LOSS_MOD = {
  [TERRAIN.GRASSLAND]: 0.90,
  [TERRAIN.FOREST]:    1.10,
  [TERRAIN.DESERT]:    1.00,
  [TERRAIN.SNOW]:      1.00,
  [TERRAIN.MOUNTAIN]:  1.30,
  [TERRAIN.RIVER]:     1.05,
};

// Defense post config (GDD §7.2)
const DEFENSE_POST_CASUALTY_MULT = 6.0;
const DEFENSE_POST_SPEED_REDUCTION = 0.34;
const DEFENSE_POST_RADIUS = 40;

const DIRS_4 = [[-1,0],[1,0],[0,-1],[0,1]];

export class BattleSystem extends BaseSystem {
  tick(currentTick) {
    this.detectBorderBattles();
    this.detectProximityBattles();
    this.resolveActiveBattles();
  }

  // ═══════════════════════════════════════════════════════════════
  // 1. BORDER BATTLES — The front IS the battlefield
  //    When two hostile factions' territories are adjacent,
  //    a battle exists along that border segment. Armies at the
  //    front contribute their strength to the nearest border battle.
  // ═══════════════════════════════════════════════════════════════

  detectBorderBattles() {
    // For every army at the front, check if it borders enemy territory
    for (const army of this.state.armies.values()) {
      if (army.status === 'retreating' || army.status === 'battling') continue;

      const ax = Math.floor(army.x);
      const ay = Math.floor(army.y);

      // Check 4 neighbors for enemy territory
      for (const [dx, dy] of DIRS_4) {
        const nx = ax + dx;
        const ny = ay + dy;
        if (nx < 0 || ny < 0 || nx >= this.state.mapWidth || ny >= this.state.mapHeight) continue;

        const nTile = this.state.getTile(nx, ny);
        if (!nTile || nTile.owner === 0) continue; // Unclaimed = no battle

        const neighborFaction = this.state.getFactionByIndex(nTile.owner);
        if (!neighborFaction) continue;
        if (!this.state.isHostile(army.factionId, neighborFaction.id)) continue;

        // Found a border with an enemy — ensure a battle exists
        this.ensureBorderBattle(army, neighborFaction.id, nx, ny);
      }
    }
  }

  /**
   * Create or join a border battle between two hostile factions at (bx, by).
   * Multiple armies on the same front contribute to the same battle.
   */
  ensureBorderBattle(army, enemyFactionId, bx, by) {
    // Check if there's already an active battle at this general location
    // involving these two factions
    const existingBattle = this.findBorderBattle(army.factionId, enemyFactionId, bx, by);
    if (existingBattle) {
      // Join if not already in
      if (army.battleId !== existingBattle.id) {
        army.battleId = existingBattle.id;
        army.status = 'battling';
      }
      return;
    }

    // Determine attacker/defender based on tile ownership
    const tile = this.state.getTile(bx, by);
    const attackerFaction = tile && tile.owner > 0
      ? this.state.getFactionByIndex(tile.owner)
      : null;

    let attackerIds, defenderIds;
    if (attackerFaction && attackerFaction.id === enemyFactionId) {
      // Enemy owns this tile — they are defending, army is attacking
      attackerIds = [army.factionId];
      defenderIds = [enemyFactionId];
    } else {
      // Army's faction owns the adjacent tile — army is defending
      attackerIds = [enemyFactionId];
      defenderIds = [army.factionId];
    }

    const battle = this.state.createBattle(bx, by, attackerIds, defenderIds);
    army.battleId = battle.id;
    army.status = 'battling';

    this.eventBus.emit(Events.BATTLE_START, { battleId: battle.id });
  }

  /**
   * Find an existing border battle between two factions near (bx, by).
   * Battles within 5 tiles of each other are considered the same front.
   */
  findBorderBattle(factionAId, factionBId, bx, by) {
    for (const battle of this.state.battles.values()) {
      if (battle.status !== 'active') continue;
      if (!battle.attackerFactionIds.includes(factionAId) &&
          !battle.defenderFactionIds.includes(factionAId)) continue;
      if (!battle.attackerFactionIds.includes(factionBId) &&
          !battle.defenderFactionIds.includes(factionBId)) continue;

      const dist = distance(battle.x, battle.y, bx, by);
      if (dist < 5) return battle; // Same front segment
    }
    return null;
  }

  // ═══════════════════════════════════════════════════════════════
  // 2. PROXIMITY BATTLES (legacy) — armies that physically meet
  // ═══════════════════════════════════════════════════════════════

  detectProximityBattles() {
    const armies = Array.from(this.state.armies.values())
      .filter(a => a.status === 'holding');

    for (let i = 0; i < armies.length; i++) {
      for (let j = i + 1; j < armies.length; j++) {
        const a1 = armies[i];
        const a2 = armies[j];
        if (a1.battleId && a1.battleId === a2.battleId) continue;
        if (!this.state.isHostile(a1.factionId, a2.factionId)) continue;

        const dist = distance(a1.x, a1.y, a2.x, a2.y);
        if (dist < (a1.influenceRadius + a2.influenceRadius)) {
          if (a1.battleId && !a2.battleId) {
            this.joinBattle(a2, a1.battleId);
          } else if (!a1.battleId && a2.battleId) {
            this.joinBattle(a1, a2.battleId);
          } else if (!a1.battleId && !a2.battleId) {
            // Determine attacker based on tile ownership
            const tile = this.state.getTile(a1.x, a1.y);
            let attacker = a1, defender = a2;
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
            const battle = this.state.createBattle(bx, by,
              [attacker.factionId], [defender.factionId]);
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

  // ═══════════════════════════════════════════════════════════════
  // 3. BATTLE RESOLUTION
  // ═══════════════════════════════════════════════════════════════

  resolveActiveBattles() {
    for (const battle of this.state.battles.values()) {
      if (battle.status !== 'active') continue;

      this.updateBattleStrength(battle);

      // Calculate momentum delta
      const totalStr = battle.attackerStrength + battle.defenderStrength;
      let delta = 0;
      if (totalStr > 0) {
        delta = ((battle.attackerStrength - battle.defenderStrength) / totalStr) * MOMENTUM_DELTA_MAX;
      }
      delta = -delta; // Invert: stronger attacker → momentum goes DOWN (toward 0)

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

  isInDefensePostRange(x, y) {
    for (const b of this.state.buildings) {
      if (!b.isActive) continue;
      if (b.type === 'fortress' || b.type === 'keep') {
        if (distance(b.x, b.y, x, y) <= DEFENSE_POST_RADIUS) return true;
      }
    }
    return false;
  }

  updateBattleStrength(battle) {
    let atkStr = 0;
    let defStr = 0;

    const terrain = this.state.getTerrain(battle.x, battle.y);
    const defTerrainMod = TERRAIN_DEF_MOD[terrain] || 0;
    const inDefensePostRange = this.isInDefensePostRange(battle.x, battle.y);

    const armies = Array.from(this.state.armies.values())
      .filter(a => a.battleId === battle.id);

    for (const army of armies) {
      if (battle.attackerFactionIds.includes(army.factionId)) {
        const terrainLossMod = TERRAIN_LOSS_MOD[terrain] || 1.0;
        let atkPower = army.troopCount * OFFENSIVE_TROOP_MOD / terrainLossMod;
        atkPower *= (1 + (army.aircraftAttached || 0) * AIRCRAFT_COMBAT_BONUS);
        if (inDefensePostRange) atkPower *= DEFENSE_POST_SPEED_REDUCTION;
        atkStr += atkPower;
      } else {
        let defPower = army.troopCount * OFFENSIVE_TROOP_MOD;
        if (inDefensePostRange) defPower *= DEFENSE_POST_CASUALTY_MULT;
        defStr += defPower;
      }
    }

    defStr *= (1 + defTerrainMod);
    battle.attackerStrength = atkStr;
    battle.defenderStrength = defStr;
  }

  resolveWin(winner, battle) {
    battle.status = 'resolved';

    const loserFactions = winner === 'attacker' ? battle.defenderFactionIds : battle.attackerFactionIds;
    const winnerFactions = winner === 'attacker' ? battle.attackerFactionIds : battle.defenderFactionIds;
    const terrain = this.state.getTerrain(battle.x, battle.y);
    const terrainLossMod = TERRAIN_LOSS_MOD[terrain] || 1.0;

    const armies = Array.from(this.state.armies.values())
      .filter(a => a.battleId === battle.id);

    for (const army of armies) {
      army.battleId = null;

      if (loserFactions.includes(army.factionId)) {
        const momentumGap = Math.abs(battle.momentum - 0.5) * 2;
        let lossRate = 0.30 + (0.10 * momentumGap);
        lossRate *= terrainLossMod;
        army.troopCount = Math.max(0, Math.floor(army.troopCount * (1 - lossRate)));

        if (army.troopCount <= 0) {
          this.state.armies.delete(army.id);
        } else {
          // Retreat to spawn
          const faction = this.state.factions.get(army.factionId);
          if (faction) {
            army.targetX = faction.spawnX;
            army.targetY = faction.spawnY;
            army.status = 'retreating';
            army.retreatEndTick = this.state.currentTick + (15 * 20);
          }
        }
      } else {
        let winnerLossRate = 0.10 * terrainLossMod;
        army.troopCount = Math.max(1, Math.floor(army.troopCount * (1 - winnerLossRate)));
        army.status = 'holding';
      }
    }

    // ── Capture enemy territory along the front ────────────
    // When a battle is won, the winner pushes the front forward
    // by capturing enemy tiles adjacent to their territory near the battle.
    this._captureTerritoryAfterVictory(battle, winnerFactions, loserFactions);

    this.eventBus.emit(Events.BATTLE_RESOLVE, { battleId: battle.id, winner });
  }

  /**
   * After a battle win, capture enemy border tiles along the front.
   * The number of tiles captured scales with victory margin.
   * Tiles are captured from the loser's territory where it borders the
   * winner's territory, closest to the battle center first.
   */
  _captureTerritoryAfterVictory(battle, winnerFactionIds, loserFactionIds) {
    // Get faction index for the first winner (primary winner)
    const winnerFaction = this.state.factions.get(winnerFactionIds[0]);
    if (!winnerFaction) return;
    const winnerIdx = winnerFaction.factionIndex;

    // Get faction index for the first loser
    const loserFaction = this.state.factions.get(loserFactionIds[0]);
    if (!loserFaction) return;
    const loserIdx = loserFaction.factionIndex;

    // How decisive the victory was (0 = barely won, 1 = crushing)
    const momentumGap = Math.abs(battle.momentum - 0.5) * 2;

    // Capture radius scales with momentum — decisive wins push further
    const captureRadius = Math.max(3, Math.floor(10 * momentumGap));

    // Collect enemy border tiles: loser tiles adjacent to winner territory
    const borderTiles = [];
    const bx = Math.floor(battle.x);
    const by = Math.floor(battle.y);

    for (let dy = -captureRadius; dy <= captureRadius; dy++) {
      for (let dx = -captureRadius; dx <= captureRadius; dx++) {
        const dist = Math.abs(dx) + Math.abs(dy);
        if (dist > captureRadius) continue;
        const x = bx + dx;
        const y = by + dy;
        if (x < 0 || y < 0 || x >= this.state.mapWidth || y >= this.state.mapHeight) continue;

        const tile = this.state.getTile(x, y);
        if (!tile || tile.owner !== loserIdx) continue;

        // Check if any 4-neighbor is owned by the winner
        let adjacentToWinner = false;
        for (const [ddx, ddy] of DIRS_4) {
          const nx = x + ddx;
          const ny = y + ddy;
          if (nx < 0 || ny < 0 || nx >= this.state.mapWidth || ny >= this.state.mapHeight) continue;
          const nTile = this.state.getTile(nx, ny);
          if (nTile && nTile.owner === winnerIdx) {
            adjacentToWinner = true;
            break;
          }
        }
        if (adjacentToWinner) {
          borderTiles.push({ x, y, dist });
        }
      }
    }

    // Sort by distance from battle center (closest first)
    borderTiles.sort((a, b) => a.dist - b.dist);

    // Capture enough tiles to reflect victory — at least 1, up to 10
    const capturesToMake = Math.min(borderTiles.length, Math.max(1, Math.floor(momentumGap * 10)));

    for (let i = 0; i < capturesToMake; i++) {
      const { x, y } = borderTiles[i];
      this.state.setTileOwner(x, y, winnerIdx, 0);
      winnerFaction.totalTilesOwned++;
      loserFaction.totalTilesOwned = Math.max(0, loserFaction.totalTilesOwned - 1);
    }
  }
}
