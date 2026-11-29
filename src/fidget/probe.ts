import { EYE, LIVE_FOV, currentSurfaces, observeScene, shell, type Escapee, type Surf } from "@/fidget/outside";

export type Look = {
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

type Blob = { x: number; y: number; z: number; t: number };

let prev: Uint8ClampedArray | null = null;
let prevAt = 0;
let memory: Blob[] = [];
let smoothFar = 2.6;
let farReady = false;
let smoothHalf = 1.65;
let heldTables: { surf: Surf; mask: { x0: number; y0: number; x1: number; y1: number }; seen: number }[] = [];

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function skin(r: number, g: number, b: number) {
  return r > 105 && g > 48 && b > 28 && r > g + 12 && r > b + 12 && Math.abs(r - g) > 12;
}

function ray(px: number, py: number, w: number, h: number, look: Look) {
  const tan = Math.tan(look.fov * 0.5);
  const aspect = w / Math.max(h, 1);
  const ndcX = ((px + 0.5) / w) * 2 - 1;
  const ndcY = 1 - ((py + 0.5) / h) * 2;
  const x = look.rx * ndcX * tan * aspect + look.ux * ndcY * tan + look.fx;
  const y = look.ry * ndcX * tan * aspect + look.uy * ndcY * tan + look.fy;
  const z = look.rz * ndcX * tan * aspect + look.uz * ndcY * tan + look.fz;
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

function onFloor(px: number, py: number, w: number, h: number, look: Look) {
  const dir = ray(px, py, w, h, look);
  if (!(dir.y < -0.05)) return null;
  const t = -look.cy / dir.y;
  if (!(t > 0.2 && t < 7)) return null;
  return { x: look.cx + dir.x * t, y: 0, z: look.cz + dir.z * t, t };
}

/** Floor, walls, and the flat faces of whatever the camera can outline. */
export function readSurfaces(pixels: Uint8ClampedArray, w: number, h: number, look: Look, now: number): Surf[] {
  const lum = new Uint8Array(w * h);
  const mark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const r = pixels[o] ?? 0;
    const g = pixels[o + 1] ?? 0;
    const b = pixels[o + 2] ?? 0;
    lum[i] = (r + g + b) / 3;
  }
  const floorLum = bandMedian(lum, w, h, Math.floor(h * 0.8), h);
  const traced = traceEdges(lum, w, h);
  const runs = bridgeRuns(traced.horiz);
  const ground = pickGround(runs, lum, w, h, floorLum, look);
  let measured = 0;
  if (ground) {
    const depths: number[] = [];
    for (const u of [0.2, 0.5, 0.8]) {
      const hit = onFloor(ground.x0 + (ground.x1 - ground.x0) * u, ground.y, w, h, look);
      if (hit) depths.push(-hit.z);
    }
    if (depths.length) {
      depths.sort((a, b) => a - b);
      measured = depths[depths.length >> 1] ?? 0;
    }
  }
  if (measured) {
    const next = clamp(measured, 1.15, 4.2);
    smoothFar = farReady ? smoothFar + (next - smoothFar) * 0.28 : next;
    farReady = true;
  }
  const far = smoothFar;
  const floorY = ground?.y ?? Math.floor(h * 0.45);
  const half = visibleHalf(look, w, h, floorY);
  smoothHalf = smoothHalf + (half - smoothHalf) * (farReady ? 0.3 : 1);

  const tables = fitTables(runs, traced.sides, ground, lum, w, h, look, floorLum, far, now);
  const tableMask = tables.map((table) => table.mask);
  const edged = fitEdgeItems(traced.sides, runs, tableMask, ground, lum, pixels, w, h, look, floorLum, now);

  const dt = prev && prevAt ? clamp((now - prevAt) / 1000, 0.05, 0.4) : 0.12;
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    const y = (i / w) | 0;
    const o = i * 4;
    const r = pixels[o] ?? 0;
    const g = pixels[o + 1] ?? 0;
    const b = pixels[o + 2] ?? 0;
    const covered = tableMask.some((mask) => x >= mask.x0 && x <= mask.x1 && y >= mask.y0 && y <= mask.y1);
    if (covered) continue;
    if (skin(r, g, b)) mark[i] = 2;
    else if (y > floorY && Math.abs((lum[i] ?? 0) - floorLum) > 30) mark[i] = 1;
  }
  if (!prev || prev.length !== lum.length) prev = new Uint8ClampedArray(w * h);
  prev.set(lum);
  prevAt = now;

  const seen: number[] = [];
  const blobs: { minX: number; minY: number; maxX: number; maxY: number; skin: number; n: number }[] = [];
  const stack: number[] = [];
  for (let i = 0; i < mark.length; i++) {
    if (!mark[i] || seen[i]) continue;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    let tone = 0;
    let n = 0;
    const seedKind = mark[i];
    stack.push(i);
    seen[i] = 1;
    while (stack.length && n < 2400) {
      const cur = stack.pop() ?? 0;
      const x = cur % w;
      const y = (cur / w) | 0;
      n += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      const o = cur * 4;
      if (skin(pixels[o] ?? 0, pixels[o + 1] ?? 0, pixels[o + 2] ?? 0)) tone += 1;
      const neighbors = [cur - 1, cur + 1, cur - w, cur + w];
      for (const next of neighbors) {
        if (next < 0 || next >= mark.length || mark[next] !== seedKind || seen[next]) continue;
        if (next % w === 0 && cur % w === w - 1) continue;
        if (cur % w === 0 && next % w === w - 1) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    if (n >= 18 && n < w * h * 0.22) blobs.push({ minX, minY, maxX, maxY, skin: tone / n, n });
  }
  blobs.sort((a, b) => b.n - a.n);

  const obstacles: Surf[] = [];
  const nextMem: Blob[] = [];
  for (const item of edged) {
    let prior: Blob | null = null;
    let best = 0.45;
    for (const old of memory) {
      const d = Math.hypot(old.x - item.x, old.z - item.z);
      if (d < best) {
        best = d;
        prior = old;
      }
    }
    item.vx = prior ? clamp((item.x - prior.x) / dt, -2.5, 2.5) : 0;
    item.vz = prior ? clamp((item.z - prior.z) / dt, -2.5, 2.5) : 0;
    nextMem.push({ x: item.x, y: item.y, z: item.z, t: now });
  }
  const aspect = w / Math.max(h, 1);
  const tan = Math.tan((look.fov || LIVE_FOV) * 0.5);
  for (const blob of blobs.slice(0, 4)) {
    const cx = (blob.minX + blob.maxX) * 0.5;
    const cy = (blob.minY + blob.maxY) * 0.5;
    const hit = onFloor(cx, Math.max(cy, blob.maxY), w, h, look);
    const bw = blob.maxX - blob.minX + 1;
    const bh = blob.maxY - blob.minY + 1;
    const kind = blob.skin > 0.42 ? "hand" : "box";
    if (kind === "hand" && bw > bh * 2.2 && bw > w * 0.22) continue;
    let x = 0;
    let y = 0;
    let z = 0;
    let hx = 0.1;
    let hy = 0.1;
    let hz = 0.1;
    if (hit) {
      hx = clamp(((bw / w) * hit.t * tan * aspect) * 0.5, 0.06, 0.48);
      hy = clamp(((bh / h) * hit.t * tan) * 0.5, 0.07, 0.55);
      hz = clamp(Math.max(hx * 0.65, 0.08), 0.08, 0.36);
      if (kind === "box") {
        const lipY = blob.minY + Math.max(1, bh * 0.2);
        const stood = standHeight(cx, lipY, hit.z, w, h, look);
        if (stood) hy = clamp(Math.min(stood * 0.5, hy * 1.25), 0.07, 0.7);
      }
      x = hit.x;
      y = hy;
      z = hit.z;
      if (kind === "box" && edged.some((item) => Math.hypot(item.x - x, item.z - z) < 0.34)) continue;
    } else if (kind === "hand") {
      const dir = ray(cx, cy, w, h, look);
      const t = 1.15;
      x = look.cx + dir.x * t;
      y = clamp(look.cy + dir.y * t, 0.15, 1.9);
      z = look.cz + dir.z * t;
      hx = 0.09;
      hy = 0.09;
      hz = 0.09;
    } else continue;
    let prior: Blob | null = null;
    let best = 0.55;
    for (const old of memory) {
      const d = Math.hypot(old.x - x, old.z - z);
      if (d < best) {
        best = d;
        prior = old;
      }
    }
    const vx = prior ? (x - prior.x) / dt : 0;
    const vz = prior ? (z - prior.z) / dt : 0;
    obstacles.push({
      id: `${kind}:${obstacles.length}`,
      kind,
      x,
      y,
      z,
      hx,
      hy,
      hz,
      vx: clamp(vx, -2.5, 2.5),
      vy: 0,
      vz: clamp(vz, -2.5, 2.5),
    });
    nextMem.push({ x, y, z, t: now });
  }
  memory = nextMem;
  const built = [...sizedShell(far, smoothHalf), ...tables.map((table) => table.surf), ...edged, ...obstacles];
  if (ground || tables.length > 0 || edged.length > 0) observeScene(built);
  return built;
}

type Run = { y: number; x0: number; x1: number; mag: number; sign: number };

type Side = { x: number; y0: number; y1: number; mag: number };

function blurLum(src: Uint8Array, w: number, h: number) {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const k = [1, 4, 6, 4, 1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -2; i <= 2; i++) s += (src[y * w + Math.min(w - 1, Math.max(0, x + i))] ?? 0) * k[i + 2]!;
      tmp[y * w + x] = s >> 4;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -2; i <= 2; i++) s += (tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] ?? 0) * k[i + 2]!;
      out[y * w + x] = s >> 4;
    }
  }
  return out;
}

