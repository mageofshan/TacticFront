// ═══════════════════════════════════════════════════════════════
// BUILDING DATA — Full definitions from GDD §6.3
// ═══════════════════════════════════════════════════════════════

export const BUILDINGS = {
  // ── MILITARY TAB ────────────────────────────────────────────
  barracks: {
    tab: 'military', name: 'Barracks', goldCost: 300, workers: 10, energyUse: 20,
    effect: '3 infantry/min; +10% troop move speed',
    troopOutput: 3, moveBonus: 0.10, terrainReq: null,
  },
  factory: {
    tab: 'military', name: 'Factory', goldCost: 1200, workers: 20, energyUse: 50,
    effect: 'Generates railway lines to adjacent cities/ports; spawns trade trains',
    trainSpawn: true, terrainReq: null,
  },
  fortress: {
    tab: 'military', name: 'Fortress', goldCost: 900, workers: 20, energyUse: 25,
    effect: '+40% regional defense; doubles garrison',
    defenseMod: 0.40, garrisonMult: 2, terrainReq: null,
  },
  airbase_1: {
    tab: 'military', name: 'Airbase Lv1', goldCost: 750, workers: 15, energyUse: 45,
    effect: '4 aircraft; +22% combat within 12 tiles',
    aircraft: 4, airRange: 12, airBonus: 0.22, terrainReq: null,
  },
  airbase_2: {
    tab: 'military', name: 'Airbase Lv2', goldCost: 1150, workers: 15, energyUse: 60,
    effect: '7 aircraft; +30% combat',
    aircraft: 7, airRange: 12, airBonus: 0.30, terrainReq: null, requires: 'airbase_1',
  },
  airbase_3: {
    tab: 'military', name: 'Airbase Lv3', goldCost: 1950, workers: 15, energyUse: 80,
    effect: '10 aircraft; +38% combat',
    aircraft: 10, airRange: 12, airBonus: 0.38, terrainReq: null, requires: 'airbase_2',
  },
  missile_launcher: {
    tab: 'military', name: 'Missile Launcher', goldCost: 1400, workers: 8, energyUse: 60,
    effect: 'On-command launch; 30-tile range',
    missileRange: 30, terrainReq: null,
  },
  missile_defense: {
    tab: 'military', name: 'Missile Defense', goldCost: 1100, workers: 6, energyUse: 40,
    effect: '70% intercept rate (stacks)',
    interceptRate: 0.70, interceptRange: 20, terrainReq: null,
  },
  port: {
    tab: 'military', name: 'Port', goldCost: 500, workers: 12, energyUse: 15,
    effect: '1 trade ship/min; naval hub',
    tradeShipRate: 1, goldPassive: 8, terrainReq: 'coast',
  },

  // ── ECONOMIC TAB ────────────────────────────────────────────
  farm: {
    tab: 'economic', name: 'Farm', goldCost: 150, workers: 8, energyUse: 0,
    effect: '+12 pop/min; +20% in spring',
    popOutput: 12, springBonus: 0.20, terrainReq: null,
  },
  market: {
    tab: 'economic', name: 'Market', goldCost: 300, workers: 10, energyUse: 10,
    effect: '+28 Gold/min; +5 per trade route',
    goldOutput: 28, tradeRouteBonus: 5, terrainReq: null,
  },
  mine_iron: {
    tab: 'economic', name: 'Iron Mine', goldCost: 250, workers: 12, energyUse: 15,
    effect: '8 Iron Ore/min',
    ironOutput: 8, terrainReq: null,
  },
  mine_coal: {
    tab: 'economic', name: 'Coal Mine', goldCost: 200, workers: 10, energyUse: 0,
    effect: '40 Energy/min; -5% pop health',
    energyOutput: 40, healthPenalty: -0.05, terrainReq: null,
  },
  lumber_mill: {
    tab: 'economic', name: 'Lumber Mill', goldCost: 180, workers: 8, energyUse: 5,
    effect: '10 Wood/min; -10% build time',
    woodOutput: 10, buildTimeMod: -0.10, terrainReq: null,
  },
  national_bank: {
    tab: 'economic', name: 'National Bank', goldCost: 700, workers: 10, energyUse: 15,
    effect: '+35 Gold/min; 12% compound interest/3min',
    goldOutput: 35, compoundRate: 0.12, compoundInterval: 180,
    researchReq: 'gov_constitutional',
    terrainReq: null,
  },
  customs_house: {
    tab: 'economic', name: 'Customs House', goldCost: 400, workers: 8, energyUse: 10,
    effect: '+18% Gold from arriving trade ships',
    tradeGoldBonus: 0.18, terrainReq: 'coast',
  },

  // ── ENERGY TAB ──────────────────────────────────────────────
  coal_plant: {
    tab: 'energy', name: 'Coal Power Plant', goldCost: 400, workers: 10,
    energyOutput: 70, weatherMod: null, terrainReq: null,
  },
  solar_farm: {
    tab: 'energy', name: 'Solar Farm', goldCost: 550, workers: 4,
    energyOutput: 35, weatherMod: { summer: 1.5, winter: 0.5 }, terrainReq: null,
  },
  wind_farm: {
    tab: 'energy', name: 'Wind Farm', goldCost: 450, workers: 3,
    energyOutput: 40, weatherMod: { storm: 1.4, calm: 0.6 }, terrainReq: null,
  },
  hydro_dam: {
    tab: 'energy', name: 'Hydroelectric Dam', goldCost: 800, workers: 12,
    energyOutput: 60, weatherMod: { rainy: 1.3 }, terrainReq: 'river',
  },
  fossil_plant: {
    tab: 'energy', name: 'Fossil Fuel Plant', goldCost: 600, workers: 10,
    energyOutput: 85, weatherMod: null, terrainReq: null,
  },
  geothermal: {
    tab: 'energy', name: 'Geothermal Plant', goldCost: 1200, workers: 8,
    energyOutput: 90, weatherMod: null, terrainReq: 'mountain',
  },
  nuclear_plant: {
    tab: 'energy', name: 'Nuclear Power Plant', goldCost: 3000, workers: 20,
    energyOutput: 200, weatherMod: null, terrainReq: null,
    researchReq: 'sci_autonomous',
  },

  // ── RESEARCH TAB ────────────────────────────────────────────
  science_lab: {
    tab: 'research', name: 'Science Lab', goldCost: 600, workers: 15, energyUse: 30,
    scienceOutput: 18, terrainReq: null,
  },
  theological_academy: {
    tab: 'research', name: 'Theological Academy', goldCost: 500, workers: 12, energyUse: 20,
    faithOutput: 15, terrainReq: null,
  },
  civic_hall: {
    tab: 'research', name: 'Civic Hall', goldCost: 550, workers: 14, energyUse: 20,
    civicOutput: 16, terrainReq: null,
  },

  // ── RESEARCH-UNLOCKED BUILDINGS ─────────────────────────────
  powder_mill: {
    tab: 'military', name: 'Powder Mill', goldCost: 250, workers: 8, energyUse: 15,
    gunpowderOutput: 12, attackBonus: 0.08, researchReq: 'sci_gunpowder', terrainReq: null,
  },
  foundry: {
    tab: 'economic', name: 'Foundry', goldCost: 380, workers: 12, energyUse: 20,
    ironInput: 6, processedIronOutput: 4, weaponsOutput: 2,
    attackBonus: 0.08, researchReq: 'sci_gunpowder', terrainReq: null,
  },
  blast_furnace: {
    tab: 'economic', name: 'Blast Furnace', goldCost: 550, workers: 15, energyUse: 35,
    ironInput: 8, steelOutput: 6, hpBonus: 0.12,
    researchReq: 'sci_industrial', terrainReq: null,
  },
  rolling_mill: {
    tab: 'economic', name: 'Rolling Mill', goldCost: 420, workers: 10, energyUse: 25,
    steelInput: 4, refinedSteelOutput: 6, fortressCostMod: -0.20,
    researchReq: 'sci_industrial', terrainReq: null,
  },
  robotics_lab: {
    tab: 'military', name: 'Robotics Lab', goldCost: 2200, workers: 25, energyUse: 80,
    droneOutput: 2, productionBonus: 0.35,
    researchReq: 'sci_autonomous', terrainReq: null,
  },
  auto_war_factory: {
    tab: 'military', name: 'Auto War Factory', goldCost: 3400, workers: 0, energyUse: 120,
    troopOutput: 4, researchReq: 'sci_autonomous', terrainReq: null,
  },
  temple: {
    tab: 'research', name: 'Temple', goldCost: 180, workers: 6, energyUse: 8,
    faithOutput: 15, moraleOutput: 6, happinessBonus: 0.08,
    researchReq: 'theo_sacred', terrainReq: null,
  },
  scripture_house: {
    tab: 'research', name: 'Scripture House', goldCost: 140, workers: 5, energyUse: 5,
    faithOutput: 8, civicOutput: 4, desertionReduction: -0.15,
    researchReq: 'theo_sacred', terrainReq: null,
  },
  monastery_university: {
    tab: 'research', name: 'Monastery-University', goldCost: 750, workers: 18, energyUse: 25,
    faithOutput: 20, scienceOutput: 10, civicOutput: 5,
    researchTimeMod: -0.15, researchReq: 'theo_scholastic', terrainReq: null,
  },
  great_archive: {
    tab: 'research', name: 'Great Archive', goldCost: 900, workers: 14, energyUse: 15,
    scienceCostMod: -0.12, unique: true,
    researchReq: 'theo_scholastic', terrainReq: null,
  },
  keep: {
    tab: 'military', name: 'Keep', goldCost: 350, workers: 10, energyUse: 20,
    defenseMod: 0.15, defTroopOutput: 4, healBonus: 0.20,
    researchReq: 'gov_feudal', terrainReq: null,
  },
  tax_office: {
    tab: 'economic', name: 'Tax Office', goldCost: 220, workers: 8, energyUse: 8,
    goldPerRegion: 18, researchReq: 'gov_feudal', terrainReq: null,
  },
  parliament: {
    tab: 'economic', name: 'Parliament House', goldCost: 900, workers: 22, energyUse: 30,
    civicOutput: 25, conversionTimeMod: -0.20, buildTimeMod: -0.10,
    researchReq: 'gov_constitutional', terrainReq: null,
  },
  propaganda_ministry: {
    tab: 'military', name: 'Propaganda Ministry', goldCost: 1200, workers: 20, energyUse: 35,
    moraleOutput: 40, warCombatBonus: 0.18,
    researchReq: 'gov_total_state', terrainReq: null,
  },
  war_economy_bureau: {
    tab: 'economic', name: 'War Economy Bureau', goldCost: 1600, workers: 18, energyUse: 50,
    troopGenBonus: 0.40, goldPenalty: -0.30,
    researchReq: 'gov_total_state', terrainReq: null,
  },
  grand_shrine: {
    tab: 'research', name: 'Grand Shrine', goldCost: 420, workers: 12, energyUse: 15,
    faithOutput: 25, moraleOutput: 8, loyaltyBonus: 0.12,
    researchReq: 'rel_pantheon', terrainReq: null,
  },
  tithe_collector: {
    tab: 'economic', name: 'Tithe Collector', goldCost: 300, workers: 0, energyUse: 0,
    faithToGoldRatio: 3, // 1 gold per 3 faith/min
    researchReq: 'rel_pantheon', terrainReq: null,
  },
  order_commandery: {
    tab: 'military', name: 'Order Commandery', goldCost: 950, workers: 16, energyUse: 40,
    faithCost: 30, holyKnightOutput: 3, attackAura: 0.20,
    researchReq: 'rel_holy_orders', terrainReq: null,
  },
  reliquary: {
    tab: 'research', name: 'Reliquary', goldCost: 600, workers: 10, energyUse: 12,
    faithOutput: 45, emergencyGarrison: 1200,
    researchReq: 'rel_holy_orders', terrainReq: null,
  },
  crusade_hall: {
    tab: 'military', name: 'Crusade Hall', goldCost: 1100, workers: 16, energyUse: 30,
    goldConsume: 40, faithConsume: 30, zealotOutput: 8,
    researchReq: 'theo_transcendent', terrainReq: null,
  },
  pilgrim_road: {
    tab: 'economic', name: 'Pilgrim Road', goldCost: 600, workers: 0, energyUse: 0,
    supplyPenaltyReduction: -0.20, instant: true,
    researchReq: 'theo_transcendent', terrainReq: null,
  },
  theocratic_palace: {
    tab: 'military', name: 'Theocratic Palace', goldCost: 3500, workers: 35, energyUse: 90,
    faithCost: 150, faithOutput: 60, moraleOutput: 30, goldOutput: 15,
    globalMilitaryBonus: 0.22, destroyedDebuff: -0.15,
    researchReq: 'rel_divine_mandate', terrainReq: null,
  },
  inquisition_office: {
    tab: 'military', name: 'Inquisition Office', goldCost: 1200, workers: 10, energyUse: 20,
    detectRadius: 8, detectInterval: 30, revealRadius: 6,
    researchReq: 'rel_divine_mandate', terrainReq: null,
  },
};

export function getBuildingsForTab(tab) {
  return Object.entries(BUILDINGS)
    .filter(([, b]) => b.tab === tab)
    .map(([id, b]) => ({ id, ...b }));
}

export function canBuild(buildingId, faction, gameState) {
  const b = BUILDINGS[buildingId];
  if (!b) return false;
  if (faction.gold < b.goldCost) return false;
  if (b.researchReq) {
    const rp = gameState.research.get(faction.id);
    if (!rp || !rp.completed.has(b.researchReq)) return false;
  }
  if (b.unique) {
    const existing = gameState.buildings.filter(
      bld => bld.factionId === faction.id && bld.type === buildingId
    );
    if (existing.length > 0) return false;
  }
  return true;
}
