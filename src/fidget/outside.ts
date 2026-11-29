import type { Kind } from "@/fidget/pieces";

/** A toy that left the room through the door and now lives in the camera's space. */
export type Escapee = {
  i: number;
  kind: Kind;
  tag: string;
  color: string;
  r: number;
  scale: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  mass: number;
  rest: number;
  /** Held out of the camera until the room map is active. */
  waiting?: number;
  /** Seated once on the mapped surfaces. */
  placed?: number;
  /** Held by a finger, the same as a toy in the room. */
  grabbed?: boolean;
};

/** Axis-aligned chunk of the space in front of the camera. Y is up. */
export type Surf = {
  id: string;
  kind: "floor" | "wall" | "hand" | "box" | "table";
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  vx: number;
  vy: number;
  vz: number;
};

export const EYE = { x: 0, y: 1.38, z: 0.42 };
export const LIVE_FOV = (58 * Math.PI) / 180;
/** Escaped toys are drawn and collided at half size so they sit naturally in the camera scene. */
export const LIVE_FIT = 0.5;

export function liveRadius(body: { r: number; scale: number }) {
  return Math.max(0.024, body.r * Math.max(0.22, body.scale) * LIVE_FIT);
}

export function shell(far = 2.8): Surf[] {
  const depth = Math.max(1.25, Math.min(far, 5.2));
  const zc = -depth * 0.5;
  return [
    { id: "floor", kind: "floor", x: 0, y: -0.02, z: zc, hx: 2.1, hy: 0.02, hz: depth * 0.5, vx: 0, vy: 0, vz: 0 },
    { id: "back", kind: "wall", x: 0, y: 1.4, z: -depth - 0.03, hx: 2.1, hy: 1.4, hz: 0.03, vx: 0, vy: 0, vz: 0 },
    { id: "left", kind: "wall", x: -2.1, y: 1.4, z: zc, hx: 0.03, hy: 1.4, hz: depth * 0.5, vx: 0, vy: 0, vz: 0 },
    { id: "right", kind: "wall", x: 2.1, y: 1.4, z: zc, hx: 0.03, hy: 1.4, hz: depth * 0.5, vx: 0, vy: 0, vz: 0 },
  ];
}

let liveSurfs = shell();
let mapVersion = 1;

/** Persistent explored world bounds so panning the camera expands where toys can fall & be flicked. */
const worldBounds = { minX: -2.1, maxX: 2.1, minZ: -2.8, maxZ: 0.4 };
let discoveredStatics: Surf[] = [];
let latestExposedSurf: Surf | null = null;
let lastLookDir: { x: number; y: number; z: number } | null = null;
let exposedStamp = 0;

export function currentSurfaces() {
  return liveSurfs;
}

export function surfacesVersion() {
  return mapVersion;
}

export function setSurfaces(next: Surf[]) {
  liveSurfs = next;
  mapVersion += 1;
}

export function latestMappedSurface(): Surf | null {
  return latestExposedSurf;
}

export function areaExposedAt(): number {
  return exposedStamp;
}

