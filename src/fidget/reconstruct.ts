import type { Surf } from "@/fidget/outside";

/** The same basis the live camera uses. Position stays at the eye; motion is solved from the picture. */
export type Lens = {
  cx: number;
  cy: number;
  cz: number;
  fx: number;
  fy: number;
  fz: number;
  ux: number;
  uy: number;
  uz: number;
  rx: number;
  ry: number;
  rz: number;
  fov: number;
};

type V = { x: number; y: number; z: number };
type Feat = { x: number; y: number; s: number };

let prev: { feats: Feat[]; look: Lens; w: number; h: number } | null = null;
let cloud: { x: number; y: number; z: number; seen: number }[] = [];
let held: { surf: Surf; seen: number }[] = [];

export function resetModel() {
  prev = null;
  cloud = [];
  held = [];
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function dot(a: V, b: V) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: V, b: V): V {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function add(a: V, b: V, s = 1): V {
  return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
}

function ray(px: number, py: number, w: number, h: number, look: Lens): V {
  const tan = Math.tan(look.fov * 0.5);
  const aspect = w / Math.max(h, 1);
  const ndcX = ((px + 0.5) / w) * 2 - 1;
  const ndcY = 1 - ((py + 0.5) / h) * 2;
  let x = look.rx * ndcX * tan * aspect + look.ux * ndcY * tan + look.fx;
  let y = look.ry * ndcX * tan * aspect + look.uy * ndcY * tan + look.fy;
  let z = look.rz * ndcX * tan * aspect + look.uz * ndcY * tan + look.fz;
  const len = Math.hypot(x, y, z) || 1;
  x /= len;
  y /= len;
  z /= len;
  return { x, y, z };
}

function solve3(A: number[], b: number[]): V | null {
  const det = (m: number[]) =>
    m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) -
    m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) +
    m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
  const d = det(A);
  if (!(Math.abs(d) > 1e-8)) return null;
  const col = (c: number) => {
    const m = A.slice();
    m[c] = b[0]!;
    m[3 + c] = b[1]!;
    m[6 + c] = b[2]!;
    return det(m) / d;
  };
  return { x: col(0), y: col(1), z: col(2) };
}

function triangulate(o0: V, d0: V, o1: V, d1: V): V | null {
  const w0 = { x: o0.x - o1.x, y: o0.y - o1.y, z: o0.z - o1.z };
  const a = dot(d0, d0);
  const b = dot(d0, d1);
  const c = dot(d1, d1);
  const d = dot(d0, w0);
  const e = dot(d1, w0);
  const denom = a * c - b * b;
  if (!(Math.abs(denom) > 1e-6)) return null;
  const t = (b * e - c * d) / denom;
  const s = (a * e - b * d) / denom;
  if (!(t > 0.12 && s > 0.12 && t < 7 && s < 7)) return null;
  const p0 = add(o0, d0, t);
  const p1 = add(o1, d1, s);
  const gap = Math.hypot(p0.x - p1.x, p0.y - p1.y, p0.z - p1.z);
  if (gap > 0.16) return null;
  return { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5, z: (p0.z + p1.z) * 0.5 };
}

/**
 * Two real views. The floor (y = 0) gives the phone's shift, then the other
 * matches triangulate. This is the monocular piece ARCore solves with the
 * ground plane once the gyro has taken care of rotation.
 */
