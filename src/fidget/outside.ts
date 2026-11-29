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
  /** Held out of the camera until the room map has locked. */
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
/** Escaped toys are drawn and collided at half size so they sit in the camera scene. */
export const LIVE_FIT = 0.5;

export function liveRadius(body: { r: number; scale: number }) {
  return Math.max(0.02, body.r * Math.max(0.2, body.scale) * LIVE_FIT);
}

export function shell(far = 2.6): Surf[] {
  const depth = Math.max(1.15, Math.min(far, 4.4));
  const zc = -depth * 0.5;
  return [
    { id: "floor", kind: "floor", x: 0, y: -0.02, z: zc, hx: 1.65, hy: 0.02, hz: depth * 0.5, vx: 0, vy: 0, vz: 0 },
    { id: "back", kind: "wall", x: 0, y: 1.15, z: -depth - 0.02, hx: 1.65, hy: 1.15, hz: 0.03, vx: 0, vy: 0, vz: 0 },
    { id: "left", kind: "wall", x: -1.65, y: 1.15, z: zc, hx: 0.03, hy: 1.15, hz: depth * 0.5, vx: 0, vy: 0, vz: 0 },
    { id: "right", kind: "wall", x: 1.65, y: 1.15, z: zc, hx: 0.03, hy: 1.15, hz: depth * 0.5, vx: 0, vy: 0, vz: 0 },
  ];
}

let liveSurfs = shell();

export function currentSurfaces() {
  return liveSurfs;
}

export function setSurfaces(next: Surf[]) {
  liveSurfs = next;
}

let picture = false;

/** The real camera is on screen, so escaped toys may fall even before the map locks. */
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
let frozenStatic: Surf[] | null = null;

export function sceneLocked() {
  return locked;
}

/** True when toys may enter the camera room. Off-camera, the gate is down and toys may still simulate. */
export function sceneOpen() {
  return !gate || locked;
}

export function sceneStatus() {
  return { gate, locked, streak };
}

/** Forget a lock so the next look can be read. The gate stays up, so toys wait again. */
export function reopenScene() {
  locked = false;
  streak = 0;
  prevPose = null;
  frozenStatic = null;
}

/** Arm while a room map is being built. Closing it forgets the lock. */
export function armSceneGate(active: boolean) {
  gate = active;
  if (!active) {
    locked = false;
    streak = 0;
    prevPose = null;
    frozenStatic = null;
  }
}

function cloneSurf(surf: Surf): Surf {
  return { ...surf };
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
  if (!(a.far > 0.8) || Math.abs(a.far - b.far) > 0.1) return false;
  if (a.tables.length !== b.tables.length) return false;
  const used = new Set<Surf>();
  for (const table of a.tables) {
    const match = b.tables.find((other) => {
      if (used.has(other)) return false;
      return Math.hypot(other.x - table.x, other.z - table.z) < 0.16 && Math.abs(other.y + other.hy - (table.y + table.hy)) < 0.07;
    });
    if (!match) return false;
    used.add(match);
  }
  return true;
}

/** Watch the floor and tables. Lock once they stop moving, and keep that wireframe. */
export function observeScene(surfs: Surf[]) {
  if (!gate || locked) return;
  const pose = poseOf(surfs);
  if (prevPose && poseSteady(pose, prevPose)) streak += 1;
  else streak = 0;
  prevPose = pose;
  if (streak < 6) return;
  locked = true;
  frozenStatic = surfs.filter((surf) => surf.kind === "floor" || surf.kind === "wall" || surf.kind === "table").map(cloneSurf);
}

