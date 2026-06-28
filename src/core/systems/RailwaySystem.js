// ═══════════════════════════════════════════════════════════════
// RAILWAY SYSTEM — Factories, railway lines, and train simulation
// GDD §7.3: Automated Train entities from Factories
// ═══════════════════════════════════════════════════════════════

import { BaseSystem } from './BaseSystem.js';
import { TICK_RATE } from '../config/constants.js';
import { distance } from '../utils/helpers.js';
import { Events } from '../engine/EventBus.js';

const TRAIN_SPEED = 0.4;         // tiles per tick
const DOMESTIC_REWARD = 10000;   // gold per city/port visit
const CROSS_BORDER_REWARD = 25000;
const ALLIANCE_CROSS_BORDER_REWARD = 50000;
const TRAIN_SPAWN_INTERVAL_TICKS = TICK_RATE * 30; // every 30 seconds

export class RailwaySystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.railNetwork = new Map(); // "x,y" -> { connectedFactories: Set, connectedCities: Set, connectedPorts: Set }
    this.trains = []; // { id, factionId, x, y, targetX, targetY, route: [{x,y}], routeIdx, cargoValue }
    this.lastSpawnTick = new Map(); // factionId -> tick
  }

  tick(currentTick) {
    this.updateRailNetwork();
    this.spawnTrains(currentTick);
    this.moveTrains(currentTick);
  }

  /**
   * Scan for factory-city/port adjacencies and build the rail network graph.
   * A railway line exists between a factory and any city or port tile within 1 tile of it.
   */
  updateRailNetwork() {
    // Reset network
    this.railNetwork.clear();

    const factories = this.state.buildings.filter(
      b => (b.type === 'factory' || b.type === 'foundry' || b.type === 'blast_furnace') && b.isActive
    );

    if (factories.length === 0) return;

    for (const factory of factories) {
      const factionId = factory.factionId;
      const connections = new Set();

      // Check adjacency to cities
      for (const city of this.state.cities) {
        const dist = Math.abs(city.x - factory.x) + Math.abs(city.y - factory.y);
        if (dist <= 1) {
          connections.add(`city:${city.id}`);
        }
      }

      // Check adjacency to ports
      const ports = this.state.buildings.filter(
        b => b.type === 'port' && b.factionId === factionId && b.isActive
      );
      for (const port of ports) {
        const dist = Math.abs(port.x - factory.x) + Math.abs(port.y - factory.y);
        if (dist <= 1) {
          connections.add(`port:${port.id}`);
        }
      }

      if (connections.size > 0) {
        this.railNetwork.set(`${factory.x},${factory.y}`, {
          factionId,
          factoryId: factory.id,
          connections,
        });

        // Also store reverse reference on the factory for rendering
        factory.railConnected = connections.size > 0;
      }
    }
  }

  /**
   * Spawn trains at factories that have rail connections.
   * One train per connected factory every TRAIN_SPAWN_INTERVAL_TICKS.
   */
  spawnTrains(currentTick) {
    for (const [key, node] of this.railNetwork) {
      const [x, y] = key.split(',').map(Number);
      const factionId = node.factionId;
      const lastSpawn = this.lastSpawnTick.get(factionId) || 0;

      if (currentTick - lastSpawn >= TRAIN_SPAWN_INTERVAL_TICKS) {
        // Build a route: visit each connected city/port in sequence
        const route = [];
        const visited = new Set();

        for (const conn of node.connections) {
          if (visited.has(conn)) continue;
          visited.add(conn);

          const [type, id] = conn.split(':');
          if (type === 'city') {
            const city = this.state.cities.find(c => c.id === id);
            if (city) {
              route.push({ x: city.x, y: city.y, type: 'city', id });
            }
          } else if (type === 'port') {
            const port = this.state.buildings.find(b => b.id === id);
            if (port) {
              route.push({ x: port.x, y: port.y, type: 'port', id });
            }
          }
        }

        if (route.length > 0) {
          const train = {
            id: `train_${Math.random().toString(36).slice(2, 8)}`,
            factionId,
            x,
            y,
            targetX: route[0].x,
            targetY: route[0].y,
            route,
            routeIdx: 0,
            cargoValue: DOMESTIC_REWARD,
            active: true,
          };
          this.trains.push(train);
          this.lastSpawnTick.set(factionId, currentTick);

          this.eventBus.emit(Events.TRAIN_SPAWNED, {
            trainId: train.id,
            factionId,
            x,
            y,
            routeLength: route.length,
          });
        }
      }
    }
  }

  /**
   * Move trains along their routes and deliver cargo.
   */
  moveTrains(currentTick) {
    for (let i = this.trains.length - 1; i >= 0; i--) {
      const train = this.trains[i];
      if (!train.active) continue;

      // Move toward current target
      const dist = distance(train.x, train.y, train.targetX, train.targetY);

      if (dist <= 0.5) {
        // Arrived at waypoint
        train.x = train.targetX;
        train.y = train.targetY;

        // Deliver cargo at city/port stations
        this.deliverCargo(train);

        // Advance to next waypoint
        train.routeIdx++;
        if (train.routeIdx >= train.route.length) {
          // Route complete — return to factory (or despawn)
          const nodeKey = `${Math.floor(train.x)},${Math.floor(train.y)}`;

          // If we're back at the factory, despawn
          if (this.railNetwork.has(nodeKey)) {
            this.eventBus.emit(Events.TRAIN_RETURNED, {
              trainId: train.id,
              factionId: train.factionId,
            });
            train.active = false;
          } else {
            // Try to return to nearest factory
            const factories = Array.from(this.railNetwork.keys());
            if (factories.length > 0) {
              const nearest = factories.reduce((best, k) => {
                const [fx, fy] = k.split(',').map(Number);
                const d = distance(train.x, train.y, fx, fy);
                return d < best.d ? { k, d } : best;
              }, { k: factories[0], d: Infinity });
              const [fx, fy] = nearest.k.split(',').map(Number);
              train.targetX = fx;
              train.targetY = fy;
              train.routeIdx = 0;
            } else {
              train.active = false;
            }
          }
        } else {
          // Next waypoint
          const next = train.route[train.routeIdx];
          train.targetX = next.x;
          train.targetY = next.y;
        }
      } else {
        // Move toward target
        const ratio = Math.min(1, TRAIN_SPEED / dist);
        train.x += (train.targetX - train.x) * ratio;
        train.y += (train.targetY - train.y) * ratio;
      }
    }

    // Cleanup inactive trains
    this.trains = this.trains.filter(t => t.active);
  }

  /**
   * Deliver cargo when a train reaches a city or port station.
   * GDD: Domestic: +10k gold. Cross-border: +25k (or +50k with alliance).
   */
  deliverCargo(train) {
    const currentWaypoint = train.route[train.routeIdx];
    if (!currentWaypoint) return;

    const faction = this.state.factions.get(train.factionId);
    if (!faction) return;

    let reward = DOMESTIC_REWARD;

    // Check if this station is owned by a different faction (cross-border trade)
    let stationFactionId = null;

    if (currentWaypoint.type === 'city') {
      const city = this.state.cities.find(c => c.id === currentWaypoint.id);
      if (city && city.factionId && city.factionId !== train.factionId) {
        stationFactionId = city.factionId;
      }
    } else if (currentWaypoint.type === 'port') {
      const port = this.state.buildings.find(
        b => b.id === currentWaypoint.id && b.factionId !== train.factionId
      );
      if (port) {
        stationFactionId = port.factionId;
      }
    }

    if (stationFactionId) {
      // Cross-border trade
      const isAllied = Array.from(this.state.alliances.values()).some(a =>
        a.status === 'active' && (
          (a.faction1Id === train.factionId && a.faction2Id === stationFactionId) ||
          (a.faction1Id === stationFactionId && a.faction2Id === train.factionId)
        )
      );
      reward = isAllied ? ALLIANCE_CROSS_BORDER_REWARD : CROSS_BORDER_REWARD;

      // Also reward the station owner
      const stationFaction = this.state.factions.get(stationFactionId);
      if (stationFaction) {
        stationFaction.gold += reward * 0.5; // Host gets half
      }
    }

    faction.gold += reward;

    this.eventBus.emit(Events.TRAIN_DELIVERED, {
      trainId: train.id,
      factionId: train.factionId,
      stationType: currentWaypoint.type,
      stationId: currentWaypoint.id,
      reward,
      isCrossBorder: !!stationFactionId,
    });
  }

  /**
   * Get train positions for rendering.
   */
  getTrainPositions() {
    return this.trains.filter(t => t.active).map(t => ({
      id: t.id,
      x: t.x,
      y: t.y,
      factionId: t.factionId,
    }));
  }
}