/**
 * Canny edges: smooth, Sobel gradient, keep only the ridge (non-max), then
 * hysteresis so a faint edge survives when it touches a strong one. Chains
 * become straight segments — horizontal lips and the side edges of items.
 */
function traceEdges(lum: Uint8Array, w: number, h: number) {
  const smooth = blurLum(lum, w, h);
  const mag = new Uint16Array(w * h);
  const gxA = new Int16Array(w * h);
  const gyA = new Int16Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = smooth[i - w - 1] ?? 0;
      const b = smooth[i - w] ?? 0;
      const c = smooth[i - w + 1] ?? 0;
      const d = smooth[i - 1] ?? 0;
      const f = smooth[i + 1] ?? 0;
      const g = smooth[i + w - 1] ?? 0;
      const hh = smooth[i + w] ?? 0;
      const ii = smooth[i + w + 1] ?? 0;
      const gx = -a + c - 2 * d + 2 * f - g + ii;
      const gy = -a - 2 * b - c + g + 2 * hh + ii;
      gxA[i] = gx;
      gyA[i] = gy;
      mag[i] = Math.min(1020, Math.hypot(gx, gy));
    }
  }
  const nms = new Uint16Array(w * h);
  const sample: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i] ?? 0;
      if (m < 8) continue;
      const gx = gxA[i] ?? 0;
      const gy = gyA[i] ?? 0;
      const ax = Math.abs(gx);
      const ay = Math.abs(gy);
      let n1 = 0;
      let n2 = 0;
      if (ay >= ax * 2.414) {
        n1 = mag[i - w] ?? 0;
        n2 = mag[i + w] ?? 0;
      } else if (ax >= ay * 2.414) {
        n1 = mag[i - 1] ?? 0;
        n2 = mag[i + 1] ?? 0;
      } else if (gx * gy >= 0) {
        n1 = mag[i - w - 1] ?? 0;
        n2 = mag[i + w + 1] ?? 0;
      } else {
        n1 = mag[i - w + 1] ?? 0;
        n2 = mag[i + w - 1] ?? 0;
      }
      if (m >= n1 && m >= n2) {
        nms[i] = m;
        sample.push(m);
      }
    }
  }
  sample.sort((a, b) => a - b);
  const p50 = sample[sample.length >> 1] ?? 24;
  const p85 = sample[Math.floor(sample.length * 0.85)] ?? 48;
  const hi = clamp(Math.max(p85, p50 * 1.5), 26, 140);
  const lo = clamp(hi * 0.38, 12, hi);
  const state = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let i = 0; i < nms.length; i++) {
    const m = nms[i] ?? 0;
    if (m >= hi) {
      state[i] = 2;
      stack.push(i);
    } else if (m >= lo) state[i] = 1;
  }
  while (stack.length) {
    const i = stack.pop() ?? 0;
    const x = i % w;
    const y = (i / w) | 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox;
        const ny = y + oy;
        if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
        const ni = ny * w + nx;
        if (state[ni] !== 1) continue;
        state[ni] = 2;
        stack.push(ni);
      }
    }
  }
  const seen = new Uint8Array(w * h);
  const horiz: Run[] = [];
  const sides: Side[] = [];
  const grow = (sx: number, sy: number, into: { x: number; y: number }[]) => {
    let px = sx;
    let py = sy;
    let dx = 0;
    let dy = 0;
    for (let n = 0; n < 200; n++) {
      let bx = 0;
      let by = 0;
      let best = -2;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const nx = px + ox;
          const ny = py + oy;
          if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
          const ni = ny * w + nx;
          if (state[ni] !== 2 || seen[ni]) continue;
          if ((dx || dy) && dx * ox + dy * oy < 0) continue;
          const score = dx || dy ? dx * ox + dy * oy : 1;
          if (score > best) {
            best = score;
            bx = nx;
            by = ny;
          }
        }
      }
      if (best < 0) break;
      if (into.length >= 4) {
        const a = into[into.length - 4]!;
        const odx = px - a.x;
        const ody = py - a.y;
        const olen = Math.hypot(odx, ody) || 1;
        if ((odx * (bx - px) + ody * (by - py)) / olen < 0.34) break;
      }
      seen[by * w + bx] = 1;
      into.push({ x: bx, y: by });
      dx = bx - px;
      dy = by - py;
      px = bx;
      py = by;
    }
  };
  const emit = (pts: { x: number; y: number }[]) => {
    if (pts.length < 7) return;
    const a = pts[0]!;
    const b = pts[pts.length - 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let dev = 0;
    let at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i]!;
      const d = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
      if (d > dev) {
        dev = d;
        at = i;
      }
    }
    if (dev > 2.6 && pts.length > 16 && at > 6 && at < pts.length - 6) {
      emit(pts.slice(0, at + 1));
      emit(pts.slice(at));
      return;
    }
    if (dev > 3.2) return;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const mag = pts.length * 16;
    if (ady <= adx * 0.5 && adx >= 7) {
      const y = Math.round((a.y + b.y) * 0.5);
      const x0 = Math.min(a.x, b.x);
      const x1 = Math.max(a.x, b.x);
      const mx = (x0 + x1) >> 1;
      const under = lum[Math.min(h - 2, y + 2) * w + mx] ?? 0;
      const over = lum[Math.max(1, y - 2) * w + mx] ?? 0;
      horiz.push({ y, x0, x1, mag, sign: Math.sign(under - over) || 1 });
    } else if (adx <= ady * 0.55 && ady >= 6) {
      sides.push({
        x: Math.round((a.x + b.x) * 0.5),
        y0: Math.min(a.y, b.y),
        y1: Math.max(a.y, b.y),
        mag,
      });
    }
  };
  for (let i = 0; i < state.length && horiz.length + sides.length < 120; i++) {
    if (state[i] !== 2 || seen[i]) continue;
    const x = i % w;
    const y = (i / w) | 0;
    seen[i] = 1;
    const back: { x: number; y: number }[] = [];
    const fore: { x: number; y: number }[] = [];
    grow(x, y, back);
    grow(x, y, fore);
    emit(back.reverse().concat([{ x, y }], fore));
  }
  return { horiz, sides };
}