/** Floor, walls, and tables stay at the locked pose. Hands and boxes keep moving. */
export function lockedSurfaces(live: Surf[]) {
  if (!locked || !frozenStatic) return live;
  return [...frozenStatic, ...live.filter((surf) => surf.kind === "hand" || surf.kind === "box")];
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/** Drop escaped toys onto the mapped surfaces. Moving hands and boxes shove them. */
export function stepOutside(items: Escapee[], surfs: Surf[], dt: number) {
  if (!sceneOpen() && !picture) {
    for (const body of items) holdBack(body);
    return;
  }
  if (sceneOpen()) {
    for (const body of items) {
      if (body.grabbed) continue;
      if (!body.placed) seat(body, surfs);
    }
  } else {
    for (const body of items) {
      body.waiting = 0;
      body.placed = 1;
    }
  }
  const stepDt = Math.min(Math.max(dt, 0), 0.033);
  const g = 12;
  for (const body of items) {
    if (body.grabbed) {
      body.vx = 0;
      body.vy = 0;
      body.vz = 0;
      continue;
    }
    body.vy -= g * stepDt;
    const damp = Math.exp(-0.35 * stepDt);
    body.vx *= damp;
    body.vy *= damp;
    body.vz *= damp;
    body.sx *= Math.exp(-0.2 * stepDt);
    body.sy *= Math.exp(-0.2 * stepDt);
    body.sz *= Math.exp(-0.2 * stepDt);
    body.x += body.vx * stepDt;
    body.y += body.vy * stepDt;
    body.z += body.vz * stepDt;
    const rad = liveRadius(body);
    for (let n = 0; n < 3; n++) {
      for (const surf of surfs) bump(body, surf, rad);
    }
    body.rx += body.sx * stepDt;
    body.ry += body.sy * stepDt;
    body.rz += body.sz * stepDt;
    const lin = Math.hypot(body.vx, body.vy, body.vz);
    if (lin < 0.05) body.sx = body.sy = body.sz = 0;
    const spin = Math.hypot(body.sx, body.sy, body.sz);
    if (spin > 12) {
      const k = 12 / spin;
      body.sx *= k;
      body.sy *= k;
      body.sz *= k;
    }
    stayInScene(body, surfs);
  }
}

/** Landed toys stay in the camera scene. They can bounce, but they do not fall out of it. */
function stayInScene(body: Escapee, surfs: Surf[]) {
  const floor = surfs.find((surf) => surf.kind === "floor");
  if (!floor) return;
  const rad = liveRadius(body);
  const minY = floor.y + floor.hy + rad;
  if (body.y < minY) {
    body.y = minY;
    if (body.vy < 0) body.vy = -body.vy * Math.min(0.45, body.rest);
  }
  const loX = floor.x - floor.hx + rad;
  const hiX = floor.x + floor.hx - rad;
  if (hiX > loX) {
    if (body.x < loX) {
      body.x = loX;
      if (body.vx < 0) body.vx = -body.vx * body.rest;
    } else if (body.x > hiX) {
      body.x = hiX;
      if (body.vx > 0) body.vx = -body.vx * body.rest;
    }
  }
  const loZ = floor.z - floor.hz + rad;
  const hiZ = floor.z + floor.hz - rad;
  if (hiZ > loZ) {
    if (body.z < loZ) {
      body.z = loZ;
      if (body.vz < 0) body.vz = -body.vz * body.rest;
    } else if (body.z > hiZ) {
      body.z = hiZ;
      if (body.vz > 0) body.vz = -body.vz * body.rest;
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
  let pen = 0;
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
    const j = -(1 + body.rest) * vn * body.mass;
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
  let tx = rvx - vn * nx;
  let ty = rvy - vn * ny;
  let tz = rvz - vn * nz;
  const vt = Math.hypot(tx, ty, tz);
  if (vt > 0.04) {
    const slip = Math.min(0.65, 1.4 * stepScale(body.mass) / vt);
    body.vx -= tx * slip;
    body.vy -= ty * slip;
    body.vz -= tz * slip;
    body.sz += (-tx * ny + ty * nx) * 0.8;
    body.sx += (-ty * nz + tz * ny) * 0.8;
    body.sy += (-tz * nx + tx * nz) * 0.8;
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

function seat(body: Escapee, surfs: Surf[]) {
  body.waiting = 0;
  body.placed = 1;
  const rad = liveRadius(body);
  const floor = surfs.find((surf) => surf.kind === "floor");
  let x = body.x;
  let z = body.z;
  if (floor) {
    const padX = Math.min(rad + 0.05, floor.hx * 0.45);
    const padZ = Math.min(rad + 0.05, floor.hz * 0.35);
    x = clamp(x, floor.x - floor.hx + padX, floor.x + floor.hx - padX);
    z = clamp(z, floor.z - floor.hz + padZ, floor.z + floor.hz - padZ);
  }
  let aim: Surf | null = null;
  let aimDx = Infinity;
  for (const surf of surfs) {
    if (surf.kind !== "table") continue;
    const dx = Math.abs(surf.x - x);
    if (dx > surf.hx + 0.2) continue;
    if (dx < aimDx) {
      aim = surf;
      aimDx = dx;
    }
  }
  if (aim) {
    const pad = Math.min(Math.max(rad * 0.35, 0.04), aim.hx * 0.4);
    x = clamp(x, aim.x - aim.hx + pad, aim.x + aim.hx - pad);
    z = clamp(aim.z, aim.z - aim.hz + pad, aim.z + aim.hz - pad);
  }
  let top = 0;
  for (const surf of surfs) {
    if (surf.kind === "hand" || surf.kind === "wall") continue;
    if (Math.abs(x - surf.x) > surf.hx || Math.abs(z - surf.z) > surf.hz) continue;
    const y = surf.y + surf.hy;
    if (y > top) top = y;
  }
  body.x = x;
  body.z = z;
  body.y = top + rad + 0.36;
  body.vy = -0.45;
  body.vx = 0;
  body.vz = 0;
  body.sx = 0;
  body.sy = 0;
  body.sz = 0;
}

function stepScale(mass: number) {
  return Math.max(0.08, Math.min(0.35, mass * 0.4));
}
