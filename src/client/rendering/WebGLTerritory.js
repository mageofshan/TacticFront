// ═══════════════════════════════════════════════════════════════
// WEBGL TERRITORY RENDERER — GPU-accelerated tile ownership
// GDD §4: Shader-Based Country Coloring using texture buffers
// ═══════════════════════════════════════════════════════════════

import { CHUNK_SIZE, TERRAIN_COLORS, FACTION_COLORS } from "../../core/config/constants.js";
import { hexToRgb } from "../../core/utils/helpers.js";

// ── GLSL Vertex Shader ─────────────────────────────────────
// Maps clip-space directly to map-space so each framebuffer pixel = 1 tile.
// No camera transform — the Canvas2D context's pan/zoom handles the view.
const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_position;
out vec2 v_worldPos;

uniform vec2 u_mapSize;

void main() {
  // Convert clip-space [-1, 1] to world-space [0, mapSize]
  vec2 worldPos = (a_position * 0.5 + 0.5) * u_mapSize;
  v_worldPos = worldPos;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

// ── GLSL Fragment Shader ───────────────────────────────────
const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 v_worldPos;
out vec4 fragColor;

// Ownership texture: R channel = owner index (0 = neutral, 1-16 = factions)
uniform sampler2D u_ownershipTex;
uniform vec2 u_mapSize;

// Faction colors as array (RGBA packed)
uniform vec4 u_factionColors[16];

void main() {
  // Clamp to map bounds
  vec2 clamped = clamp(v_worldPos, vec2(0.0), u_mapSize - 1.0);
  
  // Sample ownership at this pixel's tile position (nearest neighbor for crisp borders)
  vec2 texCoord = clamped / u_mapSize;
  float ownerRaw = texture(u_ownershipTex, texCoord).r;
  int ownerIdx = int(round(ownerRaw * 255.0));
  
  if (ownerIdx == 0) {
    // Neutral terrain — base color
    fragColor = vec4(0.31, 0.38, 0.24, 1.0); // default grassland
  } else if (ownerIdx > 0 && ownerIdx <= 16) {
    // Owned by faction — use faction color
    vec4 color = u_factionColors[ownerIdx - 1];
    // Blend with terrain for natural look (50% overlay)
    vec4 terrainColor = vec4(0.31, 0.38, 0.24, 1.0);
    fragColor = mix(terrainColor, color, 0.5);
  } else {
    fragColor = vec4(0.2, 0.25, 0.2, 1.0);
  }
}
`;

const MAX_TEXTURE_SIZE = 4096; // fallback chunking threshold

export class WebGLTerritoryRenderer {
  constructor(state) {
    this.state = state;
    this.gl = null;
    this.program = null;
    this.ownershipTexture = null;
    this.pixelData = null; // Uint8Array of owner indices
    this.initialized = false;
    this.fallbackMode = false;

    // Pre-compute faction colors as float array for uniform
    this.factionColorData = new Float32Array(16 * 4); // 16 factions * RGBA
    this._updateFactionColors();

    // Offscreen canvas for compositing with Canvas2D
    this.canvas = document.createElement("canvas");
    this.canvas.style.display = "none";
    this._dirty = true;
  }

  /**
   * Initialize the OpenGL context and compile shaders.
   * Returns true if WebGL2 is available, false → caller should fallback.
   */
  init(mapWidth, mapHeight) {
    if (mapWidth <= 0 || mapHeight <= 0) return false;

    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    this.canvas.width = mapWidth;
    this.canvas.height = mapHeight;

    // Attempt WebGL2 context
    try {
      const gl = this.canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) throw new Error("WebGL2 not available");
      this.gl = gl;
    } catch (e) {
      console.warn("WebGL2 unavailable, falling back to Canvas2D territory layer", e);
      this.fallbackMode = true;
      return false;
    }

    const gl = this.gl;

    // Compile shaders
    const vs = this._compileShader(gl, VERTEX_SHADER_SOURCE, gl.VERTEX_SHADER);
    const fs = this._compileShader(gl, FRAGMENT_SHADER_SOURCE, gl.FRAGMENT_SHADER);
    if (!vs || !fs) {
      this.fallbackMode = true;
      return false;
    }

    this.program = gl.createProgram();
    gl.attachShader(this.program, vs);
    gl.attachShader(this.program, fs);
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      console.error("WebGL program link failed:", gl.getProgramInfoLog(this.program));
      this.fallbackMode = true;
      return false;
    }

    // Clean up shader objects
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Set up full-screen quad geometry (2 triangles covering clip space)
    const positions = new Float32Array([
      -1, -1,   1, -1,   -1,  1,
      -1,  1,   1, -1,    1,  1,
    ]);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(this.program, "a_position");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    // Store VAO reference
    this.vao = vao;

    // Get uniform locations
    this.uOwnershipTex = gl.getUniformLocation(this.program, "u_ownershipTex");
    this.uMapSize = gl.getUniformLocation(this.program, "u_mapSize");
    this.uFactionColors = gl.getUniformLocation(this.program, "u_factionColors");

    // Create ownership data texture
    this._createOwnershipTexture(gl);

    // Set viewport
    gl.viewport(0, 0, mapWidth, mapHeight);

    this.initialized = true;
    this._dirty = true;
    return true;
  }

  _createOwnershipTexture(gl) {
    // Create a 1-channel (R8) texture with owner indices
    this.pixelData = new Uint8Array(this.mapWidth * this.mapHeight);

    // Initialize from existing state chunks
    this.buildFromState();

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.R8,
      this.mapWidth, this.mapHeight, 0,
      gl.RED, gl.UNSIGNED_BYTE,
      this.pixelData
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.ownershipTexture = texture;
  }

  /**
   * Fill ownership data from current state chunks.
   */
  buildFromState() {
    if (!this.state || !this.state.chunks || !this.pixelData) return;

    const chunksX = Math.ceil(this.mapWidth / CHUNK_SIZE);
    const chunksY = Math.ceil(this.mapHeight / CHUNK_SIZE);

    for (let cy = 0; cy < chunksY; cy++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const key = `${cx},${cy}`;
        const chunk = this.state.chunks.get(key);
        if (!chunk) continue;

        for (let ly = 0; ly < CHUNK_SIZE; ly++) {
          for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const gx = cx * CHUNK_SIZE + lx;
            const gy = cy * CHUNK_SIZE + ly;
            if (gx >= this.mapWidth || gy >= this.mapHeight) continue;
            const idx = (ly * CHUNK_SIZE + lx) * 4;
            this.pixelData[gy * this.mapWidth + gx] = chunk[idx]; // owner byte
          }
        }
      }
    }

    this._dirty = true;
  }

  /**
   * Update ownership for a single tile and push to GPU.
   */
  setOwner(gx, gy, ownerIdx) {
    if (gx < 0 || gy < 0 || gx >= this.mapWidth || gy >= this.mapHeight) return;
    if (!this.pixelData) return;
    this.pixelData[gy * this.mapWidth + gx] = ownerIdx;

    // Upload to GPU — sub-image update for just this pixel
    if (this.gl && this.ownershipTexture) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.ownershipTexture);
      gl.texSubImage2D(
        gl.TEXTURE_2D, 0,
        gx, gy, 1, 1,
        gl.RED, gl.UNSIGNED_BYTE,
        new Uint8Array([ownerIdx])
      );
    }
    this._dirty = true;
  }

  /**
   * Batch-update multiple ownership changes for efficiency.
   */
  setOwnersBatch(updates) {
    if (!this.pixelData) return;
    for (const { x, y, owner } of updates) {
      if (x >= 0 && x < this.mapWidth && y >= 0 && y < this.mapHeight) {
        this.pixelData[y * this.mapWidth + x] = owner;
      }
    }

    // Full texture re-upload for batch (simpler than many sub-image calls)
    if (this.gl && this.ownershipTexture) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.ownershipTexture);
      gl.texSubImage2D(
        gl.TEXTURE_2D, 0,
        0, 0, this.mapWidth, this.mapHeight,
        gl.RED, gl.UNSIGNED_BYTE,
        this.pixelData
      );
    }
    this._dirty = true;
  }

  /**
   * Update faction colors (called when factions change).
   */
  _updateFactionColors() {
    const data = this.factionColorData;
    for (let i = 0; i < 16; i++) {
      const colorHex = FACTION_COLORS[i] || "#888888";
      const rgb = hexToRgb(colorHex);
      data[i * 4 + 0] = (rgb?.r ?? 128) / 255;
      data[i * 4 + 1] = (rgb?.g ?? 128) / 255;
      data[i * 4 + 2] = (rgb?.b ?? 128) / 255;
      data[i * 4 + 3] = 1.0;
    }
  }

  /**
   * Compile a GLSL shader from source.
   */
  _compileShader(gl, source, type) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("WebGL shader compile error:", gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  /**
   * Render the territory using WebGL.
   * Produces a map-aligned image (no camera transform — Canvas2D context handles pan/zoom).
   * Returns the offscreen canvas for compositing.
   */
  render() {
    if (this.fallbackMode || !this.initialized) return null;

    const gl = this.gl;
    if (!gl) return null;

    // Update faction colors if factions changed
    this._updateFactionColors();

    // Use the program
    gl.useProgram(this.program);

    // Bind VAO
    gl.bindVertexArray(this.vao);

    // Set uniforms
    gl.uniform2f(this.uMapSize, this.mapWidth, this.mapHeight);

    // Bind ownership texture to texture unit 0
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.ownershipTexture);
    gl.uniform1i(this.uOwnershipTex, 0);

    // Set faction colors uniform
    gl.uniform4fv(this.uFactionColors, this.factionColorData);

    // Clear
    gl.clearColor(0.1, 0.12, 0.14, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Draw the full-screen quad (6 vertices, 2 triangles)
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this._dirty = false;
    return this.canvas;
  }

  /**
   * Render the WebGL content (if dirty), then draw the territory onto a
   * Canvas2D context (for compatibility with MapRenderer).
   */
  drawToContext(ctx) {
    if (this.fallbackMode || !this.initialized) {
      return false;
    }

    // Only re-render the WebGL content when something changed
    if (this._dirty) {
      this.render();
    }

    try {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.canvas, 0, 0);
      return true;
    } catch (e) {
      console.warn("WebGLTerritory drawToContext failed:", e);
      return false;
    }
  }

  /**
   * Clean up GPU resources.
   */
  destroy() {
    if (this.gl) {
      const gl = this.gl;
      gl.deleteTexture(this.ownershipTexture);
      gl.deleteProgram(this.program);
      gl.deleteVertexArray(this.vao);
    }
    this.gl = null;
    this.initialized = false;
  }

  getDebugStats() {
    return {
      type: this.fallbackMode ? "Canvas2D (fallback)" : "WebGL2",
      initialized: this.initialized,
      mapSize: `${this.mapWidth}×${this.mapHeight}`,
      textureSize: this.pixelData ? `${(this.pixelData.byteLength / 1024 / 1024).toFixed(1)}MB` : "N/A",
    };
  }
}