function nearestSide(sides: Side[], x: number, y: number) {
  let best: Side | null = null;
  let bestD = 11;
  for (const side of sides) {
    if (side.y1 < y + 4) continue;
    if (side.y0 > y + 8) continue;
    const d = Math.abs(side.x - x) + Math.abs(side.y0 - y) * 0.4;
    if (d < bestD) {
      bestD = d;
      best = side;
    }
  }
  return best;
}

let heldEdges: { surf: Surf; seen: number }[] = [];

/** Items whose outline closes: a top edge plus at least one side edge. */
function fitEdgeItems(
  sides: Side[],
  runs: Run[],
  masks: { x0: number; y0: number; x1: number; y1: number }[],
  ground: Run | null,
  lum: Uint8Array,
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  look: Look,
  floorLum: number,
  now: number,
) {
  const found: Surf[] = [];
  for (const run of runs) {
    const span = run.x1 - run.x0;
    if (span < Math.max(7, w * 0.045) || span > w * 0.5) continue;
    if (ground && Math.abs(run.y - ground.y) < 4) continue;
    const covered = masks.some((mask) => {
      if (run.y < mask.y0 - 2 || run.y > mask.y1 + 2) return false;
      const overlap = Math.min(run.x1, mask.x1) - Math.max(run.x0, mask.x0);
      return overlap > span * 0.5;
    });
    if (covered) continue;
    const below = rowMedian(lum, w, h, run.x0, run.x1, run.y + 3);
    if (Math.abs(below - floorLum) < 16) continue;
    const left = nearestSide(sides, run.x0, run.y);
    const right = nearestSide(sides, run.x1, run.y);
    if (!left && !right) continue;
    const xL = left ? left.x : run.x0;
    const xR = right ? right.x : run.x1;
    if (xR < xL + 5) continue;
    if (left && right) {
      const wide = right.x - left.x;
      if (wide < span * 0.5 || wide > span * 1.6) continue;
    }
    const top = run.y;
    const bot = Math.max(left?.y1 ?? top, right?.y1 ?? top);
    if (bot < top + 5) continue;
    const midY = Math.floor((top + bot) * 0.5);
    const face = rowMedian(lum, w, h, xL, xR, midY);
    if (Math.abs(face - floorLum) < 14) continue;
    let tone = 0;
    let n = 0;
    for (let y = top + 2; y < bot; y += 2) {
      for (let x = xL; x <= xR; x += 2) {
        const o = (y * w + x) * 4;
        n += 1;
        if (skin(pixels[o] ?? 0, pixels[o + 1] ?? 0, pixels[o + 2] ?? 0)) tone += 1;
      }
    }
    if (n > 0 && tone / n > 0.4) continue;
    const cx = (xL + xR) * 0.5;
    const hit = onFloor(cx, Math.min(h - 2, bot), w, h, look);
    if (!hit) continue;
    const stood = standHeight(cx, top + Math.max(1, (bot - top) * 0.15), hit.z, w, h, look);
    const angular = (((bot - top) / h) * hit.t * Math.tan((look.fov || LIVE_FOV) * 0.5)) * 0.5;
    const hy = clamp(stood ? Math.min(stood * 0.5, angular * 1.2) : angular, 0.06, 0.7);
    const leftW = onPlaneZ(xL, top, hit.z, w, h, look);
    const rightW = onPlaneZ(xR, top, hit.z, w, h, look);
    const wxL = leftW?.x ?? hit.x - 0.1;
    const wxR = rightW?.x ?? hit.x + 0.1;
    const hx = clamp(Math.abs(wxR - wxL) * 0.5, 0.05, 0.55);
    const hz = clamp(Math.max(hx * 0.72, 0.07), 0.07, 0.36);
    found.push({
      id: `edge:${found.length}`,
      kind: "box",
      x: (wxL + wxR) * 0.5,
      y: hy,
      z: hit.z - hz,
      hx,
      hy,
      hz,
      vx: 0,
      vy: 0,
      vz: 0,
    });
    if (found.length === 6) break;
  }
  const unique: Surf[] = [];
  for (const item of found) {
    const twin = unique.find((other) => {
      const same = Math.abs(other.y + other.hy - (item.y + item.hy)) < 0.14;
      return same && Math.hypot(other.x - item.x, other.z - item.z) < Math.max(0.34, (other.hx + item.hx) * 1.15);
    });
    if (!twin) unique.push(item);
    else if (item.hx * item.hy > twin.hx * twin.hy) Object.assign(twin, item, { id: twin.id });
  }
  const next: { surf: Surf; seen: number }[] = [];
  for (const item of unique) {
    let prior: (typeof heldEdges)[number] | null = null;
    let best = 0.4;
    for (const old of heldEdges) {
      const d = Math.hypot(old.surf.x - item.x, old.surf.z - item.z);
      if (d < best) {
        best = d;
        prior = old;
      }
    }
    const surf = { ...item };
    if (prior) {
      const k = 0.5;
      surf.x = prior.surf.x + (surf.x - prior.surf.x) * k;
      surf.y = prior.surf.y + (surf.y - prior.surf.y) * k;
      surf.z = prior.surf.z + (surf.z - prior.surf.z) * k;
      surf.hx = prior.surf.hx + (surf.hx - prior.surf.hx) * k;
      surf.hy = prior.surf.hy + (surf.hy - prior.surf.hy) * k;
      surf.hz = prior.surf.hz + (surf.hz - prior.surf.hz) * k;
      surf.id = prior.surf.id;
    } else {
      const taken = new Set<string>();
      for (const old of heldEdges) taken.add(old.surf.id);
      for (const placed of next) taken.add(placed.surf.id);
      let n = 0;
      while (taken.has(`edge:${n}`)) n += 1;
      surf.id = `edge:${n}`;
    }
    next.push({ surf, seen: now });
  }
  for (const old of heldEdges) {
    if (now - old.seen > 420) continue;
    if (next.some((item) => Math.hypot(item.surf.x - old.surf.x, item.surf.z - old.surf.z) < 0.4)) continue;
    next.push(old);
  }
  heldEdges = next.slice(0, 4);
  return heldEdges.map((item) => item.surf);
}

