import * as T from "three";
import { groundAt, mapSize, walls } from "./world.ts";

// Linear reflectance, generated once. Mipmaps average away seams and grain at range.
function surface(size: number, sample: (x: number, y: number) => number) {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i += 4) {
      pixels[i] = pixels[i + 1] = pixels[i + 2] = sample(x, y);
      pixels[i + 3] = 255;
    }
  }
  const texture = new T.DataTexture(new Uint8Array(pixels.buffer), size, size);
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function wallFinish() {
  let seed = 31;
  const noise = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296 - 0.5);
  const patches = Float32Array.from({ length: 32 * 32 }, noise);
  const texture = surface(512, (x, y) => {
    const u = x % 256, v = y % 64;
    const joint = u === 0 || v === 0 ? -38 : u === 1 || v === 1 ? 15 : 0;
    const edge = Math.min(x, 511 - x);
    const shade = 48 * Math.max(0, 1 - edge / 40) ** 2 + 86 * Math.max(0, 1 - y / 88) ** 2;
    const mottling = patches[(y >> 4) * 32 + (x >> 4)] * 8 + noise() * 24;
    return 231 + joint + mottling - shade;
  });
  texture.wrapS = T.RepeatWrapping;
  return texture;
}

// Anchor projection to the original wall so cutting a hole never restarts the pattern.
export function wallUV(g: T.BufferGeometry, b: typeof walls[number]) {
  const pos = g.getAttribute("position"), normal = g.getAttribute("normal");
  const uv = new T.BufferAttribute(new Float32Array(pos.count * 2), 2);
  const across = Math.max(1, Math.round(b.w / 5)) / b.w;
  const along = Math.max(1, Math.round(b.d / 5)) / b.d;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const u = Math.abs(normal.getX(i)) > 0.5 ? (z - b.z + b.d / 2) * along : (x - b.x + b.w / 2) * across;
    const v = Math.abs(normal.getY(i)) > 0.5 ? 0.5 : (pos.getY(i) - groundAt(x, z)) / 8;
    uv.setXY(i, u, v);
  }
  g.setAttribute("uv", uv);
}

const span = mapSize + 4;
export function groundUV(g: T.BufferGeometry) {
  const pos = g.getAttribute("position"), uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++)
    uv.setXY(i, 0.5 + pos.getX(i) / span, 0.5 + pos.getZ(i) / span);
}

export function groundFinish() {
  // Rasterize only the vicinity of each footprint. Overlaps use the darkest contact.
  const size = 512, scale = size / span, shade = new Uint8Array(size * size);
  for (const { x, z, w, d } of walls) {
    const cx = x * scale + size / 2, cy = z * scale + size / 2;
    const rx = w * scale / 2, ry = d * scale / 2, reach = 0.85 * scale;
    for (let j = Math.max(0, Math.floor(cy - ry - reach)); j < Math.min(size, cy + ry + reach); j++)
      for (let i = Math.max(0, Math.floor(cx - rx - reach)); i < Math.min(size, cx + rx + reach); i++) {
        const dx = Math.max(0, Math.abs(i + 0.5 - cx) - rx);
        const dz = Math.max(0, Math.abs(j + 0.5 - cy) - ry);
        const factor = Math.max(0, 1 - Math.sqrt(dx * dx + dz * dz) / reach);
        const index = j * size + i;
        shade[index] = Math.max(shade[index], 103 * factor * factor);
      }
  }
  return surface(size, (x, y) => 247 - shade[y * size + x]);
}
