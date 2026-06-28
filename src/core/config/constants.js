// ═══════════════════════════════════════════════════════════════
// TERRITORIAL CONQUEST — MASTER CONSTANTS
// All numeric values from the GDD v1.0
// ═══════════════════════════════════════════════════════════════

// ── TICK / TIME ──────────────────────────────────────────────
export const TICK_RATE = 20;            // ticks per second
export const TICK_MS = 1000 / TICK_RATE; // 50ms per tick
export const SEASON_DURATION_TICKS = TICK_RATE * 60 * 8; // 8 real minutes
export const WEATHER_MIN_INTERVAL = TICK_RATE * 60 * 2;  // 2 min
export const WEATHER_MAX_INTERVAL = TICK_RATE * 60 * 5;  // 5 min
export const WEATHER_MIN_DURATION = TICK_RATE * 60;       // 60s
export const WEATHER_MAX_DURATION = TICK_RATE * 180;      // 180s

// ── MAP ──────────────────────────────────────────────────────
export const CHUNK_SIZE = 32;
export const TILE_BYTES = 4; // owner, reinforcement, terrain, building
export const TILE_RENDER_PX = 4; // CSS px per tile at zoom=1
export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 20.0;
export const ZOOM_IN_FACTOR = 1.15;
export const ZOOM_OUT_FACTOR = 0.87;
export const MINIMAP_W = 160;
export const MINIMAP_H = 120;

export const MAP_SIZES = {
  small:  { w: 1024, h: 512,  maxPlayers: 8,  botFill: [4, 6],  nations: 2 },
  medium: { w: 2048, h: 1024, maxPlayers: 16, botFill: [8, 12], nations: 4 },
  large:  { w: 4096, h: 2048, maxPlayers: 32, botFill: [12, 20], nations: 8 },
  epic:   { w: 8192, h: 4096, maxPlayers: 64, botFill: [30, 50], nations: 20 },
};

// ── TERRAIN ──────────────────────────────────────────────────
export const TERRAIN = {
  GRASSLAND: 0,
  FOREST:    1,
  MOUNTAIN:  2,
  SNOW:      3,
  WATER:     4,
  COAST:     5,
  DESERT:    6,
  RIVER:     7,
};

export const TERRAIN_COLORS = {
  [TERRAIN.GRASSLAND]: [155, 195, 120],
  [TERRAIN.FOREST]:    [115, 165,  85],
  [TERRAIN.MOUNTAIN]:  [200, 200, 200],
  [TERRAIN.SNOW]:      [245, 245, 245],
  [TERRAIN.WATER]:     [56,  126, 184],
  [TERRAIN.COAST]:     [100, 160, 210],
  [TERRAIN.DESERT]:    [210, 195, 155],
  [TERRAIN.RIVER]:     [120, 175, 220],
};

export const TERRAIN_MOVE_MOD = {
  [TERRAIN.GRASSLAND]: 1.0,
  [TERRAIN.FOREST]:    0.80,
  [TERRAIN.MOUNTAIN]:  0.50,
  [TERRAIN.SNOW]:      0.65,
  [TERRAIN.WATER]:     0,    // naval only
  [TERRAIN.COAST]:     0,
  [TERRAIN.DESERT]:    0.75,
  [TERRAIN.RIVER]:     0.90,
};

export const TERRAIN_DEF_MOD = {
  [TERRAIN.GRASSLAND]: 0,
  [TERRAIN.FOREST]:    0.15,
  [TERRAIN.MOUNTAIN]:  0.35,
  [TERRAIN.SNOW]:      0,
  [TERRAIN.WATER]:     0,
  [TERRAIN.COAST]:     0,
  [TERRAIN.DESERT]:    0,
  [TERRAIN.RIVER]:     0.20, // defenders only
};

// ── SEASONS ──────────────────────────────────────────────────
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_MODS = {
  spring: { workerOutput: 1.10, movement: 1.0,  solarMod: 1.0 },
  summer: { workerOutput: 1.0,  movement: 1.0,  solarMod: 1.5,  desertCombat: -0.15, desertMove: -0.15 },
  autumn: { workerOutput: 1.10, movement: 1.0,  solarMod: 1.0,  forestMove: -0.05 },
  winter: { workerOutput: 1.0,  movement: 1.0,  solarMod: 0.5,  snowMove: -0.35, snowCombat: -0.20 },
};

export const WEATHER_TYPES = ['clear', 'blizzard', 'thunderstorm', 'drought'];

export const WEATHER_MODS = {
  clear:        {},
  blizzard:     { allMovement: -0.40, allCombat: -0.30, airGrounded: true },
  thunderstorm: { airEffect: -0.30, navalCombat: -0.20 },
  drought:      { hydroEnergy: -0.25, farmOutput: -0.15 },
};

