import { BaseSystem } from "./BaseSystem.js";
import { CAPTURE_THRESHOLD_BASE, CHUNK_SIZE } from "../config/constants.js";

export class TerritorySystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.captureProgress = new Map(); // "x,y" -> progress
  }

  tick(currentTick) {
    this.processInfluence();
  }

  processInfluence() {
    // For each army, increase capture progress of tiles in its influence radius
    // This is a naive O(N*R^2) approach for MVP.
    const armies = Array.from(this.state.armies.values()).filter(
      (a) => a.status === "moving" || a.status === "holding",
    );

    for (const army of armies) {
      const faction = this.state.factions.get(army.factionId);
      if (!faction) continue;

      const cx = Math.floor(army.x);
      const cy = Math.floor(army.y);
      const r = army.influenceRadius;
      const r2 = r * r;

      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if (
            x < 0 ||
            y < 0 ||
            x >= this.state.mapWidth ||
            y >= this.state.mapHeight
          )
            continue;

          const dx = x - cx;
          const dy = y - cy;
          if (dx * dx + dy * dy <= r2) {
            this.captureTile(x, y, faction, army.troopCount);
          }
        }
      }
    }
  }

  captureTile(x, y, faction, attackerTroops = 0) {
    const tile = this.state.getTile(x, y);
    if (!tile) return;

    // If already owned by this faction, do nothing (but could reinforce)
    if (tile.owner === faction.factionIndex) return;

    // If water, skip
    if (tile.terrain === 4) return;

    const key = `${x},${y}`;
    let progress = this.captureProgress.get(key) || 0;

    // Compute attacker power contribution this tick
    const atkPower = attackerTroops * OFFENSIVE_TROOP_MOD;

    // Compute defender strength from tile reinforcement and terrain/building modifiers
    const baseDef = tile.reinforcement || 0;
    const defPower = baseDef * DEFENSIVE_TROOP_MOD * REINFORCE_DEFENSE_BONUS;

    // Amount of progress added this tick is attacker power minus defender power scaled
    // into a normalized progress unit. We normalize by a configurable base threshold.
    const delta = Math.max(0.1, (atkPower - defPower) / 50);
    progress += delta;

    const threshold = CAPTURE_THRESHOLD_BASE + baseDef * 0.25;

    if (progress >= threshold) {
      // Captured: set owner and set reinforcement to a fraction of attacking troops
      const newReinf = Math.min(255, Math.round(attackerTroops * 0.3));
      // Record previous owner for stats
      const prevOwner = tile.owner;
      this.state.setTileOwner(x, y, faction.factionIndex, newReinf);
      this.captureProgress.delete(key);

      // Update counts
      faction.totalTilesOwned++;
      if (prevOwner > 0) {
        const oldOwner = this.state.getFactionByIndex(prevOwner);
        if (oldOwner) oldOwner.totalTilesOwned--;
      }

      this.state.eventBus?.emit("map:chunk_dirty", {
        cx: Math.floor(x / 32),
        cy: Math.floor(y / 32),
      });
    } else {
      this.captureProgress.set(key, progress);
    }
  }
}
