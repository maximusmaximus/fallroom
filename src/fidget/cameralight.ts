import { PIECE } from "@/fidget/pieces";

/** Light read off a camera frame. Directions are in the picture: x right, y up, z toward the lens. */
export type Probe = {
  lum: number;
  ar: number;
  ag: number;
  ab: number;
  kr: number;
  kg: number;
  kb: number;
  lx: number;
  ly: number;
  lz: number;
  gr: number;
  gg: number;
  gb: number;
};

export type Finish = { rough: number; metal: number; glass: number };

export function finishOf(kind: string): Finish {
  const material = (PIECE as Record<string, { material: string } | undefined>)[kind]?.material ?? "matte()";
  if (material === "chrome") return { rough: 0.05, metal: 1, glass: 0 };
  if (material === "gold") return { rough: 0.16, metal: 1, glass: 0 };
  if (material.startsWith("metal")) {
    const n = Number(material.match(/[\d.]+/)?.[0] ?? 0.3);
    return { rough: Math.min(0.65, 0.08 + n), metal: 0.92, glass: 0 };
  }
  if (material.startsWith("gem")) return { rough: 0.04, metal: 0.06, glass: 0.78 };
  if (material === "ice") return { rough: 0.04, metal: 0, glass: 0.7 };
  if (material.startsWith("jelly")) return { rough: 0.18, metal: 0, glass: 0.42 };
  if (material.startsWith("glass")) {
    const frosted = material.includes("frosted") || material.includes("hammered") || material.includes("wavy");
    return { rough: frosted ? 0.4 : 0.05, metal: 0, glass: frosted ? 0.34 : 0.6 };
  }
  return { rough: 0.86, metal: 0.02, glass: 0 };
}

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Where the brightness is, and what color the room is throwing. */
export function probeImage(data: Uint8ClampedArray, w: number, h: number): Probe {
  const cols = 6;
  const rows = 4;
  const cell = new Float64Array(cols * rows);
  const cr = new Float64Array(cols * rows);
  const cg = new Float64Array(cols * rows);
  const cb = new Float64Array(cols * rows);
  const cn = new Float64Array(cols * rows);
  const stepX = Math.max(1, Math.floor(w / 48));
  const stepY = Math.max(1, Math.floor(h / 32));
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumL = 0;
  let n = 0;
  let gR = 0;
  let gG = 0;
  let gB = 0;
  let gn = 0;
  for (let y = 0; y < h; y += stepY) {
    for (let x = 0; x < w; x += stepX) {
      const i = (y * w + x) * 4;
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumR += r;
      sumG += g;
      sumB += b;
      sumL += l;
      n += 1;
      const cx = Math.min(cols - 1, Math.floor((x / w) * cols));
      const cy = Math.min(rows - 1, Math.floor((y / h) * rows));
      const k = cy * cols + cx;
      cell[k] += l;
      cr[k] += r;
      cg[k] += g;
      cb[k] += b;
      cn[k] += 1;
      if (y > h * 0.62) {
        gR += r;
        gG += g;
        gB += b;
        gn += 1;
      }
    }
  }
  let best = -1;
  let bx = 0;
  let by = 0;
  let keyR = 1;
  let keyG = 1;
  let keyB = 1;
  for (let k = 0; k < cell.length; k++) {
    if (!cn[k]) continue;
    const l = cell[k] / cn[k];
    if (l <= best) continue;
    best = l;
    bx = k % cols;
    by = Math.floor(k / cols);
    keyR = cr[k] / cn[k];
    keyG = cg[k] / cn[k];
    keyB = cb[k] / cn[k];
  }
  const nx = ((bx + 0.5) / cols) * 2 - 1;
  const ny = 1 - ((by + 0.5) / rows) * 2;
  let lx = nx;
  let ly = ny;
  let lz = 0.72;
  const len = Math.hypot(lx, ly, lz) || 1;
  lx /= len;
  ly /= len;
  lz /= len;
  const inv = n || 1;
  const ginv = gn || 1;
  return {
    lum: sumL / inv,
    ar: sumR / inv,
    ag: sumG / inv,
    ab: sumB / inv,
    kr: keyR,
    kg: keyG,
    kb: keyB,
    lx,
    ly,
    lz,
    gr: gR / ginv,
    gg: gG / ginv,
    gb: gB / ginv,
  };
}

function hex(color: string) {
  const n = color.startsWith("#") ? color.slice(1) : color;
  const v = Number.parseInt(n.length === 3 ? n.replace(/./g, (c) => c + c) : n.slice(0, 6), 16);
  if (!Number.isFinite(v)) return { r: 0.7, g: 0.7, b: 0.7 };
  return { r: ((v >> 16) & 255) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255 };
}

function at(data: Uint8ClampedArray, w: number, h: number, u: number, v: number) {
  const x = Math.max(0, Math.min(w - 1, Math.round(u * (w - 1))));
  const y = Math.max(0, Math.min(h - 1, Math.round(v * (h - 1))));
  const i = (y * w + x) * 4;
  return { r: data[i] / 255, g: data[i + 1] / 255, b: data[i + 2] / 255 };
}

