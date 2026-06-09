// ═══════════════════════════════════════════════════════════════
// BASE SYSTEM CLASS
// ═══════════════════════════════════════════════════════════════
export class BaseSystem {
  constructor(state, eventBus) {
    this.state = state;
    this.eventBus = eventBus;
  }
  
  tick(currentTick) {
    // Override in subclasses
  }
}
