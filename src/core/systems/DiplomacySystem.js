import { BaseSystem } from './BaseSystem.js';
import {
  ALLIANCE_DURATION_SEC,
  ALLIANCE_BREAK_DEBUFF,
  ALLIANCE_BREAK_DURATION_SEC,
  PEACE_PAUSE_SEC,
  PEACE_TRUCE_SEC,
  TICK_RATE,
} from '../config/constants.js';
import { Events } from '../engine/EventBus.js';

export class DiplomacySystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.peaceOffers = new Map(); // "fromId:toId" -> { expiresTick, status }
    this.betrayalFlags = new Map(); // factionId -> expiresTick
  }

  tick(currentTick) {
    this.checkAllianceExpirations();
    this.checkPeaceOfferTimeouts();
    this.checkBetrayalFlags();
  }

  checkAllianceExpirations() {
    const expired = [];
    for (const [id, alliance] of this.state.alliances) {
      if (alliance.status === 'active' && this.state.currentTick >= alliance.expiresTick) {
        expired.push(id);
      }
    }
    for (const id of expired) {
      const alliance = this.state.alliances.get(id);
      if (alliance) {
        alliance.status = 'expired';
        this.eventBus.emit(Events.ALLIANCE_EXPIRED, {
          allianceId: id,
          faction1Id: alliance.faction1Id,
          faction2Id: alliance.faction2Id,
        });
      }
    }
  }

  checkPeaceOfferTimeouts() {
    const expired = [];
    for (const [key, offer] of this.peaceOffers) {
      if (this.state.currentTick >= offer.expiresTick) {
        expired.push(key);
      }
    }
    for (const key of expired) {
      this.peaceOffers.delete(key);
    }
  }

  checkBetrayalFlags() {
    const cleared = [];
    for (const [factionId, expiresTick] of this.betrayalFlags) {
      if (this.state.currentTick >= expiresTick) {
        cleared.push(factionId);
      }
    }
    for (const factionId of cleared) {
      this.betrayalFlags.delete(factionId);
      const faction = this.state.factions.get(factionId);
      if (faction) {
        faction.hasBrokenAlliance = false;
      }
    }
  }

  /**
   * Form an alliance between two factions.
   */
  formAlliance(faction1Id, faction2Id) {
    // Check if either faction has broken an alliance recently
    const f1 = this.state.factions.get(faction1Id);
    const f2 = this.state.factions.get(faction2Id);
    if (!f1 || !f2) return false;
    if (f1.hasBrokenAlliance || f2.hasBrokenAlliance) return false;

    // Check existing alliance
    for (const alliance of this.state.alliances.values()) {
      if (alliance.status === 'active') {
        if (
          (alliance.faction1Id === faction1Id && alliance.faction2Id === faction2Id) ||
          (alliance.faction1Id === faction2Id && alliance.faction2Id === faction1Id)
        ) {
          return false; // Already allied
        }
      }
    }

    const alliance = this.state.createAlliance(faction1Id, faction2Id);
    this.eventBus.emit(Events.ALLIANCE_FORMED, {
      allianceId: alliance.id,
      faction1Id,
      faction2Id,
    });
    return true;
  }

  /**
   * Break an alliance — triggers the Betrayal Effect.
   * GDD §6: TraitorFlag appended for 30s; counter-attackers lose 50% fewer troops.
   */
  breakAlliance(faction1Id, faction2Id) {
    // Find and expire the alliance
    for (const [id, alliance] of this.state.alliances) {
      if (alliance.status === 'active') {
        if (
          (alliance.faction1Id === faction1Id && alliance.faction2Id === faction2Id) ||
          (alliance.faction1Id === faction2Id && alliance.faction2Id === faction1Id)
        ) {
          alliance.status = 'broken';
          const faction = this.state.factions.get(faction1Id);
          if (faction) {
            faction.hasBrokenAlliance = true;
            // Set betrayal flag for 30s (GDD)
            const durationTicks = (ALLIANCE_BREAK_DURATION_SEC || 30) * TICK_RATE;
            this.betrayalFlags.set(faction1Id, this.state.currentTick + durationTicks);
          }
          this.eventBus.emit(Events.ALLIANCE_BROKEN, {
            allianceId: id,
            traitorId: faction1Id,
            betrayedId: faction2Id,
          });
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Send a peace offer to another faction.
   */
  sendPeaceOffer(fromId, toId) {
    const key = `${fromId}:${toId}`;
    const faction = this.state.factions.get(fromId);
    if (!faction) return false;

    // Check if already offered
    if (this.peaceOffers.has(key)) return false;

    this.peaceOffers.set(key, {
      fromId,
      toId,
      expiresTick: this.state.currentTick + PEACE_PAUSE_SEC * TICK_RATE,
      status: 'pending',
    });

    this.eventBus.emit(Events.PEACE_OFFER_SENT, { fromId, toId });
    return true;
  }

  /**
   * Accept a peace offer and establish a truce.
   */
  acceptPeaceOffer(fromId, toId) {
    const key = `${fromId}:${toId}`;
    const offer = this.peaceOffers.get(key);
    if (!offer || offer.status !== 'pending') return false;

    offer.status = 'accepted';
    this.peaceOffers.delete(key);

    // Set foreign policy to neutral
    const fromFaction = this.state.factions.get(fromId);
    const toFaction = this.state.factions.get(toId);
    if (fromFaction) fromFaction.foreignPolicy.set(toId, 'neutral');
    if (toFaction) toFaction.foreignPolicy.set(fromId, 'neutral');

    this.eventBus.emit(Events.PEACE_ESTABLISHED, { faction1Id: fromId, faction2Id: toId });
    return true;
  }

  /**
   * Check if a faction currently has the betrayal debuff.
   * Counter-attackers lose 50% fewer troops against betrayers.
   */
  hasBetrayalDebuff(factionId) {
    return this.betrayalFlags.has(factionId);
  }

  /**
   * Get the attack multiplier against a traitor.
   * GDD: counter-attackers lose 50% fewer troops.
   */
  getAntiTraitorMultiplier(attackerFactionId, defenderFactionId) {
    if (this.hasBetrayalDebuff(defenderFactionId)) {
      return 0.5; // 50% fewer losses for the attacker
    }
    return 1.0;
  }
}
