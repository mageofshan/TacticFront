// ═══════════════════════════════════════════════════════════════
// EVENT BUS — Decoupled pub/sub for inter-system communication
// ═══════════════════════════════════════════════════════════════

export class EventBus {
  constructor() {
    this.listeners = new Map();
    this.onceListeners = new Map();
  }

  /**
   * Subscribe to an event
   * @param {string} event
   * @param {Function} callback
   * @returns {Function} unsubscribe function
   */
  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  /**
   * Subscribe to an event, fire once then auto-unsub
   */
  once(event, callback) {
    if (!this.onceListeners.has(event)) {
      this.onceListeners.set(event, new Set());
    }
    this.onceListeners.get(event).add(callback);
  }

  /**
   * Unsubscribe from an event
   */
  off(event, callback) {
    const set = this.listeners.get(event);
    if (set) set.delete(callback);
    const onceSet = this.onceListeners.get(event);
    if (onceSet) onceSet.delete(callback);
  }

  /**
   * Emit an event with optional payload
   */
  emit(event, payload) {
    const set = this.listeners.get(event);
    if (set) {
      for (const cb of set) {
        try { cb(payload); } catch (e) { console.error(`EventBus [${event}]:`, e); }
      }
    }
    const onceSet = this.onceListeners.get(event);
    if (onceSet) {
      for (const cb of onceSet) {
        try { cb(payload); } catch (e) { console.error(`EventBus once [${event}]:`, e); }
      }
      this.onceListeners.delete(event);
    }
  }

  /**
   * Remove all listeners
   */
  clear() {
    this.listeners.clear();
    this.onceListeners.clear();
  }
}

// ── EVENT NAMES ──────────────────────────────────────────────
export const Events = {
  // Engine
  TICK:                'tick',
  GAME_START:          'game:start',
  GAME_PAUSE:          'game:pause',
  GAME_RESUME:         'game:resume',
  GAME_END:            'game:end',

  // Map
  CHUNK_DIRTY:         'map:chunk_dirty',
  TILE_CAPTURED:       'map:tile_captured',
  TERRITORY_CHANGED:   'map:territory_changed',

  // Factions
  FACTION_CREATED:     'faction:created',
  FACTION_ELIMINATED:  'faction:eliminated',
  RESOURCE_CHANGED:    'faction:resource_changed',

  // Armies
  ARMY_SPAWNED:        'army:spawned',
  ARMY_MOVED:          'army:moved',
  ARMY_DESTROYED:      'army:destroyed',
  ARMY_MERGED:         'army:merged',
  ARMY_RETREAT:        'army:retreat',

  // Battles
  BATTLE_START:        'battle:start',
  BATTLE_TICK:         'battle:tick',
  BATTLE_RESOLVE:      'battle:resolve',

   // Buildings
   BUILD_REQUEST:           'building:request',
   BUILDING_PLACED:         'building:placed',
  BUILDING_DESTROYED:      'building:destroyed',
  BUILDING_OFFLINE:        'building:offline',
  CONSTRUCTION_STARTED:    'building:construction_started',
  CONSTRUCTION_COMPLETED:  'building:construction_completed',

  // Naval
  FLEET_SPAWNED:       'fleet:spawned',
  FLEET_BATTLE:        'fleet:battle',
  TRADE_SHIP_SENT:     'trade:ship_sent',
  TRADE_SHIP_ARRIVED:  'trade:ship_arrived',
  TRADE_SHIP_CAPTURED: 'trade:ship_captured',
  NAVAL_INVASION:      'naval:invasion',
  NAVAL_INVASION_START: 'naval:invasion_start',
  NAVAL_INVASION_LAND:  'naval:invasion_land',

  // Nuclear
  NUKE_LAUNCHED:       'nuke:launched',
  NUKE_INTERCEPTED:    'nuke:intercepted',
  NUKE_IMPACT:         'nuke:impact',
  NUKE_DETONATED:      'nuke:detonated',
  NUKE_COALITION:      'nuke:coalition',
  MISSILE_INTERCEPTED: 'nuke:missile_intercepted',

  // Diplomacy
  ALLIANCE_OFFERED:    'diplomacy:alliance_offered',
  ALLIANCE_FORMED:     'diplomacy:alliance_formed',
  ALLIANCE_EXPIRED:    'diplomacy:alliance_expired',
  ALLIANCE_BROKEN:     'diplomacy:alliance_broken',
  PEACE_OFFERED:       'diplomacy:peace_offered',
  PEACE_ACCEPTED:      'diplomacy:peace_accepted',
  PEACE_REJECTED:      'diplomacy:peace_rejected',
  PEACE_OFFER_SENT:    'diplomacy:peace_offer_sent',
  PEACE_ESTABLISHED:   'diplomacy:peace_established',

  // Railways
  TRAIN_SPAWNED:       'rail:train_spawned',
  TRAIN_DELIVERED:     'rail:train_delivered',
  TRAIN_RETURNED:      'rail:train_returned',

  // Cities
  CITY_UPGRADE_STARTED: 'city:upgrade_started',
  CITY_UPGRADED:        'city:upgraded',
  CITY_CAPTURED:        'city:captured',
  CITY_DESTROYED:       'city:destroyed',

  // Research
  RESEARCH_STARTED:    'research:started',
  RESEARCH_COMPLETED:  'research:completed',
  RESEARCH_AVAILABLE:  'research:available',

  // Weather
  SEASON_CHANGED:      'weather:season_changed',
  WEATHER_EVENT:       'weather:event',

  // Victory
  VICTORY_PROGRESS:    'victory:progress',
  VICTORY_ACHIEVED:    'victory:achieved',

  // UI
  UI_TOOLTIP_SHOW:     'ui:tooltip_show',
  UI_TOOLTIP_HIDE:     'ui:tooltip_hide',
  UI_RADIAL_OPEN:      'ui:radial_open',
  UI_RADIAL_CLOSE:     'ui:radial_close',
  UI_PANEL_TOGGLE:     'ui:panel_toggle',
  CAMERA_MOVE:         'ui:camera_move',
  NOTIFICATION:        'ui:notification',
};