function vertAt(lum: Uint8Array, w: number, h: number, x: number, y: number) {
  if (x < 0 || x >= w || y < 1 || y >= h - 1) return 0;
  return (lum[(y + 1) * w + x] ?? 0) - (lum[(y - 1) * w + x] ?? 0);
}

function horizontalRuns(lum: Uint8Array, w: number, h: number): Run[] {
  const traced = traceEdges(lum, w, h);
  return traced.horiz.length ? traced.horiz : fallbackRuns(lum, w, h);
}

function fallbackRuns(lum: Uint8Array, w: number, h: number): Run[] {
  const runs: Run[] = [];
  const y0 = Math.floor(h * 0.1);
  const y1 = Math.floor(h * 0.92);
  const minRun = Math.max(8, Math.floor(w * 0.12));
  for (let y = y0; y < y1; y++) {
    let x = 2;
    while (x < w - 2) {
      const g = vertAt(lum, w, h, x, y);
      if (Math.abs(g) < 22) {
        x += 1;
        continue;
      }
      const sign = Math.sign(g);
      const x0 = x;
      let mag = 0;
      while (x < w - 2) {
        const next = vertAt(lum, w, h, x, y);
        if (Math.sign(next) !== sign || Math.abs(next) < 16) break;
        mag += Math.abs(next);
        x += 1;
      }
      if (x - x0 >= minRun) runs.push({ y, x0, x1: x - 1, mag, sign });
    }
  }
  return runs;
}

function standHeight(px: number, py: number, z: number, w: number, h: number, look: Look) {
  const dir = ray(px, py, w, h, look);
  if (!(dir.z < -0.08)) return null;
  const t = (z - look.cz) / dir.z;
  if (!(t > 0.2 && t < 7)) return null;
  const top = look.cy + dir.y * t;
  if (!(top > 0.12 && top < 1.45)) return null;
  return top;
}

function sizedShell(far: number, halfW: number): Surf[] {
  const next = shell(far);
  const half = clamp(halfW, 0.7, 2.15);
  for (const surf of next) {
    if (surf.id === "floor" || surf.id === "back") surf.hx = half;
    if (surf.id === "left") surf.x = -half;
    if (surf.id === "right") surf.x = half;
  }
  return next;
}

