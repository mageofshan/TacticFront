import { Events } from "../engine/EventBus.js";

export class NationAI {
  constructor(state, eventBus) {
    this.state = state;
    this.eventBus = eventBus;
    this.lastTick = 0;
    this.tickInterval = 20; // 1s
  }

  tick(currentTick) {
    if (currentTick - this.lastTick < this.tickInterval) return;
    this.lastTick = currentTick;

    for (const faction of this.state.factions.values()) {
      if (faction.botType !== "nation") continue;
      if (this.state.eliminatedFactions.has(faction.id)) continue;

      // Phase detection by map control
      const tiles = faction.totalTilesOwned || 0;
      if (tiles < 200) {
        // Early game: aggressive expansion — spawn attacking armies and build barracks if affordable
        if (faction.gold > 200 && Math.random() < 0.6) {
          // Spawn an army from spawn with a chunk of troops
          const send = Math.min(
            800,
            Math.floor((faction.totalTroops || 0) * 0.5) || 200,
          );
          if (send > 50) {
            const army = this.state.createArmy(
              faction.id,
              faction.spawnX,
              faction.spawnY,
              send,
              true,
            );
            // target random nearby tile toward map center
            const tx = Math.floor(
              Math.max(
                0,
                Math.min(
                  this.state.mapWidth - 1,
                  faction.spawnX + (Math.random() * 200 - 100),
                ),
              ),
            );
            const ty = Math.floor(
              Math.max(
                0,
                Math.min(
                  this.state.mapHeight - 1,
                  faction.spawnY + (Math.random() * 200 - 100),
                ),
              ),
            );
            army.targetX = tx;
            army.targetY = ty;
            army.status = "moving";
            faction.totalTroops = Math.max(0, faction.totalTroops - send);
          }
        }
      } else if (tiles < 1000) {
        // Mid game: consolidate — build economics, research, smaller tactical strikes
        if (faction.gold > 600 && Math.random() < 0.3) {
          // build a market (simplified: create building)
          this.state.createBuilding(
            faction.id,
            faction.spawnX + 2,
            faction.spawnY + 1,
            "market",
            1,
          );
          faction.gold -= 300;
        }
        if (Math.random() < 0.2 && (faction.totalTroops || 0) > 400) {
          const send = 300;
          const army = this.state.createArmy(
            faction.id,
            faction.spawnX,
            faction.spawnY,
            send,
            true,
          );
          army.targetX = Math.floor(Math.random() * this.state.mapWidth);
          army.targetY = Math.floor(Math.random() * this.state.mapHeight);
          army.status = "moving";
          faction.totalTroops = Math.max(0, faction.totalTroops - send);
        }
      } else {
        // Late game: strategic attacks, possible nukes (simplified heuristics)
        if (faction.gold > 15000 && Math.random() < 0.05) {
          // Launch a nuke at strongest enemy city (simplified: pick random enemy city)
          const enemyCities = this.state.cities.filter(
            (c) => c.factionId && c.factionId !== faction.id,
          );
          if (enemyCities.length > 0) {
            const target =
              enemyCities[Math.floor(Math.random() * enemyCities.length)];
            // create missile object (simplified)
            this.state.missiles.push({
              id: `m_${Math.random().toString(36).slice(2, 8)}`,
              type: "tactical",
              fromX: faction.spawnX,
              fromY: faction.spawnY,
              toX: target.x,
              toY: target.y,
              launchTick: this.state.currentTick,
              impactTick: this.state.currentTick + 20,
              factionId: faction.id,
            });
            faction.gold -= 5000;
          }
        }
      }
    }
  }
}
