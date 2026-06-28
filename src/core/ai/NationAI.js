import { Events } from "../engine/EventBus.js";
import { BUILDINGS } from "../config/buildingData.js";
import {
  NATION_NUKE_GOLD_THRESHOLD,
  NUKE_TYPES,
} from "../config/constants.js";

/**
 * NationAI — Sophisticated faction AI covering:
 *   5.1 Threat Analysis Module
 *   5.2 Strategic Building Placement
 *   5.3 Automated Expansion
 *   5.4 3-Phase Strategy (Phase 1: expansion, Phase 2: consolidation, Phase 3: total war)
 *
 * Operates at a tickInterval of 20 (once per second).
 * Uses probabilistic decision making to avoid all AIs acting identically.
 */
export class NationAI {
  constructor(state, eventBus) {
    this.state = state;
    this.eventBus = eventBus;
    this.lastTick = 0;
    this.tickInterval = 20;

    // Per-faction AI memory (persistent state across ticks)
    //   mem: {
    //     threatRanking: [{ factionId, score, ... }],
    //     lastBuildTick: Number,
    //     lastNukeTick: Number,
    //     targetPriority: ['attack'|'expand'|'defend'],
    //     armyGroupCount: Number (for phase 3 coordination),
    //   }
    this.memory = new Map();
  }