function bandMedian(lum: Uint8Array, w: number, h: number, y0: number, y1: number) {
  const vals: number[] = [];
  const a = clamp(y0, 0, h - 1);
  const b = clamp(y1, a + 1, h);
  for (let y = a; y < b; y += 2) {
    for (let x = 0; x < w; x += 3) vals.push(lum[y * w + x] ?? 0);
  }
  if (!vals.length) return 128;
  vals.sort((p, q) => p - q);
  return vals[vals.length >> 1] ?? 128;
}

function rowMedian(lum: Uint8Array, w: number, h: number, x0: number, x1: number, y: number) {
  const yy = clamp(y, 1, h - 2);
  const a = clamp(x0, 0, w - 1);
  const b = clamp(x1, a, w - 1);
  const vals: number[] = [];
  for (let x = a; x <= b; x += 2) vals.push(lum[yy * w + x] ?? 0);
  if (!vals.length) return 0;
  vals.sort((p, q) => p - q);
  return vals[vals.length >> 1] ?? 0;
}

function bridgeRuns(runs: Run[]) {
  const sorted = [...runs].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const out: Run[] = [];
  for (const run of sorted) {
    const prev = out[out.length - 1];
    const gap = prev ? run.x0 - prev.x1 : 99;
    if (prev && Math.abs(prev.y - run.y) <= 2 && run.sign === prev.sign && gap >= -2 && gap < 18) {
      prev.x1 = Math.max(prev.x1, run.x1);
      prev.x0 = Math.min(prev.x0, run.x0);
      prev.mag += run.mag;
      prev.y = Math.round((prev.y + run.y) * 0.5);
      continue;
    }
    out.push({ ...run });
  }
  return out;
}

function opticalRow(w: number, h: number, look: Look) {
  const at = (y: number) => ray(w * 0.5, y, w, h, look).y;
  if (at(0) <= 0) return 0;
  if (at(h - 1) >= 0) return h - 1;
  let lo = 0;
  let hi = h - 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5;
    if (at(mid) > 0) lo = mid;
    else hi = mid;
  }
  return hi;
}

function pickGround(runs: Run[], lum: Uint8Array, w: number, h: number, floorLum: number, look: Look): Run | null {
  const optical = opticalRow(w, h, look);
  const parts = runs.filter((run) => {
    if (run.y < optical - 1) return false;
    if (run.x1 - run.x0 < w * 0.12) return false;
    const below = rowMedian(lum, w, h, run.x0, run.x1, run.y + 3);
    const above = rowMedian(lum, w, h, run.x0, run.x1, run.y - 3);
    if (Math.abs(below - floorLum) > 28) return false;
    if (Math.abs(above - floorLum) < 16) return false;
    let floorSides = 0;
    let sides = 0;
    for (const x of [run.x0 - 8, run.x1 + 8]) {
      if (x < 2 || x > w - 3) continue;
      sides += 1;
      const sample = lum[clamp(run.y + 3, 1, h - 2) * w + x] ?? 0;
      if (Math.abs(sample - floorLum) < 26) floorSides += 1;
    }
    if (sides >= 2 && floorSides >= 2) return false;
    return true;
  });
  if (!parts.length) return null;
  parts.sort((a, b) => a.y - b.y);
  const clusters: Run[][] = [];
  for (const run of parts) {
    const last = clusters[clusters.length - 1];
    if (!last || Math.abs(run.y - last[0]!.y) > 4) clusters.push([run]);
    else last.push(run);
  }
  let best: Run[] | null = null;
  let bestScore = -1e9;
  for (const group of clusters) {
    const cover = new Uint8Array(w);
    let mag = 0;
    for (const run of group) {
      mag += run.mag;
      for (let x = run.x0; x <= run.x1; x++) cover[x] = 1;
    }
    let n = 0;
    for (let x = 0; x < w; x++) n += cover[x] ?? 0;
    if (n < w * 0.16) continue;
    const score = n + mag * 0.002 - (group[0]!.y - optical) * 0.45;
    if (score > bestScore) {
      bestScore = score;
      best = group;
    }
  }
  if (!best) return null;
  const longest = best.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a));
  const y = Math.round(best.reduce((sum, run) => sum + run.y, 0) / best.length);
  return { y, x0: longest.x0, x1: longest.x1, mag: longest.mag, sign: longest.sign };
}

function visibleHalf(look: Look, w: number, h: number, groundY: number) {
  const y = clamp(groundY + 2, 2, h - 2);
  const left = onFloor(1, y, w, h, look);
  const right = onFloor(w - 2, y, w, h, look);
  if (!left || !right) return 1.65;
  return clamp(Math.max(Math.abs(left.x), Math.abs(right.x)), 0.75, 2.15);
}

function onPlaneZ(px: number, py: number, z: number, w: number, h: number, look: Look) {
  const dir = ray(px, py, w, h, look);
  if (!(Math.abs(dir.z) > 0.05)) return null;
  const t = (z - look.cz) / dir.z;
  if (!(t > 0.15 && t < 8)) return null;
  return { x: look.cx + dir.x * t, y: look.cy + dir.y * t, z: look.cz + dir.z * t };
}

function findFoot(lip: Run, lum: Uint8Array, w: number, h: number, floorLum: number) {
  const limit = Math.min(h - 2, lip.y + Math.floor(h * 0.5));
  let dark = 0;
  for (let y = lip.y + 3; y <= limit; y++) {
    const med = rowMedian(lum, w, h, lip.x0, lip.x1, y);
    if (Math.abs(med - floorLum) > 22) {
      dark += 1;
      continue;
    }
    if (dark >= 3) return y;
  }
  return null;
}

function findFar(lip: Run, above: number, lum: Uint8Array, w: number, h: number) {
  const limit = Math.max(2, lip.y - Math.floor(h * 0.36));
  let last = lip.y;
  for (let y = lip.y - 2; y >= limit; y--) {
    const med = rowMedian(lum, w, h, lip.x0, lip.x1, y);
    if (Math.abs(med - above) > 24) return y + 1;
    last = y;
  }
  return last < lip.y - 3 ? last : null;
}