/** Record camera movement & accumulate newly mapped floor/table/box areas without discarding prior areas. */
export function absorbMappedArea(
  fresh: Surf[],
  lookFwd?: { x: number; y: number; z: number },
  now = performance.now(),
): Surf[] {
  // Detect meaningful camera pan/tilt exposing a new area
  if (lookFwd) {
    if (!lastLookDir) {
      lastLookDir = { ...lookFwd };
      exposedStamp = now;
    } else {
      const dot = lastLookDir.x * lookFwd.x + lastLookDir.y * lookFwd.y + lastLookDir.z * lookFwd.z;
      if (dot < 0.96) {
        // Camera rotated >= ~16 degrees: new area exposed
        lastLookDir = { ...lookFwd };
        exposedStamp = now;
      }
    }
    // Expand explored world bounds in the direction the camera is looking
    const reach = 3.2;
    const fx = clamp(EYE.x + lookFwd.x * reach, -5.0, 5.0);
    const fz = clamp(EYE.z + lookFwd.z * reach, -6.0, 4.0);
    worldBounds.minX = Math.min(worldBounds.minX, fx - 1.4);
    worldBounds.maxX = Math.max(worldBounds.maxX, fx + 1.4);
    worldBounds.minZ = Math.min(worldBounds.minZ, fz - 1.4);
    worldBounds.maxZ = Math.max(worldBounds.maxZ, fz + 1.2);
  }

  for (const surf of fresh) {
    if (surf.kind === "floor" || surf.kind === "table" || surf.kind === "box") {
      worldBounds.minX = clamp(Math.min(worldBounds.minX, surf.x - surf.hx), -5.4, 5.4);
      worldBounds.maxX = clamp(Math.max(worldBounds.maxX, surf.x + surf.hx), -5.4, 5.4);
      worldBounds.minZ = clamp(Math.min(worldBounds.minZ, surf.z - surf.hz), -6.4, 4.4);
      worldBounds.maxZ = clamp(Math.max(worldBounds.maxZ, surf.z + surf.hz), -6.4, 4.4);
    }
  }

  // Merge newly discovered tables/boxes into persistent surface map
  for (const surf of fresh) {
    if (surf.kind !== "table" && surf.kind !== "box") continue;
    const match = discoveredStatics.find(
      (old) =>
        old.kind === surf.kind &&
        Math.hypot(old.x - surf.x, old.z - surf.z) < 0.28 &&
        Math.abs(old.y + old.hy - (surf.y + surf.hy)) < 0.12,
    );
    if (match) {
      // Smoothly refine existing surface pose
      const blend = 0.25;
      match.x += (surf.x - match.x) * blend;
      match.y += (surf.y - match.y) * blend;
      match.z += (surf.z - match.z) * blend;
      match.hx += (surf.hx - match.hx) * blend;
      match.hy += (surf.hy - match.hy) * blend;
      match.hz += (surf.hz - match.hz) * blend;
      match.vx = surf.vx;
      match.vy = surf.vy;
      match.vz = surf.vz;
    } else {
      const added: Surf = { ...surf, id: `${surf.kind}:map:${discoveredStatics.length + 1}` };
      discoveredStatics.push(added);
      if (discoveredStatics.length > 16) discoveredStatics.shift();
      latestExposedSurf = added;
      exposedStamp = now;
    }
  }

  const floorCx = (worldBounds.minX + worldBounds.maxX) * 0.5;
  const floorCz = (worldBounds.minZ + worldBounds.maxZ) * 0.5;
  const floorHx = Math.max(2.1, (worldBounds.maxX - worldBounds.minX) * 0.5);
  const floorHz = Math.max(1.6, (worldBounds.maxZ - worldBounds.minZ) * 0.5);
  const expandedFloor: Surf = {
    id: "floor",
    kind: "floor",
    x: floorCx,
    y: -0.02,
    z: floorCz,
    hx: floorHx,
    hy: 0.02,
    hz: floorHz,
    vx: 0,
    vy: 0,
    vz: 0,
  };
  const outerWalls: Surf[] = [
    { id: "wall-n", kind: "wall", x: floorCx, y: 1.5, z: floorCz - floorHz - 0.04, hx: floorHx, hy: 1.5, hz: 0.04, vx: 0, vy: 0, vz: 0 },
    { id: "wall-s", kind: "wall", x: floorCx, y: 1.5, z: floorCz + floorHz + 0.04, hx: floorHx, hy: 1.5, hz: 0.04, vx: 0, vy: 0, vz: 0 },
    { id: "wall-w", kind: "wall", x: floorCx - floorHx - 0.04, y: 1.5, z: floorCz, hx: 0.04, hy: 1.5, hz: floorHz, vx: 0, vy: 0, vz: 0 },
    { id: "wall-e", kind: "wall", x: floorCx + floorHx + 0.04, y: 1.5, z: floorCz, hx: 0.04, hy: 1.5, hz: floorHz, vx: 0, vy: 0, vz: 0 },
  ];
  const liveHands = fresh.filter((surf) => surf.kind === "hand");
  return [expandedFloor, ...outerWalls, ...discoveredStatics, ...liveHands];
}

let picture = false;

/** The real camera is on screen, so escaped toys may fall immediately onto mapped surfaces. */
export function setCameraPicture(on: boolean) {
  picture = on;
}

export function cameraPicture() {
  return picture;
}

let gate = false;
let locked = false;
let streak = 0;
let prevPose: { far: number; tables: Surf[] } | null = null;

export function sceneLocked() {
  return locked;
}

