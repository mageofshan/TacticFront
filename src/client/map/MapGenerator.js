// ═══════════════════════════════════════════════════════════════
// MAP GENERATOR — Procedural terrain using Perlin noise
// ═══════════════════════════════════════════════════════════════

import { CHUNK_SIZE, TERRAIN, MAP_SIZES } from "../../core/config/constants.js";
import { PerlinNoise, randInt, distance } from "../../core/utils/helpers.js";

export class MapGenerator {
  /**
   * Generate a full map with terrain
   * @param {string} sizeKey - 'small'|'medium'|'large'|'epic'
   * @param {number} seed
   * @returns {{ chunks: Map, width: number, height: number, cities: Array }}
   */
  static generate(sizeKey = "small", seed = Date.now()) {
    const size = MAP_SIZES[sizeKey];
    const w = size.w;
    const h = size.h;
    const chunks = new Map();

    const elevation = new PerlinNoise(seed);
    const moisture = new PerlinNoise(seed + 1000);
    const temperature = new PerlinNoise(seed + 2000);

    const chunksX = Math.ceil(w / CHUNK_SIZE);
    const chunksY = Math.ceil(h / CHUNK_SIZE);

    // Generate terrain for each chunk
    for (let cy = 0; cy < chunksY; cy++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * 4);

        for (let ly = 0; ly < CHUNK_SIZE; ly++) {
          for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const gx = cx * CHUNK_SIZE + lx;
            const gy = cy * CHUNK_SIZE + ly;

            if (gx >= w || gy >= h) {
              // Out of map bounds — mark as water
              const idx = (ly * CHUNK_SIZE + lx) * 4;
              data[idx] = 0; // no owner
              data[idx + 1] = 0; // no reinforcement
              data[idx + 2] = TERRAIN.WATER;
              data[idx + 3] = 0; // no building
              continue;
            }

            const terrain = MapGenerator._classifyTerrain(
              gx,
              gy,
              w,
              h,
              elevation,
              moisture,
              temperature,
            );
            const idx = (ly * CHUNK_SIZE + lx) * 4;
            data[idx] = 0; // no owner (neutral)
            data[idx + 1] = 0; // no reinforcement
            data[idx + 2] = terrain;
            data[idx + 3] = 0; // no building
          }
        }

