// ═══════════════════════════════════════════════════════════════
// RESEARCH DATA — 12 nodes across 4 tracks from GDD §X
// ═══════════════════════════════════════════════════════════════

export const RESEARCH_TRACKS = {
  science:    { name: 'Science',    color: '#4A9EFF', pointType: 'science_points',  icon: '🔬' },
  theology:   { name: 'Theology',   color: '#FFD700', pointType: 'faith_points',    icon: '📖' },
  government: { name: 'Government', color: '#FF6B6B', pointType: 'civic_points',    icon: '🏛️' },
  religion:   { name: 'Religion',   color: '#9B59B6', pointType: 'faith_points',    icon: '✝️' },
};

export const RESEARCH_TIER_COSTS = {
  1: { points: 500,  duration: 150 },   // seconds
  2: { points: 1200, duration: 300 },
  3: { points: 2800, duration: 600 },
};

export const RESEARCH_NODES = {
  // ── SCIENCE TRACK ──────────────────────────────────────────
  sci_gunpowder: {
    id: 'sci_gunpowder',
    track: 'science',
    tier: 1,
    name: 'Gunpowder Alchemy',
    description: 'Sulfur-nitrate refinement. Unlocks Powder Mill, Foundry, Arquebusier.',
    prerequisites: [],
    pointCost: 500,
    durationSec: 150,
    unlocks: ['powder_mill', 'foundry'],
    unlocksUnits: ['arquebusier'],
    actionBoost: {
      description: 'Build a Foundry within first 15 min',
      timeReduction: 0.40,
    },
  },
  sci_industrial: {
    id: 'sci_industrial',
    track: 'science',
    tier: 2,
    name: 'Industrial Metallurgy',
    description: 'Blast furnace steel production. Unlocks Blast Furnace, Rolling Mill, Ironclad Infantry.',
    prerequisites: ['sci_gunpowder', 'gov_feudal'],
    pointCost: 1200,
    durationSec: 300,
    unlocks: ['blast_furnace', 'rolling_mill'],
    unlocksUnits: ['ironclad_infantry'],
    actionBoost: {
      description: 'Control 3+ Iron Ore tiles at completion',
      timeReduction: 0.35,
    },
  },
  sci_autonomous: {
    id: 'sci_autonomous',
    track: 'science',
    tier: 3,
    name: 'Autonomous Warfare',
    description: 'Neural-lattice autonomous combat. Unlocks Robotics Lab, Auto War Factory, Nuclear Plant, Combat Drone Swarm.',
    prerequisites: ['sci_industrial', 'gov_total_state'],
    pointCost: 2800,
    durationSec: 600,
    unlocks: ['robotics_lab', 'auto_war_factory', 'nuclear_plant'],
    unlocksUnits: ['combat_drone'],
    actionBoost: {
      description: 'Win 5 battles with air support and zero losses',
      timeReduction: 0.40,
    },
  },

  // ── THEOLOGY TRACK ─────────────────────────────────────────
  theo_sacred: {
    id: 'theo_sacred',
    track: 'theology',
    tier: 1,
    name: 'Sacred Doctrine',
    description: 'Canonical scripture. Unlocks Temple, Scripture House, Preacher.',
    prerequisites: [],
    pointCost: 500,
    durationSec: 150,
    unlocks: ['temple', 'scripture_house'],
    unlocksUnits: ['preacher'],
    actionBoost: {
      description: 'Build Temples in 3 separate regions within 20 min',
      timeReduction: 0.40,
    },
  },
  theo_scholastic: {
    id: 'theo_scholastic',
    track: 'theology',
    tier: 2,
    name: 'Scholastic Philosophy',
    description: 'Dialectical synthesis. Unlocks Monastery-University, Great Archive, Scholar-Diplomat.',
    prerequisites: ['theo_sacred', 'gov_constitutional'],
    pointCost: 1200,
    durationSec: 300,
    unlocks: ['monastery_university', 'great_archive'],
    unlocksUnits: ['scholar_diplomat'],
    actionBoost: {
      description: 'Maintain 2+ alliances for 3 continuous min',
      timeReduction: 0.35,
    },
  },
  theo_transcendent: {
    id: 'theo_transcendent',
    track: 'theology',
    tier: 3,
    name: 'Transcendent Mobilization',
    description: 'Sacred warfare doctrine. Unlocks Crusade Hall, Pilgrim Road, Zealot Infantry.',
    prerequisites: ['theo_scholastic', 'rel_holy_orders', 'gov_constitutional'],
    pointCost: 2800,
    durationSec: 600,
    unlocks: ['crusade_hall', 'pilgrim_road'],
    unlocksUnits: ['zealot_infantry'],
    actionBoost: {
      description: 'Recapture a lost city within 5 min',
      timeReduction: 0.40,
    },
  },

  // ── GOVERNMENT TRACK ───────────────────────────────────────
  gov_feudal: {
    id: 'gov_feudal',
    track: 'government',
    tier: 1,
    name: 'Feudal Compact',
    description: 'Hierarchical land-for-loyalty. Unlocks Keep, Tax Office, Knight.',
    prerequisites: [],
    pointCost: 500,
    durationSec: 150,
    unlocks: ['keep', 'tax_office'],
    unlocksUnits: ['knight'],
    actionBoost: {
      description: 'Control 5 regions within first 10 min',
      timeReduction: 0.40,
    },
  },
  gov_constitutional: {
    id: 'gov_constitutional',
    track: 'government',
    tier: 2,
    name: 'Constitutional Mandate',
    description: 'Codified law system. Unlocks Parliament, National Bank, Professional Soldier.',
    prerequisites: ['gov_feudal', 'theo_sacred'],
    pointCost: 1200,
    durationSec: 300,
    unlocks: ['parliament', 'national_bank'],
    unlocksUnits: ['professional_soldier'],
    actionBoost: {
      description: 'Complete 2 peace treaties',
      timeReduction: 0.35,
    },
  },
  gov_total_state: {
    id: 'gov_total_state',
    track: 'government',
    tier: 3,
    name: 'Total State Ideology',
    description: 'Complete state subordination. Unlocks Propaganda Ministry, War Economy Bureau, Elite Shock Division.',
    prerequisites: ['gov_constitutional', 'sci_industrial'],
    pointCost: 2800,
    durationSec: 600,
    unlocks: ['propaganda_ministry', 'war_economy_bureau'],
    unlocksUnits: ['elite_shock'],
    actionBoost: {
      description: 'Maintain wars against 3+ factions simultaneously',
      timeReduction: 0.40,
    },
  },

  // ── RELIGION TRACK ─────────────────────────────────────────
  rel_pantheon: {
    id: 'rel_pantheon',
    track: 'religion',
    tier: 1,
    name: 'Pantheon Codex',
    description: 'State religion declaration. Unlocks Grand Shrine, Tithe Collector, Temple Guard.',
    prerequisites: ['theo_sacred'],
    pointCost: 500,
    durationSec: 150,
    unlocks: ['grand_shrine', 'tithe_collector'],
    unlocksUnits: ['temple_guard'],
    actionBoost: {
      description: 'Build Temples in 4 separate regions simultaneously',
      timeReduction: 0.40,
    },
  },
  rel_holy_orders: {
    id: 'rel_holy_orders',
    track: 'religion',
    tier: 2,
    name: 'Holy Orders',
    description: 'Militarized monastic brotherhoods. Unlocks Order Commandery, Reliquary, Holy Knight.',
    prerequisites: ['rel_pantheon', 'gov_feudal', 'theo_sacred'],
    pointCost: 1200,
    durationSec: 300,
    unlocks: ['order_commandery', 'reliquary'],
    unlocksUnits: ['holy_knight'],
    actionBoost: {
      description: 'Win 3 consecutive city battles without retreat',
      timeReduction: 0.35,
    },
  },
  rel_divine_mandate: {
    id: 'rel_divine_mandate',
    track: 'religion',
    tier: 3,
    name: 'Divine Mandate',
    description: 'Church-state merger. Unlocks Theocratic Palace, Inquisition Office, Divine Avatar.',
    prerequisites: ['rel_holy_orders', 'theo_transcendent', 'gov_total_state'],
    pointCost: 2800,
    durationSec: 600,
    unlocks: ['theocratic_palace', 'inquisition_office'],
    unlocksUnits: ['divine_avatar'],
    actionBoost: {
      description: 'Control 70%+ map for 2 continuous min',
      timeReduction: 0.40,
    },
  },
};

/**
 * Get all nodes for a specific track
 */
export function getTrackNodes(track) {
  return Object.values(RESEARCH_NODES)
    .filter(n => n.track === track)
    .sort((a, b) => a.tier - b.tier);
}

/**
 * Check if a node's prerequisites are met
 */
export function arePrereqsMet(nodeId, completedSet) {
  const node = RESEARCH_NODES[nodeId];
  if (!node) return false;
  return node.prerequisites.every(p => completedSet.has(p));
}

/**
 * Get the dependency graph as adjacency list for visualization
 */
export function getDependencyGraph() {
  const edges = [];
  for (const [id, node] of Object.entries(RESEARCH_NODES)) {
    for (const prereq of node.prerequisites) {
      edges.push({ from: prereq, to: id });
    }
  }
  return edges;
}
