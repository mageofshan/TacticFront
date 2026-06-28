// ═══════════════════════════════════════════════════════════════
// GAME ENGINE — Main loop and system orchestration
// ═══════════════════════════════════════════════════════════════

import { TICK_MS, TICK_RATE } from "../config/constants.js";
import { Events } from "./EventBus.js";
import { GameState } from "./GameState.js";

// Systems
import { FactionSystem } from "../systems/FactionSystem.js";
import { ArmySystem } from "../systems/ArmySystem.js";
import { BattleSystem } from "../systems/BattleSystem.js";
import { TerritorySystem } from "../systems/TerritorySystem.js";
import { EconomySystem } from "../systems/EconomySystem.js";
import { BuildingSystem } from "../systems/BuildingSystem.js";
import { NavalSystem } from "../systems/NavalSystem.js";
import { AirSystem } from "../systems/AirSystem.js";
import { DiplomacySystem } from "../systems/DiplomacySystem.js";
import { ResearchSystem } from "../systems/ResearchSystem.js";
import { NuclearSystem } from "../systems/NuclearSystem.js";
import { WeatherSystem } from "../systems/WeatherSystem.js";
import { VictorySystem } from "../systems/VictorySystem.js";
import { CoalitionSystem } from "../systems/CoalitionSystem.js";
import { RailwaySystem } from "../systems/RailwaySystem.js";

import { SimpleBotAI } from "../ai/SimpleBotAI.js";
import { NationAI } from "../ai/NationAI.js";

export class GameEngine {
  constructor(state, eventBus) {
    this.state = state || new GameState();
    this.eventBus = eventBus;

    this.running = false;
    this.lastTime = 0;
    this.accumulator = 0;

    // Input queue for multiplayer/networked actions
    this._pendingInputs = [];

    // Initialize Systems
    this.systems = [
      new FactionSystem(this.state, this.eventBus),
      new ArmySystem(this.state, this.eventBus),
      new BattleSystem(this.state, this.eventBus),
      new TerritorySystem(this.state, this.eventBus),
      new EconomySystem(this.state, this.eventBus),
      new BuildingSystem(this.state, this.eventBus),
      new NavalSystem(this.state, this.eventBus),
      new AirSystem(this.state, this.eventBus),
      new DiplomacySystem(this.state, this.eventBus),
      new ResearchSystem(this.state, this.eventBus),
      new NuclearSystem(this.state, this.eventBus),
      new WeatherSystem(this.state, this.eventBus),
      new CoalitionSystem(this.state, this.eventBus),
      new VictorySystem(this.state, this.eventBus),
      new RailwaySystem(this.state, this.eventBus),
    ];

    // AI
    this.simpleBotAI = new SimpleBotAI(this.state, this.eventBus);
    this.nationAI = new NationAI(this.state, this.eventBus);

    this.tickLoop = this.tickLoop.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.state.status = "active";
    this.eventBus.emit(Events.GAME_START);
    requestAnimationFrame(this.tickLoop);
  }

  pause() {
    if (!this.running) return;
    this.running = false;
    this.eventBus.emit(Events.GAME_PAUSE);
  }

  resume() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.eventBus.emit(Events.GAME_RESUME);
    requestAnimationFrame(this.tickLoop);
  }

  tickLoop(time) {
    if (!this.running) return;

    const dt = time - this.lastTime;
    this.lastTime = time;

    this.accumulator += dt * this.state.gameSpeed;

    // Fixed timestep update
    while (this.accumulator >= TICK_MS) {
      this.tick();
      this.accumulator -= TICK_MS;

      // Prevent spiral of death if we fall too far behind
      if (this.accumulator > TICK_MS * 10) {
        this.accumulator = 0;
      }
    }

    requestAnimationFrame(this.tickLoop);
  }

  /**
   * Queue a player action for execution on the next tick.
   * Used by the multiplayer server to inject remote inputs.
   */
  queueInput(factionId, action, data) {
    this._pendingInputs.push({ factionId, action, data });
  }

  /** Execute all queued inputs before the tick's simulation runs. */
  _processInputs() {
    const inputs = this._pendingInputs;
    this._pendingInputs = [];
    for (const { factionId, action, data } of inputs) {
      this._executeAction(factionId, action, data);
    }
  }

  /** Route a validated action to the appropriate system. */
  _executeAction(factionId, action, data) {
    const faction = this.state.factions.get(factionId);
    if (!faction) return;

    switch (action) {
      case 'move_army': {
        const sys = this.systems.find(s => s.constructor.name === 'ArmySystem');
        if (sys) sys.issueMoveOrder(data.armyId, data.targetX, data.targetY);
        break;
      }
      case 'build': {
        const sys = this.systems.find(s => s.constructor.name === 'BuildingSystem');
        if (sys) sys.placeBuilding(factionId, data.x, data.y, data.type);
        break;
      }
      case 'launch_nuke': {
        const sys = this.systems.find(s => s.constructor.name === 'NuclearSystem');
        if (sys) sys.launch(factionId, data.type, data.x, data.y);
        break;
      }
      case 'set_ratios': {
        if (data.workerRatio !== undefined) faction.workerRatio = data.workerRatio;
        if (data.offensiveRatio !== undefined) faction.offensiveRatio = data.offensiveRatio;
        break;
      }
      case 'research': {
        const sys = this.systems.find(s => s.constructor.name === 'ResearchSystem');
        if (sys) sys.startResearch(factionId, data.nodeId);
        break;
      }
    }
  }

  tick() {
    if (this.state.status !== "active") return;

    // 0. Process queued inputs (multiplayer)
    this._processInputs();

    // 1. Run all systems
    for (const sys of this.systems) {
      if (sys.tick) sys.tick(this.state.currentTick);
    }

    // 2. Run AI
    this.simpleBotAI.tick(this.state.currentTick);
    this.nationAI.tick(this.state.currentTick);

    // 3. Periodic pruning (every 50 ticks) — prevent unbounded memory growth
    if (this.state.currentTick > 0 && this.state.currentTick % 50 === 0) {
      this.state.prune();
    }

    // 4. Emit tick event
    this.eventBus.emit(Events.TICK, this.state.currentTick);

    // 5. Check End Condition
    if (this.state.winner) {
      this.state.status = "ended";
      this.running = false;
      this.eventBus.emit(Events.GAME_END, {
        winner: this.state.winner,
        condition: this.state.winCondition,
      });
    }

    this.state.currentTick++;
  }
}