function fitTables(
  runs: Run[],
  sides: Side[],
  ground: Run | null,
  lum: Uint8Array,
  w: number,
  h: number,
  look: Look,
  floorLum: number,
  far: number,
  now: number,
) {
  const wallLum = ground ? rowMedian(lum, w, h, ground.x0, ground.x1, ground.y - 5) : bandMedian(lum, w, h, 2, Math.floor(h * 0.2));
  const lips = runs
    .filter((run) => {
      const span = run.x1 - run.x0;
      if (span < w * 0.1 || span > w * 0.88) return false;
      if (ground && Math.abs(run.y - ground.y) <= 2) {
        const overlap = Math.min(run.x1, ground.x1) - Math.max(run.x0, ground.x0);
        if (overlap > span * 0.6) return false;
      }
      const above = rowMedian(lum, w, h, run.x0, run.x1, run.y - 3);
      const below = rowMedian(lum, w, h, run.x0, run.x1, run.y + 4);
      if (Math.abs(above - below) < 26) return false;
      if (Math.abs(below - floorLum) < 18) return false;
      if (Math.abs(above - floorLum) < 14) return false;
      return true;
    })
    .sort((a, b) => b.mag - a.mag);
  const chosen: Run[] = [];
  for (const run of lips) {
    const stacked = chosen.some((other) => {
      const overlap = Math.min(other.x1, run.x1) - Math.max(other.x0, run.x0);
      return Math.abs(other.y - run.y) < 5 && overlap > 4;
    });
    if (stacked) continue;
    chosen.push(run);
    if (chosen.length === 4) break;
  }
  const found: { surf: Surf; mask: { x0: number; y0: number; x1: number; y1: number } }[] = [];
  for (const raw of chosen) {
    const leftSide = nearestSide(sides, raw.x0, raw.y);
    const rightSide = nearestSide(sides, raw.x1, raw.y);
    const lip: Run = {
      ...raw,
      x0: leftSide && raw.x0 - leftSide.x < 16 && leftSide.x < raw.x0 ? leftSide.x : raw.x0,
      x1: rightSide && rightSide.x - raw.x1 < 16 && rightSide.x > raw.x1 ? rightSide.x : raw.x1,
    };
    const above = rowMedian(lum, w, h, lip.x0, lip.x1, lip.y - 3);
    const footY = findFoot(lip, lum, w, h, floorLum);
    const mx = (lip.x0 + lip.x1) * 0.5;
    if (footY != null) {
      const face = rowMedian(lum, w, h, lip.x0, lip.x1, Math.floor((lip.y + footY) * 0.5));
      const just = rowMedian(lum, w, h, lip.x0, lip.x1, lip.y + 4);
      const persist = rowMedian(lum, w, h, lip.x0, lip.x1, lip.y + Math.max(6, Math.floor(h * 0.05)));
      const standing = Math.abs(just - face) <= 26 && Math.abs(persist - just) < 28 && Math.abs(just - wallLum) > 16;
      if (standing) {
      const below = onFloor(mx, Math.min(h - 2, footY), w, h, look);
      if (!below) continue;
      const dir = ray(mx, lip.y, w, h, look);
      if (!(dir.z < -0.08)) continue;
      const t = (below.z - look.cz) / dir.z;
      if (!(t > 0.22 && t < 6.5)) continue;
      const height = look.cy + dir.y * t;
      if (!(height > 0.22 && height < 1.25)) continue;
      const farY = findFar(lip, above, lum, w, h);
      let nearZ = below.z;
      let farZ = nearZ - 0.5;
      if (farY != null) {
        const farDir = ray(mx, farY, w, h, look);
        if (farDir.y < -0.02) {
          const tf = (height - look.cy) / farDir.y;
          if (tf > 0.15 && tf < 8) farZ = look.cz + farDir.z * tf;
        }
      }
      if (!(farZ < nearZ - 0.1)) farZ = nearZ - 0.48;
      const depth = clamp(nearZ - farZ, 0.16, 1.05);
      const left = onPlaneZ(lip.x0, lip.y, nearZ, w, h, look);
      const right = onPlaneZ(lip.x1, lip.y, nearZ, w, h, look);
      const xL = left?.x ?? below.x - 0.22;
      const xR = right?.x ?? below.x + 0.22;
      const hx = clamp(Math.abs(xR - xL) * 0.5, 0.12, 1.05);
      const cx = (xL + xR) * 0.5;
      found.push({
        surf: {
          id: `table:${found.length}`,
          kind: "table",
          x: cx,
          y: height * 0.5,
          z: nearZ - depth * 0.5,
          hx,
          hy: height * 0.5,
          hz: depth * 0.5,
          vx: 0,
          vy: 0,
          vz: 0,
        },
        mask: {
          x0: lip.x0 - 3,
          x1: lip.x1 + 3,
          y0: (farY ?? lip.y - Math.floor(h * 0.06)) - 2,
          y1: footY + 3,
        },
      });
      continue;
      }
    }
    let thin = 0;
    const limit = Math.min(h - 2, lip.y + Math.floor(h * 0.16));
    for (let y = lip.y + 2; y <= limit; y++) {
      const med = rowMedian(lum, w, h, lip.x0, lip.x1, y);
      if (Math.abs(med - wallLum) < 24 || Math.abs(med - floorLum) < 20) {
        thin = y - lip.y;
        break;
      }
    }
    if (thin < 2) continue;
    const farY = findFar(lip, above, lum, w, h);
    const edgeY = farY ?? lip.y;
    const edge = ray(mx, edgeY, w, h, look);
    if (!(edge.z < -0.08)) continue;
    const wallZ = -far;
    const tw = (wallZ - look.cz) / edge.z;
    if (!(tw > 0.3 && tw < 7)) continue;
    const height = look.cy + edge.y * tw;
    if (!(height > 0.34 && height < 1.55)) continue;
    const lipDir = ray(mx, lip.y, w, h, look);
    if (!(lipDir.y < -0.02)) continue;
    const tl = (height - look.cy) / lipDir.y;
    if (!(tl > 0.2 && tl < 7)) continue;
    const nearZ = look.cz + lipDir.z * tl;
    const depth = clamp(nearZ - wallZ, 0.12, 0.7);
    if (!(nearZ > wallZ + 0.08)) continue;
    const left = onFloor(lip.x0, Math.min(h - 2, lip.y + thin), w, h, look);
    const right = onFloor(lip.x1, Math.min(h - 2, lip.y + thin), w, h, look);
    const xL = left?.x ?? -0.3;
    const xR = right?.x ?? 0.3;
    const hx = clamp(Math.abs(xR - xL) * 0.5, 0.12, 1.05);
    found.push({
      surf: {
        id: `table:${found.length}`,
        kind: "table",
        x: (xL + xR) * 0.5,
        y: height - 0.035,
        z: nearZ - depth * 0.5,
        hx,
        hy: 0.035,
        hz: depth * 0.5,
        vx: 0,
        vy: 0,
        vz: 0,
      },
      mask: {
        x0: lip.x0 - 2,
        x1: lip.x1 + 2,
        y0: edgeY - 2,
        y1: lip.y + thin + 2,
      },
    });
  }
  const fronts = found.filter((item, index) => {
    const span = item.mask.x1 - item.mask.x0;
    return !found.some((other, otherIndex) => {
      if (index === otherIndex) return false;
      const overlap = Math.min(item.mask.x1, other.mask.x1) - Math.max(item.mask.x0, other.mask.x0);
      return overlap > span * 0.4 && other.mask.y1 > item.mask.y1 + 3 && other.surf.hy > item.surf.hy * 1.15;
    });
  });
  const unique: typeof found = [];
  for (const item of fronts) {
    const top = item.surf.y + item.surf.hy;
    const twin = unique.find((other) => {
      const dx = Math.abs(other.surf.x - item.surf.x);
      const dz = Math.abs(other.surf.z - item.surf.z);
      const sameTop = Math.abs(other.surf.y + other.surf.hy - top) < 0.12;
      return sameTop && dx < (other.surf.hx + item.surf.hx) * 0.7 && dz < (other.surf.hz + item.surf.hz) * 0.7;
    });
    if (!twin) {
      unique.push(item);
      continue;
    }
    if (item.surf.hx * item.surf.hz > twin.surf.hx * twin.surf.hz) {
      twin.surf = item.surf;
      twin.mask = item.mask;
    }
  }
  const next: typeof heldTables = [];
  for (const item of unique) {
    let prior: (typeof heldTables)[number] | null = null;
    let best = 0.48;
    for (const old of heldTables) {
      const d = Math.hypot(old.surf.x - item.surf.x, old.surf.z - item.surf.z);
      if (d < best) {
        best = d;
        prior = old;
      }
    }
    const surf = { ...item.surf };
    if (prior) {
      const k = 0.42;
      surf.x = prior.surf.x + (surf.x - prior.surf.x) * k;
      surf.y = prior.surf.y + (surf.y - prior.surf.y) * k;
      surf.z = prior.surf.z + (surf.z - prior.surf.z) * k;
      surf.hx = prior.surf.hx + (surf.hx - prior.surf.hx) * k;
      surf.hy = prior.surf.hy + (surf.hy - prior.surf.hy) * k;
      surf.hz = prior.surf.hz + (surf.hz - prior.surf.hz) * k;
      surf.id = prior.surf.id;
    } else {
      const taken = new Set<string>();
      for (const old of heldTables) taken.add(old.surf.id);
      for (const placed of next) taken.add(placed.surf.id);
      let n = 0;
      while (taken.has(`table:${n}`)) n += 1;
      surf.id = `table:${n}`;
    }
    next.push({ surf, mask: item.mask, seen: now });
  }
  for (const old of heldTables) {
    if (now - old.seen > 520) continue;
    if (next.some((item) => Math.hypot(item.surf.x - old.surf.x, item.surf.z - old.surf.z) < 0.48)) continue;
    next.push(old);
  }
  heldTables = next.slice(0, 3);
  return heldTables;
}

