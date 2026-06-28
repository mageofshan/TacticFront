// ═══════════════════════════════════════════════════════════════════
// ZOD VALIDATION SCHEMAS — All external input validated here
// Matches the document's validation pipeline: Zod before business logic
// ═══════════════════════════════════════════════════════════════════

import { z } from 'zod';

// ── WebSocket message schemas ─────────────────────────────────

export const WelcomeSchema = z.object({
  clientId: z.string(),
  serverTime: z.number(),
});

export const CreateRoomSchema = z.object({
  map: z.enum(['small', 'medium', 'large', 'epic']).default('small'),
  seed: z.number().optional(),
  hostName: z.string().max(32).default('Host'),
  factions: z
    .array(
      z.object({
        name: z.string().max(32),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        botType: z.string().nullable().optional(),
        spawnX: z.number().int().optional(),
        spawnY: z.number().int().optional(),
      }),
    )
    .optional(),
  mapSize: z
    .object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional(),
});

export const JoinRoomSchema = z.object({
  roomId: z.string().min(1).max(32),
  playerName: z.string().max(32).default('Player'),
  factionIndex: z.number().int().min(0).max(7).optional(),
});

export const ReadySchema = z.object({
  ready: z.boolean().default(true),
});

export const StartGameSchema = z.object({});

export const InputSchema = z.object({
  action: z.enum([
    'move_army',
    'build',
    'launch_nuke',
    'set_ratios',
    'research',
  ]),
  actionData: z.record(z.unknown()),
});

// ── WebSocket message type schema ────────────────────────────

const wsMessageSchemas = {
  list_rooms:   z.object({}),
  create_room:  CreateRoomSchema,
  join_room:    JoinRoomSchema,
  leave_room:   z.object({}),
  ready:        ReadySchema,
  start_game:   StartGameSchema,
  input:        InputSchema,
};

/**
 * Validate an incoming WebSocket message.
 * Returns { valid: true, data } or { valid: false, error } with a user-friendly message.
 */
export function validateWSMessage(type, rawData) {
  const schema = wsMessageSchemas[type];
  if (!schema) {
    return { valid: false, error: `Unknown message type: ${type}` };
  }
  const result = schema.safeParse(rawData || {});
  if (!result.success) {
    const firstErr = result.error.errors[0];
    return {
      valid: false,
      error: `Validation error: ${firstErr.path.join('.')} — ${firstErr.message}`,
      zod: result.error,
    };
  }
  return { valid: true, data: result.data };
}

// ── HTTP request schemas ─────────────────────────────────────

export const CreateGameHTTPSchema = z.object({
  map: z.enum(['small', 'medium', 'large', 'epic']).default('small'),
  hostName: z.string().max(32).default('Host'),
  maxPlayers: z.number().int().min(2).max(8).default(8),
  seed: z.number().optional(),
  authToken: z.string().optional(),
});

export const StartGameHTTPSchema = z.object({
  gameId: z.string().min(1),
});

// ── Action schemas (individual game actions) ─────────────────

export const MoveArmySchema = z.object({
  armyId: z.string().min(1),
  targetX: z.number().int().min(0),
  targetY: z.number().int().min(0),
});

export const BuildSchema = z.object({
  type: z.string().min(1),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
});

export const LaunchNukeSchema = z.object({
  type: z.string().min(1),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
});

export const SetRatiosSchema = z.object({
  workerRatio: z.number().min(0).max(1).optional(),
  offensiveRatio: z.number().min(0).max(1).optional(),
});

export const ResearchSchema = z.object({
  nodeId: z.string().min(1),
});
