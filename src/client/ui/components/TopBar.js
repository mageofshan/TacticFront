import { Events } from '../../../core/engine/EventBus.js';

export class TopBar {
  constructor(uiManager) {
    this.uiManager = uiManager;
    this.element = document.createElement('div');
    this.element.className = 'top-bar';
    this.render();
  }

  render() {
    this.element.innerHTML = `
      <div class="resource-group">
        <span class="res-icon" title="Gold">💰</span>
        <span class="res-value" id="ui-gold">0</span>
      </div>
      <div class="resource-group">
        <span class="res-icon" title="Energy">⚡</span>
        <span class="res-value" id="ui-energy">0</span>
      </div>
      <div class="resource-group">
        <span class="res-icon" title="Population">👥</span>
        <span class="res-value" id="ui-population">0</span>
      </div>
      <div class="resource-group">
        <span class="res-icon" title="Science">🔬</span>
        <span class="res-value" id="ui-science">0</span>
      </div>
      <div class="resource-group">
        <span class="res-icon" title="Troops">⚔️</span>
        <span class="res-value" id="ui-troops">0</span>
      </div>
      <div class="spacer"></div>
      <div class="time-controls">
        <span id="ui-season">🌸 Spring</span>
        <button id="ui-btn-pause">⏸</button>
        <button id="ui-btn-1x">1x</button>
        <button id="ui-btn-3x">3x</button>
      </div>
    `;

    this._bind();
  }

  _bind() {
    this.element.querySelector('#ui-btn-pause').addEventListener('click', () => {
      this.uiManager.engine.running ? this.uiManager.engine.pause() : this.uiManager.engine.resume();
    });
    this.element.querySelector('#ui-btn-1x').addEventListener('click', () => {
      this.uiManager.engine.state.gameSpeed = 1;
    });
    this.element.querySelector('#ui-btn-3x').addEventListener('click', () => {
      this.uiManager.engine.state.gameSpeed = 3;
    });
  }

  update(state) {
    const pFaction = state.getPlayerFaction();
    if (!pFaction) return;

    document.getElementById('ui-gold').innerText = Math.floor(pFaction.gold);
    document.getElementById('ui-energy').innerText = Math.floor(pFaction.energy);
    document.getElementById('ui-population').innerText = Math.floor(pFaction.population);
    document.getElementById('ui-science').innerText = Math.floor(pFaction.sciencePoints);
    document.getElementById('ui-troops').innerText = Math.floor(pFaction.totalTroops);

    const seasonIcon = { spring: '🌸', summer: '☀️', autumn: '🍂', winter: '❄️' }[state.season] || '';
    document.getElementById('ui-season').innerText = `${seasonIcon} ${state.season.charAt(0).toUpperCase() + state.season.slice(1)}`;
  }
}
