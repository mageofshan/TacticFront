import { CHUNK_SIZE, TERRAIN_COLORS } from "../../core/config/constants.js";
import { hexToRgb } from "../../core/utils/helpers.js";

// TerritoryLayer: maintains an owner index map and a pixel ImageData buffer for fast putImageData draws
export class TerritoryLayer {
  constructor(state) {
    this.state = state;
    this.width = 0;
    this.height = 0;
    this.ownerMap = null; // Uint16Array width*height
    this.pixelBuffer = null; // Uint8ClampedArray width*height*4
    this.imageData = null;
    this._tempCanvas = null;
    this._ctx = null;
    this.dirty = false;
  }

  init(width, height, canvasCtx) {
    this.width = width;
    this.height = height;
    this.ownerMap = new Uint16Array(width * height);
    this.pixelBuffer = new Uint8ClampedArray(width * height * 4);
    // Create an internal temp canvas and context which we will use to store
    // the imageData; drawing via drawImage on that canvas respects the
    // current transform (pan/zoom). Even if a canvasCtx is provided, we
    // still create a temp canvas for correct transformed drawing.
    this._tempCanvas = document.createElement("canvas");
    this._tempCanvas.width = this.width;
    this._tempCanvas.height = this.height;
    this._ctx = this._tempCanvas.getContext("2d");
    this.imageData = this._ctx.createImageData(this.width, this.height);
    // initialize to terrain colors (or neutral gray)
    for (let i = 0; i < this.width * this.height; i++) {
      const off = i * 4;
      this.pixelBuffer[off] = 80;
      this.pixelBuffer[off + 1] = 80;
      this.pixelBuffer[off + 2] = 80;
      this.pixelBuffer[off + 3] = 255;
    }
    this._flushToImageData();
  }

  // Fill from existing state.chunks (fast-ish)
  buildFromState() {
    if (!this.state || !this.state.chunks) return;
    const chunksX = Math.ceil(this.width / CHUNK_SIZE);
    const chunksY = Math.ceil(this.height / CHUNK_SIZE);
    for (let cy = 0; cy < chunksY; cy++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const key = `${cx},${cy}`;
        const chunk = this.state.chunks.get(key);
        if (!chunk) continue;
        for (let ly = 0; ly < CHUNK_SIZE; ly++) {
          for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const gx = cx * CHUNK_SIZE + lx;
            const gy = cy * CHUNK_SIZE + ly;
            if (gx >= this.width || gy >= this.height) continue;
            const idx = (ly * CHUNK_SIZE + lx) * 4;
            const owner = chunk[idx];
            this._setOwnerDirect(gx, gy, owner);
          }
        }
      }
    }
    this._flushToImageData();
  }

  _setOwnerDirect(gx, gy, ownerIdx) {
    const i = gy * this.width + gx;
    this.ownerMap[i] = ownerIdx;
    const off = i * 4;
    // Choose color: if ownerIdx==0, use terrain color from state's tile if possible
    if (ownerIdx === 0) {
      const tile = this.state.getTile(gx, gy);
      const base =
        tile && tile.terrain !== undefined
          ? TERRAIN_COLORS[tile.terrain] || [34, 85, 34]
          : [80, 80, 80];
      this.pixelBuffer[off] = base[0];
      this.pixelBuffer[off + 1] = base[1];
      this.pixelBuffer[off + 2] = base[2];
      this.pixelBuffer[off + 3] = 255;
    } else {
      const f = this.state.getFactionByIndex(ownerIdx);
      let color = [200, 200, 200];
      if (f && f.factionColor) {
        const rgb = hexToRgbSafe(f.factionColor);
        color = [rgb.r, rgb.g, rgb.b];
      }

      // Blend faction color at 50% opacity over underlying terrain
      const tile = this.state.getTile(gx, gy);
      const base =
        tile && tile.terrain !== undefined
          ? TERRAIN_COLORS[tile.terrain] || [34, 85, 34]
          : [80, 80, 80];

      const alpha = 0.5; // 50% opacity overlay
      this.pixelBuffer[off] = Math.round(base[0] * (1 - alpha) + color[0] * alpha);
      this.pixelBuffer[off + 1] = Math.round(base[1] * (1 - alpha) + color[1] * alpha);
      this.pixelBuffer[off + 2] = Math.round(base[2] * (1 - alpha) + color[2] * alpha);
      this.pixelBuffer[off + 3] = 255;
    }
    this.dirty = true;
  }

  setOwner(gx, gy, ownerIdx) {
    if (gx < 0 || gy < 0 || gx >= this.width || gy >= this.height) return;
    this._setOwnerDirect(gx, gy, ownerIdx);
  }

  setOwnersBatch(list) {
    for (const p of list) {
      this._setOwnerDirect(p.x, p.y, p.owner);
    }
  }

  _flushToImageData() {
    // copy pixelBuffer into imageData.data
    this.imageData.data.set(this.pixelBuffer);
    // Blit into the temp canvas so drawImage() later respects transforms
    try {
      this._ctx.putImageData(this.imageData, 0, 0);
    } catch (e) {
      // Some browsers may throw on putImageData for large buffers; ignore
      console.warn("TerritoryLayer: putImageData failed", e);
    }
    this.dirty = false;
  }

  drawToContext(ctx) {
    if (this.dirty) this._flushToImageData();
    // Use drawImage on the internal canvas so the current ctx transform
    // (pan/zoom) is applied correctly.
    try {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._tempCanvas, 0, 0);
    } catch (e) {
      // As a final fallback, try putImageData (non-transformed) which may
      // still show something if drawImage fails.
      try {
        ctx.putImageData(this.imageData, 0, 0);
      } catch (e2) {
        // give up silently
      }
    }
  }

  getDebugStats() {
    return {
      width: this.width,
      height: this.height,
      dirty: this.dirty,
    };
  }
}

function hexToRgbSafe(hex) {
  if (!hex) return { r: 200, g: 200, b: 200 };
  const h = hex.replace("#", "");
  const bigint = parseInt(h, 16);
  return { r: (bigint >> 16) & 255, g: (bigint >> 8) & 255, b: bigint & 255 };
}