// ── SPAWN ────────────────────────────────────────────────────
export const SPAWN_MIN_DISTANCE = 80;
export const SPAWN_EDGE_MARGIN = 30;
export const SPAWN_RADIUS = 5;
export const SPAWN_REINFORCEMENT = 50;
export const SPAWN_COUNTDOWN_SEC = 90;
export const VOTE_COUNTDOWN_SEC = 60;

// ── COMBAT ───────────────────────────────────────────────────
export const MOMENTUM_START = 0.5;
export const MOMENTUM_DELTA_MAX = 0.05;
export const MOMENTUM_WIN_ATK = 0.15;   // attacker wins at <= this
export const MOMENTUM_WIN_DEF = 0.85;   // defender wins at >= this
export const BASE_TROOP_LOSS = 0.30;
export const MAX_EXTRA_TROOP_LOSS = 0.10;
export const RETREAT_SPEED_MULT = 1.5;
export const RETREAT_RECOVERY_TICKS = TICK_RATE * 15; // 15 sec
export const REINFORCEMENT_AUTO_RANGE = 12;
export const BATTLE_PROXIMITY_CHECK = 10; // influence overlap
export const ARMY_BASE_SPEED = 0.8;   // tiles per tick on flat
export const INFLUENCE_RADIUS_DEFAULT = 5;
export const INFLUENCE_RADIUS_REINFORCED = 3;

// ── ATTACK / DEFENSE FORMULAS ────────────────────────────────
export const OFFENSIVE_TROOP_MOD = 0.80;
export const DEFENSIVE_TROOP_MOD = 0.30;
export const GARRISON_TROOP_MOD = 0.50;
export const AIRCRAFT_COMBAT_BONUS = 0.22;
export const CARRIER_AIRCRAFT_BONUS = 0.45;

// ── REINFORCEMENT TOGGLE ─────────────────────────────────────
export const REINFORCE_EXPANSION_PENALTY = 0.60;  // -40%
export const REINFORCE_DEFENSE_BONUS = 1.60;       // +60%
export const REINFORCE_HEAL_BONUS = 1.30;          // +30%
export const REINFORCE_ACCUM_RATE = 0.5;           // per second
export const CAPTURE_THRESHOLD_BASE = 10;

// ── ARMY SIZE ────────────────────────────────────────────────
export const ARMY_MODES = {
  concentrated: { count: [2, 3],  share: [0.33, 0.50], bonus: 1.12, speedMod: 1.0 },
  balanced:     { count: [4, 6],  share: [0.15, 0.25], bonus: 1.0,  speedMod: 1.0 },
  dispersed:    { count: [8, 12], share: [0.08, 0.12], bonus: 1.0,  speedMod: 1.20 },
};

// ── ECONOMY ──────────────────────────────────────────────────
export const GOLD_PER_WORKER_MIN = 0.045;
export const TRADE_ROUTE_BASE = 15;
export const TRADE_ROUTE_DIST_MOD = 0.08;
export const TRADE_SHIP_SPAWN_SEC = 60;
export const TRADE_CAPTURE_CHANCE = 0.65; // per second in influence
export const CAPTURED_TRADE_GOLD = 50;
export const TROOP_UPKEEP_PER_MIN = 0.02;
export const BUILDING_UPKEEP_RATE = 0.15; // 15% of cost per hour

// ── ENERGY ───────────────────────────────────────────────────
export const ENERGY_SURPLUS_THRESHOLD = 0.20;
export const ENERGY_SURPLUS_BONUS = 0.05;
export const ENERGY_DEFICIT_MILD = -0.10;
export const ENERGY_DEFICIT_CRITICAL = -0.30;
export const ENERGY_CRITICAL_COMBAT_PENALTY = -0.25;

// ── POPULATION ───────────────────────────────────────────────
// GDD: basePop = (numTilesOwned)^0.6 × 1000 + 50,000,000
export const POP_BASE_EXPONENT = 0.6;
export const POP_BASE_SCALE = 1000;
export const POP_BASE_FLOOR = 50000000;
// cityBonus = sum(CityLevels) × CITY_POPULATION_INCREASE
export const CITY_POPULATION_INCREASE = 25000;
// Optimal growth at ~50% of max capacity
export const POP_OPTIMAL_RATIO = 0.50;
export const POP_OPTIMAL_GROWTH_BONUS = 0.30; // +30% reproduction at optimal ratio
export const POP_GROWTH_RATES = {
  0.80: 3.2, 0.60: 2.4, 0.50: 2.0, 0.30: 1.2, 0.10: 0.4,
};
export const STARTING_POPULATION = 1000;
export const STARTING_GOLD = 500;
export const STARTING_ENERGY = 100;
export const CITY_TIER_LEVELS = {
  town: 1,
  city: 2,
  capital: 3,
};