        chunks.set(`${cx},${cy}`, data);
      }
    }

    // Post-process: add rivers
    MapGenerator._addRivers(chunks, w, h, elevation, seed);

    // Post-process: ensure coastal tiles
    MapGenerator._addCoasts(chunks, w, h);

    // Generate cities
    const cities = MapGenerator._placeCities(chunks, w, h, sizeKey);

    return { chunks, width: w, height: h, cities };
  }

  /**
   * Async non-blocking generator-style map production.
   * Calls onProgress(percent, { cx, cy, key }) after each chunk row batch.
   */
  static async generateAsync(
    sizeKey = "small",
    seed = Date.now(),
    onProgress = null,
    targetMap = null,
  ) {
    const size = MAP_SIZES[sizeKey];
    const w = size.w;
    const h = size.h;
    const chunks = new Map();

    // If a targetMap (usually state.chunks) is provided, we will populate it as we go
    const writeToTarget = (key, data) => {
      if (targetMap && typeof targetMap.set === "function") {
        try {
          targetMap.set(key, data);
        } catch (e) {
          /* ignore */
        }
      }
      chunks.set(key, data);
    };

    const elevation = new PerlinNoise(seed);
    const moisture = new PerlinNoise(seed + 1000);
    const temperature = new PerlinNoise(seed + 2000);

    const chunksX = Math.ceil(w / CHUNK_SIZE);
    const chunksY = Math.ceil(h / CHUNK_SIZE);

    // Generate terrain chunk-by-chunk but yield back to the event loop periodically
    try {
      for (let cy = 0; cy < chunksY; cy++) {
        for (let cx = 0; cx < chunksX; cx++) {
          const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * 4);

          for (let ly = 0; ly < CHUNK_SIZE; ly++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) {
              const gx = cx * CHUNK_SIZE + lx;
              const gy = cy * CHUNK_SIZE + ly;

              if (gx >= w || gy >= h) {
                const idx = (ly * CHUNK_SIZE + lx) * 4;
                data[idx] = 0;
                data[idx + 1] = 0;
                data[idx + 2] = TERRAIN.WATER;
                data[idx + 3] = 0;
                continue;
              }

              const terrain = MapGenerator._classifyTerrain(
                gx,
                gy,
                w,
                h,
                elevation,
                moisture,
                temperature,
              );
              const idx = (ly * CHUNK_SIZE + lx) * 4;
              data[idx] = 0;
              data[idx + 1] = 0;
              data[idx + 2] = terrain;
              data[idx + 3] = 0;
            }
          }

          // write to targetMap if provided so main can observe partial map
          writeToTarget(`${cx},${cy}`, data);
        }

        // Yield control so the UI thread can breathe. Report progress per row.
        if (typeof onProgress === "function") {
          const percent = Math.round(((cy + 1) / chunksY) * 100);
          try {
            onProgress(percent, { cy, chunksY });
          } catch (e) {
            /* ignore */
          }
        }

        // Small pause to avoid blocking for large maps
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } catch (err) {
      console.error("MapGenerator.generateAsync failed", err);
      if (typeof onProgress === "function") {
        try {
          onProgress(100, { error: String(err), finished: true });
        } catch (e) { }
      }
      // return partial map
      const cities = MapGenerator._placeCities(chunks, w, h, sizeKey);
      return { chunks, width: w, height: h, cities };
    }

    // Post-process: add rivers, coasts, and cities (these are relatively quick)
    // Post-process: add rivers, coasts, and cities (these are relatively quick)
    try {
      MapGenerator._addRivers(chunks, w, h, elevation, seed);
      MapGenerator._addCoasts(chunks, w, h);
      const cities = MapGenerator._placeCities(chunks, w, h, sizeKey);

      if (typeof onProgress === "function") onProgress(100, { finished: true });
      return { chunks, width: w, height: h, cities };
    } catch (err) {
      console.error("Map post-processing failed", err);
      if (typeof onProgress === "function") {
        try {
          onProgress(100, { error: String(err), finished: true });
        } catch (e) { }
      }
      const cities = MapGenerator._placeCities(chunks, w, h, sizeKey);
      return { chunks, width: w, height: h, cities };
    }
  }

  static _classifyTerrain(x, y, w, h, elev, moist, temp) {
    // Generate continents with Perlin noise
    const e = elev.fbm(x * 0.0015, y * 0.0015, 6, 2, 0.5);
    const m = moist.fbm(x * 0.002, y * 0.002, 4, 2, 0.5);
    const t = temp.fbm(x * 0.003, y * 0.003, 3, 2, 0.5);

    // Latitude (0 at equator, 1 at poles)
    const lat = Math.abs(y / h - 0.5) * 2;

    if (e < 0.5) return TERRAIN.WATER;
    if (e < 0.53) return TERRAIN.COAST;

    if (e > 0.8) return TERRAIN.MOUNTAIN;

    // Snow near poles or high altitude
    if (lat > 0.8 || (lat > 0.65 && e > 0.7)) return TERRAIN.SNOW;

    // Desert in mid latitudes where moisture is low
    if (lat > 0.15 && lat < 0.55 && m < 0.45 && e < 0.7) return TERRAIN.DESERT;

    // Forest where moisture is high
    if (m > 0.55 && e < 0.75) return TERRAIN.FOREST;

    return TERRAIN.GRASSLAND;
  }

  static _addRivers(chunks, w, h, elev, seed) {
    const riverNoise = new PerlinNoise(seed + 5000);
    const numRivers = Math.max(3, Math.floor((w * h) / 100000));

    for (let r = 0; r < numRivers; r++) {
      // Start rivers from mountains
      let rx = randInt(w * 0.2, w * 0.8);
      let ry = randInt(h * 0.2, h * 0.8);

      // Find nearest high point
      let bestE = 0;
      for (let tries = 0; tries < 20; tries++) {
        const tx = randInt(w * 0.15, w * 0.85);
        const ty = randInt(h * 0.15, h * 0.85);
        const e = elev.fbm(tx * 0.008, ty * 0.008, 5, 2, 0.5);
        if (e > bestE && e < 0.8) {
          bestE = e;
          rx = tx;
          ry = ty;
        }
      }

      // Flow downhill
      for (let step = 0; step < 200; step++) {
        if (rx < 1 || ry < 1 || rx >= w - 1 || ry >= h - 1) break;

        const cx = Math.floor(rx / CHUNK_SIZE);
        const cy = Math.floor(ry / CHUNK_SIZE);
        const key = `${cx},${cy}`;
        const chunk = chunks.get(key);
        if (!chunk) break;

        const lx = rx - cx * CHUNK_SIZE;
        const ly = ry - cy * CHUNK_SIZE;
        const idx = (ly * CHUNK_SIZE + lx) * 4;
        const curTerrain = chunk[idx + 2];

        if (curTerrain === TERRAIN.WATER || curTerrain === TERRAIN.COAST) break;
        chunk[idx + 2] = TERRAIN.RIVER;

        // Flow toward lowest neighbor with noise jitter
        const dirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ];
        let bestDir = dirs[0];
        let lowestE = Infinity;
        for (const [dx, dy] of dirs) {
          const nx = rx + dx,
            ny = ry + dy;
          const e = elev.fbm(nx * 0.008, ny * 0.008, 5, 2, 0.5);
          const jitter = riverNoise.noise(nx * 0.1, ny * 0.1) * 0.05;
          if (e + jitter < lowestE) {
            lowestE = e + jitter;
            bestDir = [dx, dy];
          }
        }
        rx += bestDir[0];
        ry += bestDir[1];
      }
    }
  }

  static _addCoasts(chunks, w, h) {
    // Convert water tiles adjacent to land into coast tiles
    const chunksX = Math.ceil(w / CHUNK_SIZE);
    const chunksY = Math.ceil(h / CHUNK_SIZE);

    const isLand = (gx, gy) => {
      if (gx < 0 || gy < 0 || gx >= w || gy >= h) return false;
      const cx = Math.floor(gx / CHUNK_SIZE);
      const cy = Math.floor(gy / CHUNK_SIZE);
      const chunk = chunks.get(`${cx},${cy}`);
      if (!chunk) return false;
      const lx = gx - cx * CHUNK_SIZE;
      const ly = gy - cy * CHUNK_SIZE;
      const t = chunk[(ly * CHUNK_SIZE + lx) * 4 + 2];
      return t !== TERRAIN.WATER && t !== TERRAIN.COAST;
    };

    for (let cy = 0; cy < chunksY; cy++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const chunk = chunks.get(`${cx},${cy}`);
        if (!chunk) continue;

        for (let ly = 0; ly < CHUNK_SIZE; ly++) {
          for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const gx = cx * CHUNK_SIZE + lx;
            const gy = cy * CHUNK_SIZE + ly;
            const idx = (ly * CHUNK_SIZE + lx) * 4;

            if (chunk[idx + 2] === TERRAIN.WATER) {
              // Check if any neighbor is land
              for (const [dx, dy] of [
                [-1, 0],
                [1, 0],
                [0, -1],
                [0, 1],
              ]) {
                if (isLand(gx + dx, gy + dy)) {
                  chunk[idx + 2] = TERRAIN.COAST;
                  break;
                }
              }
            }
          }
        }
      }
    }
  }

  static _placeCities(chunks, w, h, sizeKey) {
    const cities = [];
    const numCities = {
      small: { capital: 10, city: 20, town: 40 },
      medium: { capital: 20, city: 50, town: 100 },
      large: { capital: 40, city: 100, town: 200 },
      epic: { capital: 100, city: 250, town: 500 },
    }[sizeKey];

    const isValidCityTile = (x, y) => {
      if (x < 30 || y < 30 || x >= w - 30 || y >= h - 30) return false;
      const cx = Math.floor(x / CHUNK_SIZE);
      const cy = Math.floor(y / CHUNK_SIZE);
      const chunk = chunks.get(`${cx},${cy}`);
      if (!chunk) return false;
      const lx = x - cx * CHUNK_SIZE;
      const ly = y - cy * CHUNK_SIZE;
      const t = chunk[(ly * CHUNK_SIZE + lx) * 4 + 2];
      return t === TERRAIN.GRASSLAND || t === TERRAIN.FOREST;
    };

    const minDist =
      (Math.min(w, h) /
        Math.sqrt(numCities.capital + numCities.city + numCities.town)) *
      0.5;

    const placeCity = (tier) => {
      for (let attempts = 0; attempts < 500; attempts++) {
        const x = randInt(50, w - 50);
        const y = randInt(50, h - 50);
        if (!isValidCityTile(x, y)) continue;

        // Check distance from existing cities
        const tooClose = cities.some((c) => distance(c.x, c.y, x, y) < minDist);
        if (tooClose) continue;

        cities.push({
          id: `city_${cities.length}`,
          x,
          y,
          tier,
          garrison: { town: 800, city: 2400, capital: 6000 }[tier],
          factionId: null,
          influence: { town: 3, city: 5, capital: 8 }[tier],
        });
        return true;
      }
      return false;
    };

    for (let i = 0; i < numCities.capital; i++) placeCity("capital");
    for (let i = 0; i < numCities.city; i++) placeCity("city");
    for (let i = 0; i < numCities.town; i++) placeCity("town");

    return cities;
  }
}
