import { BaseSystem } from './BaseSystem.js';
import {
  DESTROYER, CARRIER,
  NAVAL_INVASION_TROOP_RATIO,
  COASTAL_DEFENSE_BONUS,
  INVASION_PREP_SEC,
  TICK_RATE,
  TERRAIN,
} from '../config/constants.js';
import { distance } from '../utils/helpers.js';
import { Events } from '../engine/EventBus.js';

export class NavalSystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.invasionPrep = new Map(); // fleetId -> ticksRemaining
  }

  tick(currentTick) {
    this.moveFleets();
    this.processInvasions();
    this.handleTradeShips();
  }

  moveFleets() {
    for (const fleet of this.state.fleets.values()) {
      if (fleet.status === 'moving' || fleet.status === 'patrolling') {
        this.moveFleet(fleet);
      }
    }
  }

  moveFleet(fleet) {
    const dist = distance(fleet.x, fleet.y, fleet.targetX, fleet.targetY);
    if (dist <= 0.5) {
      fleet.x = fleet.targetX;
      fleet.y = fleet.targetY;
      fleet.status = 'holding';

      // Check if we've reached a coastal target (naval invasion)
      const tile = this.state.getTile(Math.floor(fleet.x), Math.floor(fleet.y));
      if (tile && tile.terrain === TERRAIN.COAST) {
        this.startInvasion(fleet);
      }
      return;
    }

    // Fleet speed (slower than land armies, ~0.5 tiles/tick base)
    const speed = 0.5;
    const ratio = Math.min(1, speed / dist);
    fleet.x += (fleet.targetX - fleet.x) * ratio;
    fleet.y += (fleet.targetY - fleet.y) * ratio;
  }

  startInvasion(fleet) {
    const faction = this.state.factions.get(fleet.factionId);
    if (!faction) return;

    // Check if we have troops to deploy
    const troops = Math.floor(faction.totalTroops * NAVAL_INVASION_TROOP_RATIO);
    if (troops < 50) return; // Need at least 50 troops for invasion

    // Mark invasion prep
    const prepTicks = INVASION_PREP_SEC * TICK_RATE;
    this.invasionPrep.set(fleet.id, prepTicks);
    fleet.status = 'invading';
    this.eventBus.emit(Events.NAVAL_INVASION_START, {
      fleetId: fleet.id,
      factionId: fleet.factionId,
      x: Math.floor(fleet.x),
      y: Math.floor(fleet.y),
      troops,
    });
  }

  processInvasions() {
    for (const [fleetId, remaining] of this.invasionPrep.entries()) {
      const newRemaining = remaining - 1;
      if (newRemaining <= 0) {
        // Invasion commences!
        const fleet = this.state.fleets.get(fleetId);
        if (!fleet) { this.invasionPrep.delete(fleetId); continue; }

        const faction = this.state.factions.get(fleet.factionId);
        if (!faction) { this.invasionPrep.delete(fleetId); continue; }

        const troops = Math.floor(faction.totalTroops * NAVAL_INVASION_TROOP_RATIO);
        if (troops >= 50) {
          // Create an army at the invasion beachhead
          const army = this.state.createArmy(
            fleet.factionId,
            fleet.x, fleet.y,
            troops, true,
          );
          army.status = 'holding';
          // Target inland from the coast
          army.targetX = fleet.x + 2;
          army.targetY = fleet.y + 2;
          faction.totalTroops = Math.max(0, faction.totalTroops - troops);

          this.eventBus.emit(Events.NAVAL_INVASION_LAND, {
            fleetId,
            factionId: fleet.factionId,
            x: fleet.x, y: fleet.y,
            troops,
          });
        }

        fleet.status = 'holding';
        this.invasionPrep.delete(fleetId);
      } else {
        this.invasionPrep.set(fleetId, newRemaining);
      }
    }
  }

  handleTradeShips() {
    // Trade ships auto-path between ports along sea lanes
    const toRemove = [];
    for (let i = 0; i < this.state.tradeShips.length; i++) {
      const ship = this.state.tradeShips[i];
      if (!ship.active) {
        toRemove.push(i);
        continue;
      }

      // Remove ships belonging to eliminated factions
      if (this.state.eliminatedFactions.has(ship.factionId)) {
        ship.active = false;
        toRemove.push(i);
        continue;
      }

      // Move toward target port
      const dist = distance(ship.x, ship.y, ship.targetX, ship.targetY);
      if (dist <= 1) {
        // Arrived at port — deliver gold
        const faction = this.state.factions.get(ship.factionId);
        if (faction) {
          faction.gold += ship.cargoValue || 10;
        }
        // Find next port target
        this.assignNextPort(ship);
      } else {
        const speed = 0.4;
        const ratio = Math.min(1, speed / dist);
        ship.x += (ship.targetX - ship.x) * ratio;
        ship.y += (ship.targetY - ship.y) * ratio;
      }
    }
    // Remove inactive ships (reverse order to preserve indices)
    for (let i = toRemove.length - 1; i >= 0; i--) {
      this.state.tradeShips.splice(toRemove[i], 1);
    }

    // Cap total trade ships to prevent unbounded growth (max 200)
    if (this.state.tradeShips.length > 200) {
      this.state.tradeShips.splice(0, this.state.tradeShips.length - 200);
    }
  }

  assignNextPort(ship) {
    // Find a port owned by this faction or an ally
    const factionPorts = this.state.buildings.filter(
      b => b.type === 'port' && b.factionId === ship.factionId && b.isActive
    );
    if (factionPorts.length > 0) {
      // Pick a different port than current target
      const others = factionPorts.filter(
        p => Math.abs(p.x - ship.targetX) > 1 || Math.abs(p.y - ship.targetY) > 1
      );
      if (others.length > 0) {
        const target = others[Math.floor(Math.random() * others.length)];
        ship.targetX = target.x;
        ship.targetY = target.y;
        return;
      }
    }
    // Fallback: patrol current area
    ship.targetX = ship.x + (Math.random() * 20 - 10);
    ship.targetY = ship.y + (Math.random() * 20 - 10);
  }

  /**
   * Order a fleet to move to target
   */
  moveFleetTo(fleetId, tx, ty) {
    const fleet = this.state.fleets.get(fleetId);
    if (fleet) {
      fleet.targetX = tx;
      fleet.targetY = ty;
      fleet.status = 'moving';
    }
  }

  /**
   * Spawn a trade ship at a port
   */
  spawnTradeShip(factionId, portX, portY) {
    const ship = {
      id: `ship_${Math.random().toString(36).slice(2, 8)}`,
      factionId,
      x: portX,
      y: portY,
      targetX: portX + 10,
      targetY: portY,
      cargoValue: 10,
      active: true,
    };
    this.state.tradeShips.push(ship);
    return ship;
  }
}