// ── ALLIANCES ────────────────────────────────────────────────
export const ALLIANCE_DURATION_SEC = 300; // 5 min
export const ALLIANCE_BREAK_DEBUFF = -0.33;
export const ALLIANCE_BREAK_DURATION_SEC = 90;
export const PEACE_PAUSE_SEC = 15;
export const PEACE_TRUCE_SEC = 180; // 3 min

// ── NUCLEAR ──────────────────────────────────────────────────
export const NUKE_TYPES = {
  tactical:  { radius: 8,  goldCost: 5000,  energyCost: 200, cooldownSec: 600,  destruction: 0.60 },
  strategic: { radius: 25, goldCost: 14000, energyCost: 600, cooldownSec: 1200, destruction: 0.85 },
  dirty:     { radius: 12, goldCost: 3000,  energyCost: 100, cooldownSec: 900,  productivityDebuff: -0.30, durationSec: 300 },
  emp:       { radius: 15, goldCost: 8000,  energyCost: 400, cooldownSec: 720,  offlineSec: 180 },
};
export const MISSILE_TRAVEL_SEC = 4;
export const MISSILE_DEFENSE_INTERCEPT = 0.70;
export const MISSILE_DEFENSE_RANGE = 20;
export const NUCLEAR_COALITION_THRESHOLD = 0.40;
export const NUCLEAR_COALITION_BONUS = 0.15;
export const NUCLEAR_COALITION_DURATION_SEC = 300;

// ── NAVAL ────────────────────────────────────────────────────
export const DESTROYER = { attack: 80, defense: 50, hp: 400, influence: 8, cost: 800, manpower: 3 };
export const CARRIER = { attack: 40, defense: 60, hp: 600, influence: 12, airRadius: 15, cost: 2400, manpower: 6 };
export const NAVAL_INVASION_TROOP_RATIO = 0.30;
export const COASTAL_DEFENSE_BONUS = 0.25;
export const INVASION_PREP_SEC = 10;

// ── CITIES ───────────────────────────────────────────────────
export const CITY_TIERS = {
  town:    { garrison: 800,  influence: 3, defenseMod: 0.10 },
  city:    { garrison: 2400, influence: 5, defenseMod: 0.20 },
  capital: { garrison: 6000, influence: 8, defenseMod: 0.30, incomeMod: 0.15 },
};
export const URBAN_COMBAT_PENALTY = -0.10;
export const ENCIRCLEMENT_RATE = -0.05; // per 10s
export const ENCIRCLEMENT_MAX = -0.60;
export const ENCIRCLEMENT_DURATION = 120; // seconds

// ── VICTORY ──────────────────────────────────────────────────
export const VICTORY_DOMINATION_PCT = 0.90;
export const VICTORY_DOMINATION_DURATION_SEC = 180;
export const VICTORY_ECON_GOLD = 500000;
export const VICTORY_ECON_PORTS = 5;
export const VICTORY_ECON_TRADE_PARTNERS = 3;
export const VICTORY_DIPLOMATIC_ALLIANCES = 4;
export const VICTORY_DIPLOMATIC_MAP_PCT = 0.40;
export const VICTORY_DIPLOMATIC_DURATION_SEC = 300;
export const ROAMING_ARMY_DURATION_SEC = 180;

// ── FACTION COLORS (default palette) ─────────────────────────
export const FACTION_COLORS = [
  '#C84040', // Red
  '#4080C8', // Blue
  '#40C840', // Green
  '#C8C040', // Yellow
  '#8040C8', // Purple
  '#C88040', // Orange
  '#40C8C8', // Cyan
  '#C840C8', // Magenta
  '#808080', // Grey
  '#C86060', // Salmon
  '#6080C8', // Steel Blue
  '#60C880', // Sea Green
  '#C8A060', // Tan
  '#A060C8', // Lavender
  '#60C8C8', // Teal
  '#C88080', // Rose
];

// ── AI ───────────────────────────────────────────────────────
export const SIMPLE_BOT_TICK_INTERVAL = 5;
export const NATION_AI_TICK_INTERVAL = 20;
export const SIMPLE_BOT_ATTACK_THRESHOLD = 1.20;
export const SIMPLE_BOT_WORKER_RATIO = 0.40;
export const SIMPLE_BOT_OFFENSIVE_RATIO = 0.60;
export const NATION_PRIORITY_ORDER = ['science', 'government', 'religion', 'theology'];
export const NATION_NUKE_GOLD_THRESHOLD = 15000;
