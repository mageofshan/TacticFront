import { BaseSystem } from './BaseSystem.js';
import {
  NUKE_TYPES,
  MISSILE_TRAVEL_SEC,
  MISSILE_DEFENSE_INTERCEPT,
  MISSILE_DEFENSE_RANGE,
  TICK_RATE,
} from '../config/constants.js';
import { distance } from '../utils/helpers.js';
import { Events } from '../engine/EventBus.js';

export class NuclearSystem extends BaseSystem {
  tick(currentTick) {
    this.advanceMissiles();
  }

  advanceMissiles() {
    const toRemove = [];

    for (let i = 0; i < this.state.missiles.length; i++) {
      const missile = this.state.missiles[i];

      // Check if impact tick reached
      if (this.state.currentTick >= missile.impactTick) {
        // Before impact, check SAM interception
        const intercepted = this.checkInterception(missile);
        if (!intercepted) {
          this.resolveBlast(missile);
        }
        toRemove.push(i);
      }
    }

    // Remove resolved missiles (reverse order to preserve indices)
    for (let i = toRemove.length - 1; i >= 0; i--) {
      this.state.missiles.splice(toRemove[i], 1);
    }
  }

  /**
   * Check if any SAM site intercepts this missile.
   * GDD: Interception probability compares missile evasion vs SAM tracking bonus.
   */
  checkInterception(missile) {
    // Find all missile defense buildings within range of the impact point
    const defenses = this.state.buildings.filter(
      b => b.type === 'missile_defense' && b.isActive
    );

    for (const def of defenses) {
      const dist = distance(def.x, def.y, missile.toX, missile.toY);
      if (dist <= MISSILE_DEFENSE_RANGE) {
        // Base intercept probability from constants
        const baseIntercept = MISSILE_DEFENSE_INTERCEPT;

        // Missile evasion: tactical missiles are harder to intercept
        const typeDef = NUKE_TYPES[missile.type];
        const evasion = typeDef?.evasion ?? 0.1;

        // Final intercept probability
        const interceptChance = Math.min(0.95, baseIntercept - evasion);

        // Deterministic check using tick + position as seed
        const seed = (this.state.currentTick * 7 + def.x * 13 + def.y * 31) % 100;
        if (seed / 100 < interceptChance) {
          this.eventBus.emit(Events.MISSILE_INTERCEPTED, {
            missileId: missile.id,
            type: missile.type,
            defX: def.x,
            defY: def.y,
          });
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Resolve missile blast at target location.
   * GDD: Blast radius, destruction of buildings, troop losses.
   */
  resolveBlast(missile) {
    const typeDef = NUKE_TYPES[missile.type];
    if (!typeDef) return;

    const { radius, destruction } = typeDef;
    const cx = Math.floor(missile.toX);
    const cy = Math.floor(missile.toY);
    const r2 = radius * radius;

    // Track affected tiles/factions for event
    const affectedFactions = new Set();
    let buildingsDestroyed = 0;

    // Damage tiles within blast radius
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (x < 0 || y < 0 || x >= this.state.mapWidth || y >= this.state.mapHeight) continue;
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy > r2) continue;

        const tile = this.state.getTile(x, y);
        if (!tile || tile.owner === 0) continue;

        // Reduce reinforcement by destruction fraction
        const newReinf = Math.max(0, Math.floor((tile.reinforcement || 0) * (1 - destruction)));
        this.state.setTileOwner(x, y, tile.owner, newReinf);

        // If tile would be emptied, make it neutral
        if (newReinf === 0 && Math.random() < destruction) {
          this.state.setTileOwner(x, y, 0, 0);
          const f = this.state.getFactionByIndex(tile.owner);
          if (f) {
            f.totalTilesOwned = Math.max(0, f.totalTilesOwned - 1);
          }
        }

        affectedFactions.add(tile.owner);
      }
    }

    // Destroy buildings within blast radius
    for (let i = this.state.buildings.length - 1; i >= 0; i--) {
      const b = this.state.buildings[i];
      if (!b.isActive) continue;
      const dist = distance(b.x, b.y, missile.toX, missile.toY);
      if (dist <= radius) {
        b.isActive = false;
        buildingsDestroyed++;
      }
    }

    // Destroy or downgrade cities within blast radius
    for (const city of this.state.cities) {
      if (!city.factionId) continue;
      const dist = distance(city.x, city.y, missile.toX, missile.toY);
      if (dist <= radius) {
        // Capital → city, city → town, town → destroyed
        const tierOrder = ['town', 'city', 'capital'];
        const idx = tierOrder.indexOf(city.tier);
        if (idx <= 0) {
          // Town or unknown — city is destroyed
          city.factionId = null;
          this.eventBus.emit(Events.CITY_DESTROYED, {
            cityId: city.id,
            x: city.x,
            y: city.y,
            tier: city.tier,
          });
        } else {
          // Downgrade one tier
          const prevTier = city.tier;
          city.tier = tierOrder[idx - 1];
          this.eventBus.emit(Events.CITY_UPGRADED, { // reused to notify downgrade
            factionId: city.factionId,
            cityId: city.id,
            x: city.x,
            y: city.y,
            fromTier: prevTier,
            toTier: city.tier,
          });
        }
      }
    }

    // EMP effect: disable buildings temporarily
    if (missile.type === 'emp') {
      const empDuration = typeDef.offlineSec || 180;
      for (const b of this.state.buildings) {
        if (distance(b.x, b.y, missile.toX, missile.toY) <= radius) {
          b.offlineUntilTick = this.state.currentTick + empDuration * TICK_RATE;
        }
      }
    }

    // Dirty bomb: productivity debuff
    if (missile.type === 'dirty') {
      // Mark affected region with debuff (simplified: apply to faction)
      const launchFaction = this.state.factions.get(missile.factionId);
      // Could store a regional debuff map for more precision
    }

    this.eventBus.emit(Events.NUKE_DETONATED, {
      missileId: missile.id,
      type: missile.type,
      x: missile.toX,
      y: missile.toY,
      radius,
      buildingsDestroyed,
      affectedFactions: [...affectedFactions],
    });
  }

  /**
   * Launch a missile toward target coordinates.
   */
  launch(factionId, type, tx, ty) {
    const faction = this.state.factions.get(factionId);
    if (!faction) return false;

    const typeDef = NUKE_TYPES[type];
    if (!typeDef) return false;

    // Check costs
    if (faction.gold < typeDef.goldCost) return false;
    if (faction.energy < (typeDef.energyCost || 0)) return false;

    // Deduct costs
    faction.gold -= typeDef.goldCost;
    faction.energy -= typeDef.energyCost || 0;

    // Find launch point (nearest missile launcher or capital)
    let fromX = faction.spawnX;
    let fromY = faction.spawnY;
    const launchers = this.state.buildings.filter(
      b => b.type === 'missile_launcher' && b.factionId === factionId && b.isActive
    );
    if (launchers.length > 0) {
      const launcher = launchers[0];
      fromX = launcher.x;
      fromY = launcher.y;
    }

    const travelTicks = MISSILE_TRAVEL_SEC * TICK_RATE;

    const missile = {
      id: `m_${Math.random().toString(36).slice(2, 8)}`,
      type,
      fromX,
      fromY,
      toX: tx,
      toY: ty,
      launchTick: this.state.currentTick,
      impactTick: this.state.currentTick + travelTicks,
      factionId,
    };

    this.state.missiles.push(missile);

    this.eventBus.emit(Events.NUKE_LAUNCHED, {
      missileId: missile.id,
      type,
      fromX,
      fromY,
      toX: tx,
      toY: ty,
      factionId,
      impactTick: missile.impactTick,
    });

    return true;
  }
}