function ndcOf(x: number, y: number, z: number, look: Look, aspect: number) {
  const dx = x - look.cx;
  const dy = y - look.cy;
  const dz = z - look.cz;
  const depth = dx * look.fx + dy * look.fy + dz * look.fz;
  if (!(depth > 0.06)) return null;
  const tan = Math.tan((look.fov || LIVE_FOV) * 0.5);
  const ndcX = (dx * look.rx + dy * look.ry + dz * look.rz) / depth / (tan * Math.max(aspect, 0.2));
  const ndcY = (dx * look.ux + dy * look.uy + dz * look.uz) / depth / tan;
  return { ndcX, ndcY };
}

function floorNdc(ndcX: number, ndcY: number, look: Look, aspect: number) {
  const tan = Math.tan((look.fov || LIVE_FOV) * 0.5);
  let x = look.rx * ndcX * tan * aspect + look.ux * ndcY * tan + look.fx;
  let y = look.ry * ndcX * tan * aspect + look.uy * ndcY * tan + look.fy;
  let z = look.rz * ndcX * tan * aspect + look.uz * ndcY * tan + look.fz;
  const len = Math.hypot(x, y, z) || 1;
  x /= len;
  y /= len;
  z /= len;
  if (!(y < -0.05)) return null;
  const t = -look.cy / y;
  if (!(t > 0.2 && t < 8)) return null;
  return { x: look.cx + x * t, z: look.cz + z * t };
}

/** Keep an escaped toy on the bit of floor the lens can actually see. */
export function keepInView(items: Escapee[], look: Look, aspect: number) {
  const aim = floorNdc(0, -0.28, look, aspect);
  if (!aim) return;
  const floor = currentSurfaces().find((surf) => surf.kind === "floor");
  if (floor) {
    aim.x = clamp(aim.x, floor.x - floor.hx + 0.2, floor.x + floor.hx - 0.2);
    aim.z = clamp(aim.z, floor.z - floor.hz + 0.28, floor.z + floor.hz - 0.2);
  }
  for (const body of items) {
    if (body.waiting) continue;
    const ndc = ndcOf(body.x, body.y, body.z, look, aspect);
    const hidden = !ndc || ndc.ndcX < -0.92 || ndc.ndcX > 0.92 || ndc.ndcY < -0.9 || ndc.ndcY > 0.95;
    if (!hidden) continue;
    body.x += (aim.x - body.x) * 0.16;
    body.z += (aim.z - body.z) * 0.16;
    body.vx *= 0.82;
    body.vz *= 0.82;
  }
}