export function sceneOpen() {
  return !gate || locked;
}

export function sceneStatus() {
  return { gate, locked, streak, mapped: discoveredStatics.length };
}

/** Reset mapped areas when starting a fresh camera session. */
export function reopenScene() {
  locked = false;
  streak = 0;
  prevPose = null;
  discoveredStatics = [];
  latestExposedSurf = null;
  lastLookDir = null;
  worldBounds.minX = -2.1;
  worldBounds.maxX = 2.1;
  worldBounds.minZ = -2.8;
  worldBounds.maxZ = 0.4;
}

export function armSceneGate(active: boolean) {
  gate = active;
  if (!active) reopenScene();
}

function poseOf(surfs: Surf[]) {
  const floor = surfs.find((surf) => surf.kind === "floor");
  const tables = surfs
    .filter((surf) => surf.kind === "table")
    .slice()
    .sort((a, b) => a.x - b.x || a.z - b.z);
  return { far: floor ? -floor.z * 2 : 0, tables };
}

function poseSteady(a: { far: number; tables: Surf[] }, b: { far: number; tables: Surf[] }) {
  if (!(a.far > 0.8) || Math.abs(a.far - b.far) > 0.14) return false;
  if (a.tables.length !== b.tables.length) return false;
  const used = new Set<Surf>();
  for (const table of a.tables) {
    const match = b.tables.find((other) => {
      if (used.has(other)) return false;
      return Math.hypot(other.x - table.x, other.z - table.z) < 0.18 && Math.abs(other.y + other.hy - (table.y + table.hy)) < 0.08;
    });
    if (!match) return false;
    used.add(match);
  }
  return true;
}

/** Track initial floor/table lock while still allowing continuous expansion as the camera pans. */
export function observeScene(surfs: Surf[]) {
  if (!gate || locked) return;
  const pose = poseOf(surfs);
  if (prevPose && poseSteady(pose, prevPose)) streak += 1;
  else streak = 0;
  prevPose = pose;
  if (streak < 4) return;
  locked = true;
}

