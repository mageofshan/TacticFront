import { CHUNK_SIZE } from "../../core/config/constants.js";

// Helper: hex to rgb
function hexToRgb(hex) {
  const h = hex.replace("#", "");
  const bigint = parseInt(h, 16);
  return { r: (bigint >> 16) & 255, g: (bigint >> 8) & 255, b: bigint & 255 };
}

self.onmessage = async (e) => {
  const { key, chunk, factions, terrainColors } = e.data;

  try {
    const pixels = new Uint8ClampedArray(CHUNK_SIZE * CHUNK_SIZE * 4);

    const factionColors = factions.map(hexToRgb);

    for (let i = 0; i < CHUNK_SIZE * CHUNK_SIZE; i++) {
      const owner = chunk[i * 4];
      const reinf = chunk[i * 4 + 1];
      const terr = chunk[i * 4 + 2];

      const base = terrainColors[terr] || [34, 85, 34];
      let r = base[0],
        g = base[1],
        b = base[2];

      if (owner > 0 && owner <= factionColors.length) {
        const fc = factionColors[owner - 1];
        const alpha = 0.4 + (reinf / 255) * 0.3;
        r = Math.round(base[0] * (1 - alpha) + fc.r * alpha);
        g = Math.round(base[1] * (1 - alpha) + fc.g * alpha);
        b = Math.round(base[2] * (1 - alpha) + fc.b * alpha);
      }

      pixels[i * 4] = r;
      pixels[i * 4 + 1] = g;
      pixels[i * 4 + 2] = b;
      pixels[i * 4 + 3] = 255;
    }

    const imageData = new ImageData(pixels, CHUNK_SIZE, CHUNK_SIZE);
    const bitmap = await createImageBitmap(imageData);

    // post back the ImageBitmap
    self.postMessage({ key, bitmap }, [bitmap]);
  } catch (err) {
    self.postMessage({ key, error: String(err) });
  }
};