type Toy = { x: number; y: number; z: number; r: number; scale: number; color: string; kind: string };

/**
 * Paint a toy into the camera frame using that frame as its light and its reflection.
 * `src` is the untouched camera picture. `frame` is what gets drawn.
 */
export function shadeToy(
  frame: Uint8ClampedArray,
  src: Uint8ClampedArray,
  w: number,
  h: number,
  aspect: number,
  probe: Probe,
  body: Toy,
  project: (x: number, y: number, z: number, aspect: number) => { u: number; v: number } | null,
  radiusOf: (body: { r: number; scale: number }) => number,
) {
  const hit = project(body.x, body.y, body.z, aspect);
  if (!hit) return;
  const rad = radiusOf(body);
  const edge = project(body.x + rad, body.y, body.z, aspect);
  const px = hit.u * w;
  const py = (1 - hit.v) * h;
  let pr = edge ? Math.hypot((edge.u - hit.u) * w, (edge.v - hit.v) * h) : 14;
  pr = Math.max(8, Math.min(78, pr));
  const finish = finishOf(body.kind);
  const albedo = hex(body.color);
  const x0 = Math.max(0, Math.floor(px - pr * 1.35));
  const x1 = Math.min(w - 1, Math.ceil(px + pr * 1.35));
  const y0 = Math.max(0, Math.floor(py - pr));
  const y1 = Math.min(h - 1, Math.ceil(py + pr * 1.45));
  const shadow = 0.42 + (1 - probe.lum) * 0.4;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - px) / pr;
      const dy = (py - y) / pr;
      const disc = dx * dx + dy * dy;
      const i = (y * w + x) * 4;
      const onFloor = dy < -0.15 && dx * dx + ((dy + 0.85) / 0.42) * ((dy + 0.85) / 0.42) < 1;
      if (disc > 1) {
        if (!onFloor) continue;
        frame[i] = Math.round(src[i] * shadow);
        frame[i + 1] = Math.round(src[i + 1] * shadow);
        frame[i + 2] = Math.round(src[i + 2] * shadow);
        continue;
      }
      const nz = Math.sqrt(Math.max(0, 1 - disc));
      const nx = dx;
      const ny = dy;
      const ndotl = Math.max(0, nx * probe.lx + ny * probe.ly + nz * probe.lz);
      const wrap = 0.34 + 0.66 * ndotl;
      const lift = 0.62 + probe.lum * 0.55;
      const form = 0.56 + 0.44 * wrap;
      const bounce = Math.max(0, -ny);
      let r = albedo.r * lift * (form * 0.8 + probe.ar * 0.2) + albedo.r * probe.gr * bounce * 0.18;
      let g = albedo.g * lift * (form * 0.8 + probe.ag * 0.2) + albedo.g * probe.gg * bounce * 0.18;
      let b = albedo.b * lift * (form * 0.8 + probe.ab * 0.2) + albedo.b * probe.gb * bounce * 0.18;
      const rx = 2 * nz * nx;
      const ry = 2 * nz * ny;
      const taps = finish.rough > 0.55 ? 1 : 3;
      let rr = 0;
      let rg = 0;
      let rb = 0;
      for (let t = 0; t < taps; t++) {
        const jx = (t - 1) * finish.rough * 0.07;
        const jy = ((t % 2) - 0.5) * finish.rough * 0.07;
        const sample = at(src, w, h, clamp01(0.5 + rx * 0.46 + jx), clamp01(0.5 - ry * 0.46 + jy));
        rr += sample.r;
        rg += sample.g;
        rb += sample.b;
      }
      rr /= taps;
      rg /= taps;
      rb /= taps;
      const fres = 0.04 + 0.96 * Math.pow(1 - nz, 5);
      const refl = finish.metal * 0.9 + fres * (1 - finish.rough) * 0.72;
      const behindR = src[i] / 255;
      const behindG = src[i + 1] / 255;
      const behindB = src[i + 2] / 255;
      const see = finish.glass * (0.22 + 0.5 * nz);
      const spec = Math.pow(ndotl, Math.max(8, 64 * (1.05 - finish.rough))) * (1 - finish.rough) * 0.55;
      r = r * (1 - finish.metal) * (1 - see) + rr * refl + behindR * see + spec * probe.kr;
      g = g * (1 - finish.metal) * (1 - see) + rg * refl + behindG * see + spec * probe.kg;
      b = b * (1 - finish.metal) * (1 - see) + rb * refl + behindB * see + spec * probe.kb;
      const rim = Math.min(1, nz * 2.4);
      frame[i] = Math.round(clamp01(r * rim + behindR * (1 - rim)) * 255);
      frame[i + 1] = Math.round(clamp01(g * rim + behindG * (1 - rim)) * 255);
      frame[i + 2] = Math.round(clamp01(b * rim + behindB * (1 - rim)) * 255);
    }
  }
}