export function poseFromPairs(
  pairs: { ax: number; ay: number; bx: number; by: number }[],
  prevLook: Lens,
  look: Lens,
  w: number,
  h: number,
): { shift: V; points: V[] } | null {
  const o = { x: look.cx, y: look.cy, z: look.cz };
  const ata = [1e-4, 0, 0, 0, 1e-4, 0, 0, 0, 1e-4];
  const atb = [0, 0, 0];
  let floorN = 0;
  const scored: { d0: V; d1: V; floor: boolean }[] = [];
  for (const pair of pairs) {
    const d0 = ray(pair.ax, pair.ay, w, h, prevLook);
    const d1 = ray(pair.bx, pair.by, w, h, look);
    const floor = d0.y < -0.12 && d1.y < -0.12 && pair.ay > h * 0.55 && pair.by > h * 0.55;
    scored.push({ d0, d1, floor });
    if (!floor) continue;
    const t = -prevLook.cy / d0.y;
    if (!(t > 0.25 && t < 6)) continue;
    const p = {
      x: prevLook.cx + d0.x * t,
      y: 0,
      z: prevLook.cz + d0.z * t,
    };
    const rel = { x: p.x - o.x, y: p.y - o.y, z: p.z - o.z };
    const b = cross(rel, d1);
    const rows = [
      [0, d1.z, -d1.y, b.x],
      [-d1.z, 0, d1.x, b.y],
      [d1.y, -d1.x, 0, b.z],
    ];
    for (const row of rows) {
      for (let i = 0; i < 3; i++) {
        atb[i] = (atb[i] ?? 0) + row[i]! * row[3]!;
        for (let j = 0; j < 3; j++) ata[i * 3 + j] = (ata[i * 3 + j] ?? 0) + row[i]! * row[j]!;
      }
    }
    floorN += 1;
  }
  if (floorN < 4) return null;
  const shift = solve3(ata, atb);
  if (!shift) return null;
  const move = Math.hypot(shift.x, shift.y, shift.z);
  if (!(move > 0.008 && move < 0.55)) return null;
  const o1 = add(o, shift);
  const o0 = { x: prevLook.cx, y: prevLook.cy, z: prevLook.cz };
  const points: V[] = [];
  for (const item of scored) {
    if (item.floor) {
      const t = -o0.y / item.d0.y;
      if (t > 0.25 && t < 6) points.push(add(o0, item.d0, t));
      continue;
    }
    const hit = triangulate(o0, item.d0, o1, item.d1);
    if (!hit) continue;
    if (hit.y < 0.08 || hit.y > 1.45) continue;
    if (hit.z > 0.2 || hit.z < -4.2) continue;
    points.push(hit);
  }
  return { shift, points };
}

function corners(lum: Uint8Array, w: number, h: number): Feat[] {
  const found: Feat[] = [];
  const step = 6;
  for (let y = step; y < h - step; y += step) {
    for (let x = step; x < w - step; x += step) {
      let best = 0;
      let bx = x;
      let by = y;
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const i = (y + oy) * w + (x + ox);
          const gx = (lum[i + 1] ?? 0) - (lum[i - 1] ?? 0);
          const gy = (lum[i + w] ?? 0) - (lum[i - w] ?? 0);
          const s = gx * gx + gy * gy;
          if (s > best) {
            best = s;
            bx = x + ox;
            by = y + oy;
          }
        }
      }
      if (best > 1400) found.push({ x: bx, y: by, s: best });
    }
  }
  found.sort((a, b) => b.s - a.s);
  return found.slice(0, 56);
}

function match(prevFeats: Feat[], next: Feat[], lum0: Uint8Array | null, lum1: Uint8Array, w: number) {
  const pairs: { ax: number; ay: number; bx: number; by: number }[] = [];
  const used = new Set<number>();
  for (const feat of prevFeats) {
    let best = -1;
    let score = 18 * 18;
    for (let i = 0; i < next.length; i++) {
      if (used.has(i)) continue;
      const other = next[i]!;
      const d = (feat.x - other.x) ** 2 + (feat.y - other.y) ** 2;
      if (d > score) continue;
      if (lum0) {
        const a = lum0[feat.y * w + feat.x] ?? 0;
        const b = lum1[other.y * w + other.x] ?? 0;
        if (Math.abs(a - b) > 48) continue;
      }
      score = d;
      best = i;
    }
    if (best < 0) continue;
    used.add(best);
    const other = next[best]!;
    pairs.push({ ax: feat.x, ay: feat.y, bx: other.x, by: other.y });
  }
  return pairs;
}

