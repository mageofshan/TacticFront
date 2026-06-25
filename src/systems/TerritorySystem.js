import { BaseSystem } from "./BaseSystem.js";
import {
  CAPTURE_THRESHOLD_BASE,
  CHUNK_SIZE,
  OFFENSIVE_TROOP_MOD,
  DEFENSIVE_TROOP_MOD,
  REINFORCE_DEFENSE_BONUS,
} from "../config/constants.js";

export class TerritorySystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.captureProgress = new Map(); // "x,y" -> progress
    this.borderTiles = new Set(); // "x,y"
    this.bordersInitialized = false;
  }

  static isTargetReachableByLand(state, faction, targetX, targetY) {
    const targetTile = state.getTile(targetX, targetY);
    if (!targetTile || targetTile.terrain === 4) return false;

    const targetFactionIndex = targetTile.owner;
    if (targetFactionIndex === faction.factionIndex) return true;

    const mapWidth = state.mapWidth;
    const mapHeight = state.mapHeight;

    const maxChecked = 20000;
    const queueX = new Int32Array(maxChecked);
    const queueY = new Int32Array(maxChecked);
    let head = 0;
    let tail = 0;

    const visited = new Uint8Array(mapWidth * mapHeight);
    const getIdx = (x, y) => y * mapWidth + x;

    queueX[tail] = targetX;
    queueY[tail] = targetY;
    visited[getIdx(targetX, targetY)] = 1;
    tail++;

    let checked = 0;

    while (head < tail && checked < maxChecked) {
      const cx = queueX[head];
      const cy = queueY[head];
      head++;
      checked++;

      const tile = state.getTile(cx, cy);
      if (tile && tile.owner === faction.factionIndex) {
        return true;
      }

      const neighbors = [
        { x: cx - 1, y: cy },
        { x: cx + 1, y: cy },
        { x: cx, y: cy - 1 },
        { x: cx, y: cy + 1 }
      ];

      for (const n of neighbors) {
        if (n.x < 0 || n.y < 0 || n.x >= mapWidth || n.y >= mapHeight) continue;
        const idx = getIdx(n.x, n.y);
        if (visited[idx]) continue;

        const nt = state.getTile(n.x, n.y);
        if (!nt || nt.terrain === 4) continue;

        if (nt.owner === 0 || nt.owner === faction.factionIndex || (targetFactionIndex > 0 && nt.owner === targetFactionIndex)) {
          visited[idx] = 1;
          if (tail < maxChecked) {
            queueX[tail] = n.x;
            queueY[tail] = n.y;
            tail++;
          }
        }
      }
    }

    return false;
  }

  tick(currentTick) {
    if (!this.bordersInitialized) {
      this.initializeBorders();
    }
    this.processInfluence();
    this.cleanupBattles();
  }

  initializeBorders() {
    this.borderTiles = new Set();
    const w = this.state.mapWidth;
    const h = this.state.mapHeight;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (this.isBorderTile(x, y)) {
          this.borderTiles.add(`${x},${y}`);
        }
      }
    }
    this.bordersInitialized = true;
  }

  isBorderTile(x, y) {
    const tile = this.state.getTile(x, y);
    if (!tile || tile.owner === 0) return false;
    // Check 4 neighbors
    const neighbors = [
      { x: x - 1, y: y }, { x: x + 1, y: y },
      { x: x, y: y - 1 }, { x: x, y: y + 1 }
    ];
    for (const n of neighbors) {
      if (n.x < 0 || n.y < 0 || n.x >= this.state.mapWidth || n.y >= this.state.mapHeight) continue;
      const nt = this.state.getTile(n.x, n.y);
      if (nt && nt.terrain !== 4) { // Land tile
        if (nt.owner !== tile.owner) {
          return true;
        }
      }
    }
    return false;
  }

  updateBorderStateAround(x, y) {
    const coordinates = [
      { x, y },
      { x: x - 1, y }, { x: x + 1, y },
      { x, y: y - 1 }, { x: x, y: y + 1 }
    ];
    for (const coord of coordinates) {
      if (coord.x < 0 || coord.y < 0 || coord.x >= this.state.mapWidth || coord.y >= this.state.mapHeight) continue;
      const key = `${coord.x},${coord.y}`;
      if (this.isBorderTile(coord.x, coord.y)) {
        this.borderTiles.add(key);
      } else {
        this.borderTiles.delete(key);
      }
    }
  }

  processInfluence() {
    // 1. Group border tiles by faction
    const factionBorders = new Map(); // factionIndex -> Array of {x, y}
    for (const key of this.borderTiles) {
      const [x, y] = key.split(",").map(Number);
      const tile = this.state.getTile(x, y);
      if (!tile || tile.owner === 0) continue;
      if (!factionBorders.has(tile.owner)) {
        factionBorders.set(tile.owner, []);
      }
      factionBorders.get(tile.owner).push({ x, y });
    }

    // 2. Expand from each faction's border tiles
    for (const [ownerIdx, borderList] of factionBorders.entries()) {
      const faction = this.state.getFactionByIndex(ownerIdx);
      if (!faction || this.state.eliminatedFactions.has(faction.id)) continue;

      const borderCount = borderList.length;
      if (borderCount === 0) continue;

      // Validate and auto-clear reachability for active attacks
      if (faction.attackTarget) {
        const targetTile = this.state.getTile(faction.attackTarget.x, faction.attackTarget.y);
        if (targetTile && targetTile.owner === faction.factionIndex) {
          faction.attackTarget = null;
        } else {
          // Periodically check reachability by land (every 20 ticks / 1 second)
          if (this.state.currentTick % 20 === 0) {
            if (!TerritorySystem.isTargetReachableByLand(this.state, faction, faction.attackTarget.x, faction.attackTarget.y)) {
              faction.attackTarget = null;
            }
          }
        }
      }

      if (faction.attackTarget) {
        // ── ACTIVE ATTACK MODE ──
        const targetTile = this.state.getTile(faction.attackTarget.x, faction.attackTarget.y);
        const targetFactionIndex = targetTile ? targetTile.owner : 0;

        let attackingEdge = [];
        let touchesTargetFaction = false;

        // If target is owned by an enemy country, check if we touch it
        if (targetFactionIndex > 0 && targetFactionIndex !== faction.factionIndex) {
          for (const borderTile of borderList) {
            const neighbors = [
              { x: borderTile.x - 1, y: borderTile.y },
              { x: borderTile.x + 1, y: borderTile.y },
              { x: borderTile.x, y: borderTile.y - 1 },
              { x: borderTile.x, y: borderTile.y + 1 }
            ];
            let touches = false;
            for (const n of neighbors) {
              if (n.x < 0 || n.y < 0 || n.x >= this.state.mapWidth || n.y >= this.state.mapHeight) continue;
              const nt = this.state.getTile(n.x, n.y);
              if (nt && nt.owner === targetFactionIndex) {
                touches = true;
                break;
              }
            }
            if (touches) {
              attackingEdge.push(borderTile);
            }
          }
          if (attackingEdge.length > 0) {
            touchesTargetFaction = true;
          }
        }

        // If we don't touch the target faction, or the target is neutral land
        if (!touchesTargetFaction) {
          let minDist = Infinity;
          for (const borderTile of borderList) {
            const dist = Math.hypot(faction.attackTarget.x - borderTile.x, faction.attackTarget.y - borderTile.y);
            if (dist < minDist) {
              minDist = dist;
            }
          }
          for (const borderTile of borderList) {
            const dist = Math.hypot(faction.attackTarget.x - borderTile.x, faction.attackTarget.y - borderTile.y);
            if (Math.abs(dist - minDist) < 0.001) {
              attackingEdge.push(borderTile);
            }
          }
        }

        const attackingEdgeLength = attackingEdge.length;
        if (attackingEdgeLength > 0) {
          // Distribute offensive troops evenly over the attacking edge (spreading front logic)
          const baseTroopsPerAttackingTile = faction.offensiveTroops / attackingEdgeLength;

          for (const borderTile of attackingEdge) {
            const neighbors = [
              { x: borderTile.x - 1, y: borderTile.y },
              { x: borderTile.x + 1, y: borderTile.y },
              { x: borderTile.x, y: borderTile.y - 1 },
              { x: borderTile.x, y: borderTile.y + 1 }
            ];

            if (touchesTargetFaction) {
              // Focus all attack strength on the target country neighbors only
              const targetNeighbors = [];
              for (const n of neighbors) {
                if (n.x < 0 || n.y < 0 || n.x >= this.state.mapWidth || n.y >= this.state.mapHeight) continue;
                const nt = this.state.getTile(n.x, n.y);
                if (nt && nt.owner === targetFactionIndex) {
                  targetNeighbors.push(n);
                }
              }

              if (targetNeighbors.length > 0) {
                const troopsPerNeighbor = baseTroopsPerAttackingTile / targetNeighbors.length;
                // Active attack multiplier (8.0)
                const localAttackerTroops = troopsPerNeighbor * 8.0;
                for (const tn of targetNeighbors) {
                  this.captureTile(tn.x, tn.y, faction, localAttackerTroops, borderTile.x, borderTile.y);
                }
              }
            } else {
              // Neutral area or target country not touched yet — attack towards the target coordinates
              const validNeighbors = [];
              for (const n of neighbors) {
                if (n.x < 0 || n.y < 0 || n.x >= this.state.mapWidth || n.y >= this.state.mapHeight) continue;
                const nt = this.state.getTile(n.x, n.y);
                if (nt && nt.terrain !== 4 && nt.owner !== faction.factionIndex) {
                  validNeighbors.push({ n, nt });
                }
              }

              if (validNeighbors.length > 0) {
                for (const { n, nt } of validNeighbors) {
                  const distBorderToTarget = Math.hypot(faction.attackTarget.x - borderTile.x, faction.attackTarget.y - borderTile.y);
                  const distNeighborToTarget = Math.hypot(faction.attackTarget.x - n.x, faction.attackTarget.y - n.y);
                  let directionFactor = 1.0;
                  if (distNeighborToTarget < distBorderToTarget) {
                    directionFactor = 8.0; // Spearhead thrust towards target!
                  } else {
                    directionFactor = 0.15; // Lateral/backward expansion slow down
                  }

                  const localAttackerTroops = (baseTroopsPerAttackingTile / validNeighbors.length) * directionFactor;
                  this.captureTile(n.x, n.y, faction, localAttackerTroops, borderTile.x, borderTile.y);
                }
              }
            }
          }
        }
      } else {
        // ── NORMAL / EXPANSION MODE ──
        const baseTroopsPerPixel = faction.offensiveTroops / borderCount;

        for (const borderTile of borderList) {
          const neighbors = [
            { x: borderTile.x - 1, y: borderTile.y },
            { x: borderTile.x + 1, y: borderTile.y },
            { x: borderTile.x, y: borderTile.y - 1 },
            { x: borderTile.x, y: borderTile.y + 1 }
          ];

          for (const n of neighbors) {
            if (n.x < 0 || n.y < 0 || n.x >= this.state.mapWidth || n.y >= this.state.mapHeight) continue;
            
            const targetTile = this.state.getTile(n.x, n.y);
            if (!targetTile || targetTile.terrain === 4) continue; // Skip water/invalid
            if (targetTile.owner === faction.factionIndex) continue; // Skip friendly

            const localAttackerTroops = baseTroopsPerPixel * 1.0;
            this.captureTile(n.x, n.y, faction, localAttackerTroops, borderTile.x, borderTile.y);
          }
        }
      }
    }
  }

  captureTile(x, y, faction, attackerTroops, bx, by) {
    const tile = this.state.getTile(x, y);
    if (!tile) return;

    const key = `${x},${y}`;
    let progress = this.captureProgress.get(key) || 0;

    // Compute attacker power contribution this tick
    const atkPower = attackerTroops * OFFENSIVE_TROOP_MOD;

    // Compute defender strength
    let defPower = 0;
    const baseDef = tile.reinforcement || 0;

    const prevOwner = tile.owner;
    let defenderFaction = null;
    if (prevOwner > 0) {
      defenderFaction = this.state.getFactionByIndex(prevOwner);
      if (defenderFaction) {
        const defenderTiles = defenderFaction.totalTilesOwned || 1;
        const defenderGarrison = defenderFaction.defensiveTroops || 0;
        const defendingTroopsBonus = defenderGarrison / Math.max(1, defenderTiles);
        defPower = (baseDef + defendingTroopsBonus) * DEFENSIVE_TROOP_MOD * REINFORCE_DEFENSE_BONUS;
      }
    }

    // Capture speed progress delta
    // If it's neutral, we guarantee a small base expansion speed even with low troops.
    // If defended, we must overcome the defense.
    const delta = (atkPower - defPower) / 50;
    const finalDelta = Math.max(tile.owner === 0 ? 0.25 : 0.0, delta);
    
    progress += finalDelta;

    // Spawn battle indicator and inflict casualties if actively fighting at the border
    if (prevOwner > 0 && finalDelta > 0 && defenderFaction && this.state.isHostile(faction.id, defenderFaction.id)) {
      this.spawnBorderBattleIndicator(x, y, faction.id, defenderFaction.id);
      
      // Continuous casualties representing human cost of war
      const baseLoss = 0.03; // population loss per tick of battle
      faction.population = Math.max(0, faction.population - baseLoss);
      defenderFaction.population = Math.max(0, defenderFaction.population - baseLoss * 0.6); // Defender suffers slightly less attrition
    }

    const threshold = CAPTURE_THRESHOLD_BASE + baseDef * 0.25;

    if (progress >= threshold) {
      // Captured: set owner and set reinforcement based on local attacking troops
      const newReinf = Math.min(255, Math.round(attackerTroops * 0.2) + 5);
      this.state.setTileOwner(x, y, faction.factionIndex, newReinf);
      this.captureProgress.delete(key);

      // Update border sets dynamically
      this.updateBorderStateAround(x, y);

      // Update counts
      faction.totalTilesOwned++;
      if (prevOwner > 0) {
        if (defenderFaction) {
          defenderFaction.totalTilesOwned = Math.max(0, defenderFaction.totalTilesOwned - 1);
        }
      }

      this.state.eventBus?.emit("map:chunk_dirty", {
        cx: Math.floor(x / 32),
        cy: Math.floor(y / 32),
      });
    } else {
      this.captureProgress.set(key, progress);
    }
  }

  spawnBorderBattleIndicator(x, y, attackerId, defenderId) {
    // Check if there's already a battle nearby to avoid clogging the map
    for (const b of this.state.battles.values()) {
      if (b.status === "active") {
        const dx = b.x - x;
        const dy = b.y - y;
        if (dx * dx + dy * dy < 256) { // within 16 tiles
          b.startTick = this.state.currentTick; // refresh
          b.expireTick = this.state.currentTick + 30;
          return;
        }
      }
    }
    // Create new battle
    const battle = this.state.createBattle(x, y, [attackerId], [defenderId]);
    battle.status = "active";
    battle.expireTick = this.state.currentTick + 30; // auto-expire after 1.5 seconds of inactivity
  }

  cleanupBattles() {
    for (const [id, b] of this.state.battles.entries()) {
      if (b.status === "active" && b.expireTick && this.state.currentTick > b.expireTick) {
        this.state.battles.delete(id);
      }
    }
  }
}
