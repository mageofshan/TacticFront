export class PerformanceOverlay {
  constructor(engine, renderer) {
    this.engine = engine;
    this.renderer = renderer;
    this.element = document.createElement("div");
    this.element.className = "perf-overlay";
    Object.assign(this.element.style, {
      position: "absolute",
      right: "12px",
      top: "12px",
      padding: "6px 10px",
      background: "rgba(0,0,0,0.6)",
      color: "#0f0",
      fontFamily: "monospace",
      fontSize: "12px",
      zIndex: 10000,
    });
    this.lastFrame = performance.now();
    this.fps = 0;
    this.tickBehind = 0;
    this.rebuilds = 0;
    this.history = { fps: [], ticks: [] };

    // small canvas for graph
    this.graph = document.createElement("canvas");
    this.graph.width = 140;
    this.graph.height = 48;
    this.graph.style.display = "block";
    this.graph.style.marginTop = "6px";
    this.element.appendChild(this.graph);
  }

  update() {
    const now = performance.now();
    const dt = now - this.lastFrame;
    this.fps = 1000 / Math.max(1, dt);
    this.lastFrame = now;

    // tick behind = how many ticks the engine still needs to process (simple metric: accumulator / tick ms)
    const acc = this.engine.accumulator || 0;
    const TICK_MS = 1000 / this.engine.state.tickRate;
    this.tickBehind = Math.round(acc / TICK_MS);

    // rebuilds this frame from renderer
    if (
      this.renderer &&
      typeof this.renderer.getAndResetRebuilds === "function"
    ) {
      this.rebuilds = this.renderer.getAndResetRebuilds();
    }

    this.element.innerText = `FPS: ${this.fps.toFixed(0)}\nTicksBehind: ${this.tickBehind}\nRebuilds: ${this.rebuilds}`;
    // draw graph
    this._pushHistory(this.fps, this.tickBehind);
    this._drawGraph();
  }

  _pushHistory(fps, ticks) {
    this.history.fps.push(fps);
    this.history.ticks.push(ticks);
    if (this.history.fps.length > 140) {
      this.history.fps.shift();
      this.history.ticks.shift();
    }
  }

  _drawGraph() {
    const ctx = this.graph.getContext("2d");
    ctx.clearRect(0, 0, this.graph.width, this.graph.height);
    const w = this.graph.width,
      h = this.graph.height;
    // FPS line (green)
    ctx.beginPath();
    ctx.strokeStyle = "#0f0";
    ctx.lineWidth = 1;
    for (let i = 0; i < this.history.fps.length; i++) {
      const x = i;
      const y = h - Math.min(h, (this.history.fps[i] / 60) * h);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // ticks-behind (yellow)
    ctx.beginPath();
    ctx.strokeStyle = "#ff0";
    ctx.lineWidth = 1;
    for (let i = 0; i < this.history.ticks.length; i++) {
      const x = i;
      const y = h - Math.min(h, (this.history.ticks[i] / 10) * h);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}