function planesOf(points: V[], now: number): Surf[] {
  const bins = new Map<number, V[]>();
  for (const point of points) {
    if (point.y < 0.16) continue;
    const key = Math.round(point.y / 0.08);
    const list = bins.get(key) ?? [];
    list.push(point);
    bins.set(key, list);
  }
  const fresh: Surf[] = [];
  for (const list of bins.values()) {
    if (list.length < 5) continue;
    let x = 0;
    let y = 0;
    let z = 0;
    for (const point of list) {
      x += point.x;
      y += point.y;
      z += point.z;
    }
    x /= list.length;
    y /= list.length;
    z /= list.length;
    let yVar = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const point of list) {
      yVar += (point.y - y) ** 2;
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    yVar /= list.length;
    const hx = (maxX - minX) * 0.5;
    const hz = (maxZ - minZ) * 0.5;
    if (yVar > 0.004 || hx < 0.08 || hz < 0.08 || hx > 1.3 || hz > 1.2) continue;
    fresh.push({
      id: "cloud:0",
      kind: "table",
      x,
      y: y - 0.03,
      z,
      hx: clamp(hx + 0.04, 0.12, 1.15),
      hy: 0.03,
      hz: clamp(hz + 0.04, 0.12, 1.15),
      vx: 0,
      vy: 0,
      vz: 0,
    });
  }
  const next: { surf: Surf; seen: number }[] = [];
  for (const surf of fresh) {
    let prior: (typeof held)[number] | null = null;
    let best = 0.34;
    for (const old of held) {
      const d = Math.hypot(old.surf.x - surf.x, old.surf.z - surf.z);
      if (d < best && Math.abs(old.surf.y + old.surf.hy - (surf.y + surf.hy)) < 0.1) {
        best = d;
        prior = old;
      }
    }
    if (prior) {
      const k = 0.35;
      surf.x = prior.surf.x + (surf.x - prior.surf.x) * k;
      surf.y = prior.surf.y + (surf.y - prior.surf.y) * k;
      surf.z = prior.surf.z + (surf.z - prior.surf.z) * k;
      surf.hx = prior.surf.hx + (surf.hx - prior.surf.hx) * k;
      surf.hz = prior.surf.hz + (surf.hz - prior.surf.hz) * k;
      surf.id = prior.surf.id;
      next.push({ surf, seen: now });
    } else if (listReady(surf, points)) {
      let n = 0;
      const ids = new Set(held.map((item) => item.surf.id).concat(next.map((item) => item.surf.id)));
      while (ids.has(`cloud:${n}`)) n += 1;
      surf.id = `cloud:${n}`;
      next.push({ surf, seen: now });
    }
  }
  for (const old of held) {
    if (now - old.seen > 900) continue;
    if (next.some((item) => item.surf.id === old.surf.id)) continue;
    next.push(old);
  }
  held = next.slice(0, 4);
  return held.map((item) => item.surf);
}

function listReady(surf: Surf, points: V[]) {
  let n = 0;
  for (const point of points) {
    if (Math.abs(point.y - (surf.y + surf.hy)) > 0.06) continue;
    if (Math.abs(point.x - surf.x) > surf.hx) continue;
    if (Math.abs(point.z - surf.z) > surf.hz) continue;
    n += 1;
  }
  return n >= 5;
}

/** Fold one real camera frame into the room model. Returns planes the picture has agreed on. */
export function absorb(pixels: Uint8ClampedArray, w: number, h: number, look: Lens, now: number): Surf[] {
  const lum = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    lum[i] = ((pixels[o] ?? 0) + (pixels[o + 1] ?? 0) + (pixels[o + 2] ?? 0)) / 3;
  }
  const feats = corners(lum, w, h);
  let planes = held.map((item) => item.surf);
  if (prev && prev.w === w && prev.h === h && prev.feats.length > 8 && feats.length > 8) {
    const pairs = match(prev.feats, feats, null, lum, w);
    const posed = pairs.length >= 8 ? poseFromPairs(pairs, prev.look, look, w, h) : null;
    if (posed) {
      for (const point of posed.points) {
        let prior: (typeof cloud)[number] | null = null;
        let best = 0.1;
        for (const old of cloud) {
          const d = Math.hypot(old.x - point.x, old.y - point.y, old.z - point.z);
          if (d < best) {
            best = d;
            prior = old;
          }
        }
        if (prior) {
          prior.x += (point.x - prior.x) * 0.45;
          prior.y += (point.y - prior.y) * 0.45;
          prior.z += (point.z - prior.z) * 0.45;
          prior.seen = now;
        } else {
          cloud.push({ ...point, seen: now });
        }
      }
      cloud = cloud.filter((point) => now - point.seen < 1600).slice(-140);
      planes = planesOf(
        cloud.map((point) => ({ x: point.x, y: point.y, z: point.z })),
        now,
      );
    }
  }
  prev = { feats, look: { ...look }, w, h };
  return planes;
}