  // ═══════════════════════════════════════════════════════════════
  // MAIN TICK
  // ═══════════════════════════════════════════════════════════════
  tick(currentTick) {
    if (currentTick - this.lastTick < this.tickInterval) return;
    this.lastTick = currentTick;

    for (const faction of this.state.factions.values()) {
      if (faction.botType !== "nation") continue;
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      // Initialise per-faction memory
      if (!this.memory.has(faction.id)) {
        this.memory.set(faction.id, {
          threatRanking: [],
          lastBuildTick: 0,
          lastNukeTick: 0,
          targetPriority: "expand",
          armyGroupCount: 1,
        });
      }
      const mem = this.memory.get(faction.id);

      // ----- Phase Detection (5.4) -----
      const tiles = faction.totalTilesOwned || 0;
      const phase = tiles < 200 ? 1 : tiles < 1000 ? 2 : 3;

      // ----- 5.1: Threat Analysis Module -----
      const threats = this.evaluateThreats(faction);
      mem.threatRanking = threats;

      // ----- 5.2: Strategic Building Placement -----
      // Run building logic every tick (with probability gate inside)
      this.manageBuildings(faction, phase, threats, currentTick);

      // ----- 5.3 & 5.4: Army Management -----
      this.manageArmies(faction, phase, threats, currentTick);

      // ----- Nuke Management (phase 2+ ) -----
      if (phase >= 2) {
        this.manageNukes(faction, threats, currentTick);
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // 5.1: THREAT ANALYSIS MODULE
  // ═══════════════════════════════════════════════════════════════
  /**
   * For every hostile (non-allied) neighbour, compute a threat score based on:
   *   - Army size ratio     (weight 0.40)
   *   - Border pressure     (weight 0.35)  — number & proximity of their cities near ours
   *   - Proximity to capital (weight 0.25) — inverse distance between spawn points
   * Returns a sorted (descending) array of threat objects.
   */
  evaluateThreats(faction) {
    const threats = [];
    const ourCities = this.state.cities.filter(
      (c) => c.factionId === faction.id,
    );
    const maxMapDist = Math.sqrt(
      this.state.mapWidth ** 2 + this.state.mapHeight ** 2,
    );

    for (const [otherId, other] of this.state.factions) {
      if (otherId === faction.id) continue;
      if (this.state.eliminatedFactions.has(otherId)) continue;
      if (!this.state.isHostile(faction.id, otherId)) continue;

      // Army size factor: larger neighbour armies → higher threat
      const theirTroops = other.totalTroops || 0;
      const ourTroops = faction.totalTroops || 1;
      const armyRatio = theirTroops / ourTroops;

      // Proximity to capital (spawn)
      const distToCapital = this.distance(
        faction.spawnX,
        faction.spawnY,
        other.spawnX,
        other.spawnY,
      );
      const proximityScore = 1 - Math.min(1, distToCapital / maxMapDist);

      // Border pressure: count & closeness of their cities to our cities
      const theirCities = this.state.cities.filter(
        (c) => c.factionId === otherId,
      );
      let borderPressure = 0;
      for (const oc of ourCities) {
        for (const tc of theirCities) {
          const d = this.distance(oc.x, oc.y, tc.x, tc.y);
          if (d < 150) {
            borderPressure += (150 - d) / 150;
          }
        }
      }
      // Cap border pressure at 10 to avoid one factor dominating
      borderPressure = Math.min(borderPressure, 10);

      // Composite score
      const score =
        Math.min(armyRatio, 5) * 0.4 +
        proximityScore * 0.25 +
        (borderPressure / 10) * 0.35;

      threats.push({
        factionId: otherId,
        score,
        armyRatio,
        proximityScore,
        borderPressure,
        theirTroops,
        theirCities: theirCities.length,
      });
    }

    threats.sort((a, b) => b.score - a.score);
    return threats;
  }

  // ═══════════════════════════════════════════════════════════════
  // 5.2: STRATEGIC BUILDING PLACEMENT
  // ═══════════════════════════════════════════════════════════════
  /**
   * Evaluates faction needs each cycle:
   *   - Energy deficit          → coal_plant / solar_farm
   *   - Low gold (gold < 500)  → market
   *   - Low troops  (< 500)    → barracks
   *   - Research potential      → science_lab
   *
   * Places buildings near spawn or a random owned city.
   * Respects affordability and unique limits.
   */
  manageBuildings(faction, phase, threats, currentTick) {
    // Probabilistic gate so not every faction builds every tick
    if (Math.random() > 0.35) return;

    const mem = this.memory.get(faction.id);
    // Minimum gap between building placements (5 seconds)
    if (currentTick - (mem.lastBuildTick || 0) < 100) return;

    // Determine available needs
    const energyBalance =
      (faction.energyProduction || 0) - (faction.energyConsumption || 0);
    const needs = [];

    // --- Energy deficit? ---
    if (energyBalance < -10) {
      needs.push("energy");
    }

    // --- Low gold? ---
    if (faction.gold < 500) {
      needs.push("gold");
    }

    // --- Low troop count? ---
    if ((faction.totalTroops || 0) < 500) {
      needs.push("troops");
    }

    // --- Research potential (affordable and few labs) ---
    const labCount = this.countBuildings(faction, "science_lab");
    if (faction.gold > 700 && labCount < 3) {
      needs.push("science");
    }

    // --- Mid/late game: fortresses near threats (phase 2+) ---
    if (
      phase >= 2 &&
      threats.length > 0 &&
      threats[0].score > 1.5 &&
      Math.random() < 0.2
    ) {
      needs.push("defense");
    }

    if (needs.length === 0) return;

    // Pick one need (weight random)
    const priority =
      needs[Math.floor(Math.random() * needs.length)];

    // Determine building type
    let buildingType = null;
    switch (priority) {
      case "energy":
        // Prefer solar_farm if affordable and not winter, else coal_plant
        if (faction.gold >= 550 && this.state.season !== "winter" && Math.random() < 0.5) {
          buildingType = "solar_farm";
        } else if (faction.gold >= 400) {
          buildingType = "coal_plant";
        }
        break;
      case "gold":
        if (faction.gold >= 300) buildingType = "market";
        break;
      case "troops":
        if (faction.gold >= 300) buildingType = "barracks";
        break;
      case "science":
        if (faction.gold >= 600) buildingType = "science_lab";
        break;
      case "defense":
        if (faction.gold >= 900) buildingType = "fortress";
        break;
    }

    if (!buildingType) return;

    const def = BUILDINGS[buildingType];
    if (!def) return;
    if (faction.gold < def.goldCost) return;

    // Check unique limit
    if (def.unique && this.countBuildings(faction, buildingType) > 0) return;

    // Choose placement: near spawn or a random owned city
    const ourCities = this.state.cities.filter(
      (c) => c.factionId === faction.id,
    );
    let bx = faction.spawnX;
    let by = faction.spawnY;
    if (ourCities.length > 0 && Math.random() < 0.7) {
      const city =
        ourCities[Math.floor(Math.random() * ourCities.length)];
      // Offset by a few tiles (avoid stacking)
      bx = Math.max(
        0,
        Math.min(
          this.state.mapWidth - 1,
          city.x + Math.floor(Math.random() * 5 - 2),
        ),
      );
      by = Math.max(
        0,
        Math.min(
          this.state.mapHeight - 1,
          city.y + Math.floor(Math.random() * 5 - 2),
        ),
      );
    }

    // Place the building
    this.state.createBuilding(faction.id, bx, by, buildingType, 1);
    faction.gold -= def.goldCost;
    mem.lastBuildTick = currentTick;

    this.eventBus.emit(Events.BUILDING_PLACED, {
      factionId: faction.id,
      type: buildingType,
      x: bx,
      y: by,
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // 5.3 & 5.4: ARMY MANAGEMENT & PHASE STRATEGY
  // ═══════════════════════════════════════════════════════════════
  manageArmies(faction, phase, threats, currentTick) {
    const totalTroops = faction.totalTroops || 0;
    // Minimum threshold to act
    if (totalTroops < 100) return;

    switch (phase) {
      case 1:
        this.executePhase1(faction, threats);
        break;
      case 2:
        this.executePhase2(faction, threats);
        break;
      case 3:
        this.executePhase3(faction, threats);
        break;
    }
  }

  // ── PHASE 1: Aggressive Expansion (<200 tiles) ─────────────
  /**
   * Spawn armies toward unclaimed high-value tiles:
   *   Priority: unclaimed cities > enemy cities > radial expansion
   *   Maintain a small defensive reserve (~20%).
   */
  executePhase1(faction, threats) {
    const totalTroops = faction.totalTroops || 0;
    const reserve = Math.max(100, Math.floor(totalTroops * 0.2));
    const available = totalTroops - reserve;
    if (available < 100) return;

    // Probabilistic: don't act every tick, and vary army sizes
    if (Math.random() > 0.5) return;

    // Target selection
    const unclaimedCities = this.state.cities.filter((c) => !c.factionId);
    const enemyCities = this.getEnemyCities(faction);

    let target = null;

    // 60% chance to go for nearest unclaimed city
    if (unclaimedCities.length > 0 && Math.random() < 0.6) {
      target = {
        x: unclaimedCities[0].x,
        y: unclaimedCities[0].y,
      };
      // Use nearest unclaimed
      target = this.findNearest(unclaimedCities, faction.spawnX, faction.spawnY);
    }
    // 30% chance to rush nearest enemy city (risky but aggressive)
    if (!target && enemyCities.length > 0 && Math.random() < 0.3) {
      target = this.findNearest(enemyCities, faction.spawnX, faction.spawnY);
    }
    // Fallback: radial expansion
    if (!target) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 150 + Math.random() * 200;
      target = {
        x: Math.max(
          0,
          Math.min(
            this.state.mapWidth - 1,
            Math.floor(faction.spawnX + Math.cos(angle) * radius),
          ),
        ),
        y: Math.max(
          0,
          Math.min(
            this.state.mapHeight - 1,
            Math.floor(faction.spawnY + Math.sin(angle) * radius),
          ),
        ),
      };
    }

    const send = Math.min(
      available,
      Math.floor(150 + Math.random() * 250),
    );
    if (send < 50) return;

    this.spawnArmy(faction, faction.spawnX, faction.spawnY, send, target.x, target.y);
  }

  // ── PHASE 2: Consolidation (200–1000 tiles) ─────────────────
  /**
   * Consolidate: build economy, defend borders, tactical strikes.
   *   - If a high threat exists, send a defensive/reinforcement army
   *     toward the border with that threat.
   *   - Otherwise, send armies to capture unclaimed cities or expand.
   *   - Maintain a 30% reserve.
   */
  executePhase2(faction, threats) {
    const totalTroops = faction.totalTroops || 0;
    const reserve = Math.max(300, Math.floor(totalTroops * 0.3));
    const available = totalTroops - reserve;
    if (available < 200) return;

    if (Math.random() > 0.4) return;

    const enemyCities = this.getEnemyCities(faction);
    const unclaimedCities = this.state.cities.filter((c) => !c.factionId);
    let target = null;
    let isAttack = false;

    // If we have a clear top threat, send a strike toward their territory
    if (threats.length > 0 && threats[0].score > 1.2 && Math.random() < 0.45) {
      const threatCities = enemyCities.filter(
        (c) => c.factionId === threats[0].factionId,
      );
      if (threatCities.length > 0) {
        target = this.findNearest(threatCities, faction.spawnX, faction.spawnY);
        isAttack = true;
      }
    }

    // Otherwise, target nearest enemy city in general
    if (!target && enemyCities.length > 0 && Math.random() < 0.35) {
      target = this.findNearest(enemyCities, faction.spawnX, faction.spawnY);
      isAttack = true;
    }

    // Or capture unclaimed cities
    if (!target && unclaimedCities.length > 0 && Math.random() < 0.5) {
      target = this.findNearest(unclaimedCities, faction.spawnX, faction.spawnY);
    }

    // Fallback: expand
    if (!target) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 200 + Math.random() * 300;
      target = {
        x: Math.max(
          0,
          Math.min(
            this.state.mapWidth - 1,
            Math.floor(faction.spawnX + Math.cos(angle) * radius),
          ),
        ),
        y: Math.max(
          0,
          Math.min(
            this.state.mapHeight - 1,
            Math.floor(faction.spawnY + Math.sin(angle) * radius),
          ),
        ),
      };
    }

    const send = Math.min(
      available,
      isAttack
        ? Math.floor(300 + Math.random() * 400)
        : Math.floor(150 + Math.random() * 250),
    );
    if (send < 50) return;

    this.spawnArmy(faction, faction.spawnX, faction.spawnY, send, target.x, target.y);
  }

  // ── PHASE 3: Total War (>1000 tiles) ────────────────────────
  /**
   * Coordinate multi-prong attacks against the strongest enemies.
   *   - Split available troops into 2–3 army groups.
   *   - Target highest-value enemy cities (capital > city > town),
   *     prioritising the highest-threat neighbour.
   *   - Maintain a 25% strategic reserve.
   */
  executePhase3(faction, threats) {
    const totalTroops = faction.totalTroops || 0;
    const reserve = Math.max(800, Math.floor(totalTroops * 0.25));
    const available = totalTroops - reserve;
    if (available < 600) return;

    if (Math.random() > 0.35) return;

    const enemyCities = this.getEnemyCities(faction);
    if (enemyCities.length === 0) return;

    // Determine how many army groups (2–3)
    const numGroups = Math.min(3, Math.max(2, Math.floor(available / 400)));
    const sendPerGroup = Math.floor(available / numGroups);
    if (sendPerGroup < 150) return;

    // Score enemy cities by value and distance
    const tierOrder = { capital: 3, city: 2, town: 1 };
    const scoredTargets = enemyCities
      .map((c) => ({
        ...c,
        // Higher tier = more valuable, closer = more reachable
        value:
          (tierOrder[c.tier] || 1) * 200 -
          this.distance(c.x, c.y, faction.spawnX, faction.spawnY) * 0.4,
      }))
      .sort((a, b) => b.value - a.value);

    // If we have a top threat, prioritise their cities
    let targets = [];
    if (threats.length > 0) {
      const threatTargets = scoredTargets.filter(
        (t) => t.factionId === threats[0].factionId,
      );
      targets.push(...threatTargets.slice(0, numGroups));
    }

    // Fill remaining slots with best available targets
    if (targets.length < numGroups) {
      const usedIds = new Set(targets.map((t) => t.id));
      const fill = scoredTargets
        .filter((t) => !usedIds.has(t.id))
        .slice(0, numGroups - targets.length);
      targets.push(...fill);
    }

    if (targets.length === 0) return;

    // Spawn armies — each group targets a different city (multi-prong)
    for (const target of targets) {
      const send = Math.min(sendPerGroup, faction.totalTroops - reserve);
      if (send < 100) break;

      this.spawnArmy(
        faction,
        faction.spawnX,
        faction.spawnY,
        send,
        target.x,
        target.y,
      );
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // NUKE MANAGEMENT
  // ═══════════════════════════════════════════════════════════════
  /**
   * Launch a tactical nuke when gold exceeds the threshold and an
   * enemy city is within range (no hard range cap — use proximity).
   * Cooldown: ~30 seconds between launches.
   * Targets the highest-value enemy city (capital > city > town).
   */
  manageNukes(faction, threats, currentTick) {
    if (faction.gold < NATION_NUKE_GOLD_THRESHOLD) return;
    if (Math.random() > 0.05) return;

    const mem = this.memory.get(faction.id);
    // Cooldown: 600 ticks = 30 seconds (at tickInterval 20)
    if (currentTick - (mem.lastNukeTick || 0) < 600) return;

    const enemyCities = this.getEnemyCities(faction);
    if (enemyCities.length === 0) return;

    // Score targets: tier value adjusted by distance (closer = better)
    const tierOrder = { capital: 3, city: 2, town: 1 };
    const best = enemyCities
      .map((c) => ({
        ...c,
        score:
          (tierOrder[c.tier] || 1) * 150 -
          this.distance(c.x, c.y, faction.spawnX, faction.spawnY) * 0.3,
      }))
      .sort((a, b) => b.score - a.score)[0];

    if (!best) return;

    // Launch
    this.state.missiles.push({
      id: `m_${Math.random().toString(36).slice(2, 8)}`,
      type: "tactical",
      fromX: faction.spawnX,
      fromY: faction.spawnY,
      toX: best.x,
      toY: best.y,
      launchTick: this.state.currentTick,
      impactTick: this.state.currentTick + 20,
      factionId: faction.id,
    });
    faction.gold -= NUKE_TYPES.tactical.goldCost;
    mem.lastNukeTick = currentTick;

    this.eventBus.emit(Events.NUKE_LAUNCHED, {
      factionId: faction.id,
      type: "tactical",
      targetX: best.x,
      targetY: best.y,
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // UTILITY HELPERS
  // ═══════════════════════════════════════════════════════════════

  /**
   * Deploy an army to the front line nearest to the target.
   * No path movement — army appears at the front (border with enemy/unowned territory).
   */
  spawnArmy(faction, x, y, troopCount, targetX, targetY) {
    const army = this.state.createArmy(
      faction.id,
      Math.floor(x),
      Math.floor(y),
      Math.floor(troopCount),
      true,
      Math.floor(targetX),
      Math.floor(targetY),
    );
    // Army is already placed at the front line by createArmy
    army.status = "holding";
    faction.totalTroops = Math.max(
      0,
      (faction.totalTroops || 0) - troopCount,
    );

    this.eventBus.emit(Events.ARMY_SPAWNED, {
      factionId: faction.id,
      x: army.x,
      y: army.y,
      troopCount,
      targetX,
      targetY,
      frontDeployed: true,
    });
  }

  /** Return all cities not owned by the given faction. */
  getEnemyCities(faction) {
    return this.state.cities.filter(
      (c) => c.factionId && c.factionId !== faction.id,
    );
  }

  /** Count active buildings of a given type for a faction. */
  countBuildings(faction, type) {
    return this.state.buildings.filter(
      (b) => b.factionId === faction.id && b.type === type && b.isActive,
    ).length;
  }

  /** Find the nearest object (with .x/.y) to a reference point. */
  findNearest(objects, refX, refY) {
    if (!objects || objects.length === 0) return null;
    let best = null;
    let bestDist = Infinity;
    for (const obj of objects) {
      const d = this.distance(obj.x, obj.y, refX, refY);
      if (d < bestDist) {
        bestDist = d;
        best = obj;
      }
    }
    return best;
  }

  /** Euclidean distance between two points. */
  distance(x1, y1, x2, y2) {
    const dx = x1 - x2;
    const dy = y1 - y2;
    return Math.sqrt(dx * dx + dy * dy);
  }
}
