import { BaseSystem } from './BaseSystem.js';
import { TICK_RATE, SEASON_DURATION_TICKS, SEASONS } from '../config/constants.js';

export class WeatherSystem extends BaseSystem {
  tick(currentTick) {
    if (currentTick % SEASON_DURATION_TICKS === 0) {
      this.cycleSeason();
    }
    // Handle random weather events
  }

  cycleSeason() {
    const idx = SEASONS.indexOf(this.state.season);
    this.state.season = SEASONS[(idx + 1) % SEASONS.length];
  }
}