function quatYXZ(x: number, y: number, z: number) {
  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);
  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 - s1 * s2 * c3,
    w: c1 * c2 * c3 + s1 * s2 * s3,
  };
}

function qrot(q: { x: number; y: number; z: number; w: number }, vx: number, vy: number, vz: number) {
  const tx = 2 * (q.y * vz - q.z * vy);
  const ty = 2 * (q.z * vx - q.x * vz);
  const tz = 2 * (q.x * vy - q.y * vx);
  return {
    x: vx + q.w * tx + (q.y * tz - q.z * ty),
    y: vy + q.w * ty + (q.z * tx - q.x * tz),
    z: vz + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/** Same desktop glance the live view uses when there is no phone orientation. */
export function projectDesk(x: number, y: number, z: number, aspect: number, pitch = -0.62, roll = 0) {
  const q = quatYXZ(pitch, 0, roll);
  const local = qrot({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, x - EYE.x, y - EYE.y, z - EYE.z);
  if (!(local.z < -0.04)) return null;
  const tan = Math.tan(LIVE_FOV * 0.5);
  return {
    ndcX: local.x / -local.z / (tan * Math.max(aspect, 0.2)),
    ndcY: local.y / -local.z / tan,
  };
}

function toScreen(ndcX: number, ndcY: number, w: number, h: number) {
  return { x: (ndcX + 1) * 0.5 * w, y: (1 - ndcY) * 0.5 * h };
}

/** A painted room used when the camera is unavailable, so the wireframe and the moving box still exist. */
export function paintStandIn(canvas: HTMLCanvasElement, frame: number) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx || w < 2 || h < 2) return;
  const aspect = w / Math.max(h, 1);
  const screen = (x: number, y: number, z: number) => {
    const ndc = projectDesk(x, y, z, aspect);
    if (!ndc || ndc.ndcX < -8 || ndc.ndcX > 8 || ndc.ndcY < -8 || ndc.ndcY > 8) return null;
    return toScreen(ndc.ndcX, ndc.ndcY, w, h);
  };
  ctx.fillStyle = "#7a756c";
  ctx.fillRect(0, 0, w, h);
  const wall = [screen(-1.75, 0, -2.55), screen(1.75, 0, -2.55), screen(1.75, 1.8, -2.55), screen(-1.75, 1.8, -2.55)];
  if (wall.every((point) => point)) {
    ctx.fillStyle = "#d9d3c8";
    ctx.beginPath();
    ctx.moveTo(wall[0]!.x, wall[0]!.y);
    for (const point of wall.slice(1)) ctx.lineTo(point!.x, point!.y);
    ctx.closePath();
    ctx.fill();
  }
  const tx = -0.36;
  const tz = -1.42;
  const thx = 0.46;
  const thz = 0.3;
  const top = 0.74;
  const quad = (pts: ({ x: number; y: number } | null)[], color: string) => {
    if (pts.some((point) => !point)) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (const point of pts.slice(1)) ctx.lineTo(point!.x, point!.y);
    ctx.closePath();
    ctx.fill();
  };
  quad(
    [
      screen(tx - thx, 0, tz + thz),
      screen(tx + thx, 0, tz + thz),
      screen(tx + thx, top, tz + thz),
      screen(tx - thx, top, tz + thz),
    ],
    "#3a2e24",
  );
  quad(
    [
      screen(tx - thx, 0, tz + thz),
      screen(tx - thx, 0, tz - thz),
      screen(tx - thx, top, tz - thz),
      screen(tx - thx, top, tz + thz),
    ],
    "#4a3b2e",
  );
  quad(
    [
      screen(tx + thx, 0, tz + thz),
      screen(tx + thx, 0, tz - thz),
      screen(tx + thx, top, tz - thz),
      screen(tx + thx, top, tz + thz),
    ],
    "#2a211b",
  );
  quad(
    [
      screen(tx - thx, top, tz + thz),
      screen(tx + thx, top, tz + thz),
      screen(tx + thx, top, tz - thz),
      screen(tx - thx, top, tz - thz),
    ],
    "#7f93a8",
  );
  const bx = -1.18;
  const bz = -1.02;
  const bhx = 0.24;
  const bhz = 0.18;
  const btop = 0.42;
  quad(
    [
      screen(bx - bhx, 0, bz + bhz),
      screen(bx + bhx, 0, bz + bhz),
      screen(bx + bhx, btop, bz + bhz),
      screen(bx - bhx, btop, bz + bhz),
    ],
    "#314049",
  );
  quad(
    [
      screen(bx - bhx, btop, bz + bhz),
      screen(bx + bhx, btop, bz + bhz),
      screen(bx + bhx, btop, bz - bhz),
      screen(bx - bhx, btop, bz - bhz),
    ],
    "#f4f7fb",
  );
  const slide = Math.sin(frame * 0.02) * 0.42 + 0.48;
  fillBlob(ctx, screen, slide, 0.16, -0.9, 0.2, 0.16, 0.18, "#14283d");
  const hx = -1.02 + Math.sin(frame * 0.014 + 0.8) * 0.1;
  const hand = screen(hx, 0.1, -0.9);
  const edge = screen(hx + 0.12, 0.1, -0.9);
  if (hand && edge) {
    const rad = Math.max(10, Math.hypot(edge.x - hand.x, edge.y - hand.y));
    ctx.fillStyle = "#e7b199";
    ctx.beginPath();
    ctx.ellipse(hand.x, hand.y, rad, rad * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function fillBlob(
  ctx: CanvasRenderingContext2D,
  screen: (x: number, y: number, z: number) => { x: number; y: number } | null,
  x: number,
  y: number,
  z: number,
  hx: number,
  hy: number,
  hz: number,
  color: string,
) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let n = 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const point = screen(x + sx * hx, y + sy * hy, z + sz * hz);
        if (!point) continue;
        n += 1;
        if (point.x < minX) minX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.x > maxX) maxX = point.x;
        if (point.y > maxY) maxY = point.y;
      }
    }
  }
  if (n < 4) return;
  ctx.fillStyle = color;
  ctx.fillRect(minX, minY, Math.max(2, maxX - minX), Math.max(2, maxY - minY));
}
