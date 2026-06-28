// ═══════════════════════════════════════════════════════════════════
// ACTION VALIDATOR — Validates player intents using Zod schemas
// Security layer: prevents cheats, checks ownership/resources
// Every action is schema-validated first, then business-logic validated
// ═══════════════════════════════════════════════════════════════════

import { NUKE_TYPES } from '../src/core/config/constants.js';
import {
  MoveArmySchema,
  BuildSchema,
  LaunchNukeSchema,
  SetRatiosSchema,
  ResearchSchema,
} from './validation/Schemas.js';

const actionSchemas = {
  move_army:   MoveArmySchema,
  build:        BuildSchema,
  launch_nuke:  LaunchNukeSchema,
  set_ratios:   SetRatiosSchema,
  research:     ResearchSchema,
};

/**
 * Validate a player action before the server executes it.
 * Two layers:
 *   1. Zod schema validation (structure, types, ranges)
 *   2. Business logic validation (ownership, resources, game state)
 *
 * Returns { valid: true, data } or { valid: false, error: string }
 */
export function validateAction(state, factionId, clientId, action, rawData) {
  const faction = state.factions.get(factionId);
  if (!faction) {
    return { valid: false, error: 'Faction not found' };
  }

  // Layer 1: Zod schema validation
  const schema = actionSchemas[action];
  if (!schema) {
    return { valid: false, error: `Unknown action: ${action}` };
  }

  const schemaResult = schema.safeParse(rawData);
  if (!schemaResult.success) {
    const firstErr = schemaResult.error.errors[0];
    return {
      valid: false,
      error: `${action}: ${firstErr.path.join('.')} — ${firstErr.message}`,
    };
  }

  const data = schemaResult.data;

  // Layer 2: Business logic validation
  switch (action) {

    case 'move_army': {
      const army = state.armies.get(data.armyId);
      if (!army) return { valid: false, error: 'Army not found' };
      if (army.factionId !== factionId) return { valid: false, error: 'Not your army' };
      if (army.status === 'battling') return { valid: false, error: 'Army is in battle' };

      // Bounds check
      if (data.targetX >= state.mapWidth || data.targetY >= state.mapHeight) {
        return { valid: false, error: 'Target out of bounds' };
      }

      return { valid: true, data };
    }

    case 'build': {
      // Check tile is owned by this faction
      const tile = state.getTile(data.x, data.y);
      if (!tile || tile.owner !== faction.factionIndex) {
        return { valid: false, error: 'Can only build on your territory' };
      }

      // Check for existing building
      const existing = state.buildings.find(b =>
        b.factionId === factionId && b.x === data.x && b.y === data.y && b.isActive
      );
      if (existing) return { valid: false, error: 'Building already exists at this location' };

      return { valid: true, data };
    }

    case 'launch_nuke': {
      // Check nuke type exists and affordability
      const typeDef = NUKE_TYPES[data.type];
      if (!typeDef) return { valid: false, error: 'Unknown nuke type' };
      if (faction.gold < typeDef.goldCost) return { valid: false, error: 'Not enough gold' };

      return { valid: true, data };
    }

    case 'set_ratios':
      return { valid: true, data };

    case 'research': {
      const factionResearch = state.research.get(factionId);
      if (!factionResearch) return { valid: false, error: 'Research state not found' };
      if (factionResearch.completed.has(data.nodeId)) {
        return { valid: false, error: 'Already researched' };
      }
      return { valid: true, data };
    }

    default:
      return { valid: false, error: `Unknown action: ${action}` };
  }
}