export function lockedSurfaces(live: Surf[], lookFwd?: { x: number; y: number; z: number }) {
  return absorbMappedArea(live, lookFwd);
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/** Separate and bounce escaped items against each other so they never intersect. Returns true if any pair overlapped. */
function collideEscapees(items: Escapee[], applyImpulse: boolean): boolean {
  let overlapped = false;
  const n = items.length;
  for (let a = 0; a < n; a++) {
    const left = items[a];
    if (!left || left.waiting) continue;
    const ra = liveRadius(left);
    for (let b = a + 1; b < n; b++) {
      const right = items[b];
      if (!right || right.waiting) continue;
      const rb = liveRadius(right);
      const minDist = ra + rb + 0.006;
      let dx = right.x - left.x;
      let dy = right.y - left.y;
      let dz = right.z - left.z;
      let dist = Math.hypot(dx, dy, dz);
      if (dist >= minDist) continue;
      overlapped = true;
      if (dist < 1e-5) {
        // Deterministic break-out direction when stacked dead-center
        const ang = ((left.i * 73 + right.i * 37) % 360) * (Math.PI / 180);
        dx = Math.cos(ang);
        dy = 0.25;
        dz = Math.sin(ang);
        dist = Math.hypot(dx, dy, dz);
      }
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      const pen = minDist - dist;

      const invA = left.grabbed ? 0 : 1 / Math.max(left.mass, 0.08);
      const invB = right.grabbed ? 0 : 1 / Math.max(right.mass, 0.08);
      const invSum = invA + invB;
      if (invSum <= 0) continue;

      left.x -= nx * pen * (invA / invSum);
      left.y -= ny * pen * (invA / invSum);
      left.z -= nz * pen * (invA / invSum);
      right.x += nx * pen * (invB / invSum);
      right.y += ny * pen * (invB / invSum);
      right.z += nz * pen * (invB / invSum);

      if (!applyImpulse) continue;
      const rvx = right.vx - left.vx;
      const rvy = right.vy - left.vy;
      const rvz = right.vz - left.vz;
      const vn = rvx * nx + rvy * ny + rvz * nz;
      if (vn >= 0) continue;

      const impact = -vn;
      const baseRest = Math.max(0.42, (left.rest + right.rest) * 0.56);
      const rest = impact < 0.28 ? 0 : Math.min(0.66, baseRest + (impact > 1.8 ? 0.06 : 0));
      const j = (-(1 + rest) * vn) / invSum;
      left.vx -= j * nx * invA;
      left.vy -= j * ny * invA;
      left.vz -= j * nz * invA;
      right.vx += j * nx * invB;
      right.vy += j * ny * invB;
      right.vz += j * nz * invB;

      // Tangential friction + spin exchange
      const tx = rvx - vn * nx;
      const ty = rvy - vn * ny;
      const tz = rvz - vn * nz;
      const vt = Math.hypot(tx, ty, tz);
      if (vt > 0.03) {
        const jt = Math.min(0.28 * Math.abs(j), (vt * 0.32) / invSum);
        const ux = tx / vt;
        const uy = ty / vt;
        const uz = tz / vt;
        left.vx += jt * ux * invA;
        left.vy += jt * uy * invA;
        left.vz += jt * uz * invA;
        right.vx -= jt * ux * invB;
        right.vy -= jt * uy * invB;
        right.vz -= jt * uz * invB;
        left.sx += (uy * nz - uz * ny) * 0.55;
        left.sz += (ux * ny - uy * nx) * 0.55;
        right.sx -= (uy * nz - uz * ny) * 0.55;
        right.sz -= (ux * ny - uy * nx) * 0.55;
      }
    }
  }
  return overlapped;
}

/** Drop escaped toys onto mapped surfaces with bouncy height-drop physics and zero item intersection. */
export function stepOutside(items: Escapee[], surfs: Surf[], dt: number) {
  if (!sceneOpen() && !picture) {
    for (const body of items) holdBack(body);
    return;
  }
  if (sceneOpen()) {
    for (const body of items) {
      if (body.grabbed) continue;
      if (!body.placed) seat(body, surfs, items);
    }
  } else {
    for (const body of items) {
      body.waiting = 0;
      body.placed = 1;
    }
  }
  const stepDt = Math.min(Math.max(dt, 0), 0.033);
  const g = 11.2;
  for (const body of items) {
    if (body.grabbed) {
      body.vx = 0;
      body.vy = 0;
      body.vz = 0;
      continue;
    }
    body.vy -= g * stepDt;
    const damp = Math.exp(-0.22 * stepDt);
    body.vx *= damp;
    body.vy *= damp;
    body.vz *= damp;
    const spinDamp = Math.exp(-0.24 * stepDt);
    body.sx *= spinDamp;
    body.sy *= spinDamp;
    body.sz *= spinDamp;
    body.x += body.vx * stepDt;
    body.y += body.vy * stepDt;
    body.z += body.vz * stepDt;
  }

  // Multi-iteration coupled solver: surfaces + item-to-item separation & bounce
  for (let n = 0; n < 8; n++) {
    for (const body of items) {
      if (body.waiting || body.grabbed) continue;
      const rad = liveRadius(body);
      for (const surf of surfs) bump(body, surf, rad);
    }
    collideEscapees(items, n < 2);
  }

  for (const body of items) {
    if (body.waiting || body.grabbed) continue;
    body.rx += body.sx * stepDt;
    body.ry += body.sy * stepDt;
    body.rz += body.sz * stepDt;
    const lin = Math.hypot(body.vx, body.vy, body.vz);
    if (lin < 0.04) body.sx = body.sy = body.sz = 0;
    const spin = Math.hypot(body.sx, body.sy, body.sz);
    if (spin > 12) {
      const k = 12 / spin;
      body.sx *= k;
      body.sy *= k;
      body.sz *= k;
    }
    stayInScene(body, surfs);
  }

  // Converge positional separation so rendered frames never show intersecting items
  for (let pass = 0; pass < 8; pass++) {
    if (!collideEscapees(items, false)) break;
    for (const body of items) {
      if (!body.waiting && !body.grabbed) stayInScene(body, surfs);
    }
  }
}

/** Keep toys inside the explored camera world bounds while letting them travel freely across mapped areas. */
function stayInScene(body: Escapee, surfs: Surf[]) {
  const floor = surfs.find((surf) => surf.kind === "floor");
  if (!floor) return;
  const rad = liveRadius(body);
  const minY = floor.y + floor.hy + rad;
  if (body.y < minY) {
    body.y = minY;
    if (body.vy < 0) {
      const impact = -body.vy;
      const bounce = impact < 0.35 ? 0 : Math.min(0.65, Math.max(0.44, body.rest * 1.15));
      body.vy = impact * bounce;
    }
  }
  const loX = floor.x - floor.hx + rad;
  const hiX = floor.x + floor.hx - rad;
  if (hiX > loX) {
    if (body.x < loX) {
      body.x = loX;
      if (body.vx < 0) body.vx = -body.vx * Math.max(0.42, body.rest);
    } else if (body.x > hiX) {
      body.x = hiX;
      if (body.vx > 0) body.vx = -body.vx * Math.max(0.42, body.rest);
    }
  }
  const loZ = floor.z - floor.hz + rad;
  const hiZ = floor.z + floor.hz - rad;
  if (hiZ > loZ) {
    if (body.z < loZ) {
      body.z = loZ;
      if (body.vz < 0) body.vz = -body.vz * Math.max(0.42, body.rest);
    } else if (body.z > hiZ) {
      body.z = hiZ;
      if (body.vz > 0) body.vz = -body.vz * Math.max(0.42, body.rest);
    }
  }
}

function bump(body: Escapee, surf: Surf, rad: number) {
  const minX = surf.x - surf.hx;
  const maxX = surf.x + surf.hx;
  const minY = surf.y - surf.hy;
  const maxY = surf.y + surf.hy;
  const minZ = surf.z - surf.hz;
  const maxZ = surf.z + surf.hz;
  const inside =
    body.x > minX && body.x < maxX && body.y > minY && body.y < maxY && body.z > minZ && body.z < maxZ;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let pen: number;
  let cx = body.x;
  let cy = body.y;
  let cz = body.z;
  if (inside) {
    const ox = Math.min(body.x - minX, maxX - body.x);
    const oy = Math.min(body.y - minY, maxY - body.y);
    const oz = Math.min(body.z - minZ, maxZ - body.z);
    if (ox <= oy && ox <= oz) {
      nx = body.x < surf.x ? -1 : 1;
      pen = ox + rad;
    } else if (oy <= ox && oy <= oz) {
      ny = body.y < surf.y ? -1 : 1;
      pen = oy + rad;
    } else {
      nz = body.z < surf.z ? -1 : 1;
      pen = oz + rad;
    }
  } else {
    cx = clamp(body.x, minX, maxX);
    cy = clamp(body.y, minY, maxY);
    cz = clamp(body.z, minZ, maxZ);
    const dx = body.x - cx;
    const dy = body.y - cy;
    const dz = body.z - cz;
    const dist = Math.hypot(dx, dy, dz);
    if (!(dist < rad) || dist < 1e-6) return;
    pen = rad - dist;
    nx = dx / dist;
    ny = dy / dist;
    nz = dz / dist;
  }
  body.x += nx * pen;
  body.y += ny * pen;
  body.z += nz * pen;
  const rvx = body.vx - surf.vx;
  const rvy = body.vy - surf.vy;
  const rvz = body.vz - surf.vz;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  if (vn < 0) {
    const impact = -vn;
    // Bouncier landing when dropping from height; calm settle below threshold
    const baseRest = Math.max(0.42, Math.min(0.62, body.rest * 1.16));
    const heightBoost = impact > 1.6 ? Math.min(0.1, (impact - 1.6) * 0.04) : 0;
    const effectiveRest = impact < 0.36 ? 0 : Math.min(0.68, baseRest + heightBoost);
    const j = -(1 + effectiveRest) * vn * body.mass;
    const inv = 1 / Math.max(body.mass, 0.05);
    body.vx += j * nx * inv;
    body.vy += j * ny * inv;
    body.vz += j * nz * inv;
    const rx = cx - body.x;
    const ry = cy - body.y;
    const rz = cz - body.z;
    const invI = 1 / Math.max(0.002, body.mass * rad * rad * 0.4);
    body.sx += (ry * j * nz - rz * j * ny) * invI;
    body.sy += (rz * j * nx - rx * j * nz) * invI;
    body.sz += (rx * j * ny - ry * j * nx) * invI;
  }
  const tx = rvx - vn * nx;
  const ty = rvy - vn * ny;
  const tz = rvz - vn * nz;
  const vt = Math.hypot(tx, ty, tz);
  if (vt > 0.04) {
    const slip = Math.min(0.55, (1.15 * stepScale(body.mass)) / vt);
    body.vx -= tx * slip;
    body.vy -= ty * slip;
    body.vz -= tz * slip;
    body.sz += (-tx * ny + ty * nx) * 0.72;
    body.sx += (-ty * nz + tz * ny) * 0.72;
    body.sy += (-tz * nx + tx * nz) * 0.72;
  }
}

function holdBack(body: Escapee) {
  body.waiting = 1;
  body.placed = 0;
  body.vx = 0;
  body.vy = 0;
  body.vz = 0;
  body.sx = 0;
  body.sy = 0;
  body.sz = 0;
}

/** Nudge a newly spawned/seated item clear of existing items so it never overlaps on drop. */
export function nudgeClear(x: number, y: number, z: number, rad: number, items: Escapee[], ignoreId = -1) {
  let px = x;
  let py = y;
  let pz = z;
  for (let pass = 0; pass < 6; pass++) {
    let hit = false;
    for (const other of items) {
      if (other.i === ignoreId || other.waiting) continue;
      const minD = rad + liveRadius(other) + 0.02;
      const dx = px - other.x;
      const dy = py - other.y;
      const dz = pz - other.z;
      const d = Math.hypot(dx, dy, dz);
      if (d >= minD) continue;
      hit = true;
      if (d < 1e-4) {
        const ang = (pass * 1.17 + other.i * 0.73) % (Math.PI * 2);
        px += Math.cos(ang) * minD;
        pz += Math.sin(ang) * minD;
      } else {
        const push = minD - d;
        px += (dx / d) * push;
        py += Math.max(0, (dy / d) * push * 0.35);
        pz += (dz / d) * push;
      }
    }
    if (!hit) break;
  }
  return { x: px, y: py, z: pz };
}

function seat(body: Escapee, surfs: Surf[], items: Escapee[]) {
  body.waiting = 0;
  body.placed = 1;
  const rad = liveRadius(body);
  const floor = surfs.find((surf) => surf.kind === "floor");
  let x = body.x;
  let z = body.z;
  if (floor) {
    const padX = Math.min(rad + 0.08, floor.hx * 0.45);
    const padZ = Math.min(rad + 0.08, floor.hz * 0.35);
    x = clamp(x, floor.x - floor.hx + padX, floor.x + floor.hx - padX);
    z = clamp(z, floor.z - floor.hz + padZ, floor.z + floor.hz - padZ);
  }
  let aim: Surf | null = latestExposedSurf;
  if (!aim) {
    let aimDx = Infinity;
    for (const surf of surfs) {
      if (surf.kind !== "table" && surf.kind !== "box") continue;
      const dx = Math.abs(surf.x - x);
      if (dx > surf.hx + 0.35) continue;
      if (dx < aimDx) {
        aim = surf;
        aimDx = dx;
      }
    }
  }
  if (aim) {
    const pad = Math.min(Math.max(rad * 0.5, 0.05), aim.hx * 0.45);
    x = clamp(x, aim.x - aim.hx + pad, aim.x + aim.hx - pad);
    z = clamp(z, aim.z - aim.hz + pad, aim.z + aim.hz - pad);
  }
  let top = 0;
  for (const surf of surfs) {
    if (surf.kind === "hand" || surf.kind === "wall") continue;
    if (Math.abs(x - surf.x) > surf.hx || Math.abs(z - surf.z) > surf.hz) continue;
    const y = surf.y + surf.hy;
    if (y > top) top = y;
  }
  // Drop from height so gravity creates a natural lively bounce on impact
  const clear = nudgeClear(x, top + rad + 1.25, z, rad, items, body.i);
  body.x = clear.x;
  body.z = clear.z;
  body.y = Math.max(top + rad + 1.05, clear.y);
  body.vy = -0.35;
  body.vx = 0;
  body.vz = 0;
  body.sx = (Math.random() - 0.5) * 1.4;
  body.sy = (Math.random() - 0.5) * 1.4;
  body.sz = (Math.random() - 0.5) * 1.4;
}

function stepScale(mass: number) {
  return Math.max(0.08, Math.min(0.35, mass * 0.4));
}
