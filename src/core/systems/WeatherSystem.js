import { BaseSystem } from './BaseSystem.js';
import {
  TICK_RATE,
  SEASON_DURATION_TICKS,
  SEASONS,
  WEATHER_TYPES,
  WEATHER_MIN_INTERVAL,
  WEATHER_MAX_INTERVAL,
  WEATHER_MIN_DURATION,
  WEATHER_MAX_DURATION,
} from '../config/constants.js';
import { Events } from '../engine/EventBus.js';

export class WeatherSystem extends BaseSystem {
  constructor(state, eventBus) {
    super(state, eventBus);
    this.nextWeatherTick = state.currentTick + this._randomWeatherInterval();
  }

  tick(currentTick) {
    // Season cycling
    if (currentTick % SEASON_DURATION_TICKS === 0 && currentTick > 0) {
      this.cycleSeason();
    }

    // Random weather events
    if (currentTick >= this.nextWeatherTick) {
      this.triggerWeatherEvent();
      this.nextWeatherTick = currentTick + this._randomWeatherInterval();
    }

    // Weather duration expiry
    if (this.state.weatherEndTick && currentTick >= this.state.weatherEndTick) {
      this.state.weather = 'clear';
      this.state.weatherEndTick = 0;
      this.eventBus.emit(Events.WEATHER_EVENT, { weather: 'clear' });
    }
  }

  cycleSeason() {
    const idx = SEASONS.indexOf(this.state.season);
    const newSeason = SEASONS[(idx + 1) % SEASONS.length];
    this.state.season = newSeason;
    this.eventBus.emit(Events.SEASON_CHANGED, { season: newSeason });
  }

  triggerWeatherEvent() {
    // Pick a random weather type (excluding 'clear')
    const weatherTypes = WEATHER_TYPES.filter(w => w !== 'clear');
    const weather = weatherTypes[Math.floor(Math.random() * weatherTypes.length)];

    // Random duration
    const durationTicks = Math.floor(
      Math.random() * (WEATHER_MAX_DURATION - WEATHER_MIN_DURATION) + WEATHER_MIN_DURATION
    );

    this.state.weather = weather;
    this.state.weatherEndTick = this.state.currentTick + durationTicks;

    this.eventBus.emit(Events.WEATHER_EVENT, { weather, durationTicks });
  }

  _randomWeatherInterval() {
    return Math.floor(
      Math.random() * (WEATHER_MAX_INTERVAL - WEATHER_MIN_INTERVAL) + WEATHER_MIN_INTERVAL
    );
  }
}
