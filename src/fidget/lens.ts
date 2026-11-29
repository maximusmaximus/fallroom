import * as THREE from "three";
import { glance } from "@/fidget/glance";
import { EYE, LIVE_FOV, liveRadius, nudgeClear, type Escapee, type Surf } from "@/fidget/outside";
import { tilt } from "@/fidget/tilt";

const euler = new THREE.Euler();
const q = new THREE.Quaternion();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const zee = new THREE.Vector3(0, 0, 1);
const forward = new THREE.Vector3();
const up = new THREE.Vector3();
const right = new THREE.Vector3();

/** The same pose the live camera view uses, so a toy in the door or camera sits on what the picture shows. */
export function lensPose() {
  if (glance.active) {
    euler.set(glance.beta, glance.alpha, -glance.gamma, "YXZ");
    q.setFromEuler(euler);
    q.multiply(q1);
    q.multiply(q0.setFromAxisAngle(zee, -glance.orient));
  } else {
    euler.set(-0.62 + tilt.smoothPitch * 0.28, 0, -tilt.smoothRoll * 0.32, "YXZ");
    q.setFromEuler(euler);
  }
  forward.set(0, 0, -1).applyQuaternion(q);
  up.set(0, 1, 0).applyQuaternion(q);
  right.set(1, 0, 0).applyQuaternion(q);
  return {
    cx: EYE.x,
    cy: EYE.y,
    cz: EYE.z,
    fx: forward.x,
    fy: forward.y,
    fz: forward.z,
    ux: up.x,
    uy: up.y,
    uz: up.z,
    rx: right.x,
    ry: right.y,
    rz: right.z,
    fov: LIVE_FOV,
  };
}

export function projectLens(x: number, y: number, z: number, aspect: number) {
  const look = lensPose();
  const dx = x - look.cx;
  const dy = y - look.cy;
  const dz = z - look.cz;
  const depth = dx * look.fx + dy * look.fy + dz * look.fz;
  if (!(depth > 0.08)) return null;
  const tan = Math.tan(look.fov * 0.5);
  return {
    depth,
    u: ((dx * look.rx + dy * look.ry + dz * look.rz) / depth / (tan * Math.max(aspect, 0.2))) * 0.5 + 0.5,
    v: ((dx * look.ux + dy * look.uy + dz * look.uz) / depth / tan) * 0.5 + 0.5,
  };
}

function slab(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, surf: Surf, maxT = 8) {
  let t0 = 0.2;
  let t1 = maxT;
  const axes: [number, number, number, number][] = [
    [ox, dx, surf.x - surf.hx, surf.x + surf.hx],
    [oy, dy, surf.y - surf.hy, surf.y + surf.hy],
    [oz, dz, surf.z - surf.hz, surf.z + surf.hz],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-6) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let a = (lo - o) / d;
    let b = (hi - o) / d;
    if (a > b) {
      const swap = a;
      a = b;
      b = swap;
    }
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

export function rayFromUv(u: number, v: number, aspect: number) {
  const look = lensPose();
  const ndcX = u * 2 - 1;
  const ndcY = v * 2 - 1;
  const tan = Math.tan(look.fov * 0.5);
  const span = Math.max(aspect, 0.2);
  let dx = look.rx * ndcX * tan * span + look.ux * ndcY * tan + look.fx;
  let dy = look.ry * ndcX * tan * span + look.uy * ndcY * tan + look.fy;
  let dz = look.rz * ndcX * tan * span + look.uz * ndcY * tan + look.fz;
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;
  return { ox: look.cx, oy: look.cy, oz: look.cz, dx, dy, dz, look };
}

/** Where a point in the camera picture meets a real surface, lifted high so the toy falls & bounces cleanly. */
export function dropOnView(u: number, v: number, aspect: number, surfs: Surf[], rad: number, existing: Escapee[] = []) {
  const { ox, oy, oz, dx, dy, dz } = rayFromUv(u, v, aspect);
  let bestT = 4.6;
  let best: Surf | null = null;
  for (const surf of surfs) {
    if (surf.kind === "wall" || surf.kind === "hand") continue;
    const t = slab(ox, oy, oz, dx, dy, dz, surf, bestT);
    if (t == null || t >= bestT) continue;
    bestT = t;
    best = surf;
  }
  const reach = best ? Math.max(0.4, bestT - 0.04) : 1.55;
  let x = ox + dx * reach;
  let y = oy + dy * reach;
  let z = oz + dz * reach;
  if (best) {
    const top = best.y + best.hy;
    const padX = Math.min(rad * 0.65 + 0.04, best.hx * 0.45);
    const padZ = Math.min(rad * 0.65 + 0.04, best.hz * 0.45);
    x = Math.min(best.x + best.hx - padX, Math.max(best.x - best.hx + padX, x));
    z = Math.min(best.z + best.hz - padZ, Math.max(best.z - best.hz + padZ, z));
    y = top + rad + 1.15 + Math.random() * 0.35;
  } else {
    y = Math.max(rad + 1.2, y + 0.45);
  }
  return nudgeClear(x, y, z, rad, existing);
}

/** Pick a high drop point in the currently exposed camera view, favoring newly discovered surfaces. */
export function dropInCurrentView(
  aspect: number,
  surfs: Surf[],
  existing: Escapee[],
  rad: number,
  preferred: Surf | null,
) {
  if (preferred && (preferred.kind === "table" || preferred.kind === "box")) {
    const hit = projectLens(preferred.x, preferred.y + preferred.hy, preferred.z, aspect);
    if (hit && hit.u >= 0.08 && hit.u <= 0.92 && hit.v >= 0.06 && hit.v <= 0.92) {
      const padX = Math.min(rad + 0.04, preferred.hx * 0.5);
      const padZ = Math.min(rad + 0.04, preferred.hz * 0.5);
      const x = preferred.x + (Math.random() * 2 - 1) * Math.max(0.02, preferred.hx - padX);
      const z = preferred.z + (Math.random() * 2 - 1) * Math.max(0.02, preferred.hz - padZ);
      const top = preferred.y + preferred.hy;
      return nudgeClear(x, top + rad + 1.2 + Math.random() * 0.35, z, rad, existing);
    }
  }
  // Prefer any visible mapped table/box in the current camera frame, otherwise drop into the exposed view
  const visibleSurfs = surfs.filter((surf) => {
    if (surf.kind !== "table" && surf.kind !== "box") return false;
    const hit = projectLens(surf.x, surf.y + surf.hy, surf.z, aspect);
    return !!hit && hit.u >= 0.1 && hit.u <= 0.9 && hit.v >= 0.08 && hit.v <= 0.88;
  });
  if (visibleSurfs.length > 0 && Math.random() < 0.65) {
    const pickSurf = visibleSurfs[Math.floor(Math.random() * visibleSurfs.length)]!;
    const padX = Math.min(rad + 0.04, pickSurf.hx * 0.5);
    const padZ = Math.min(rad + 0.04, pickSurf.hz * 0.5);
    const x = pickSurf.x + (Math.random() * 2 - 1) * Math.max(0.02, pickSurf.hx - padX);
    const z = pickSurf.z + (Math.random() * 2 - 1) * Math.max(0.02, pickSurf.hz - padZ);
    return nudgeClear(x, pickSurf.y + pickSurf.hy + rad + 1.2 + Math.random() * 0.35, z, rad, existing);
  }
  const u = 0.22 + Math.random() * 0.56;
  const v = 0.25 + Math.random() * 0.42;
  return dropOnView(u, v, aspect, surfs, rad, existing);
}

/** The toy under a point in the camera picture. u and v match projectLens, 0–1, v up. */
export function pickOutside(items: Escapee[], u: number, v: number, aspect: number) {
  let best: Escapee | null = null;
  let bestD = 1e9;
  for (const body of items) {
    if (body.waiting) continue;
    const hit = projectLens(body.x, body.y, body.z, aspect);
    if (!hit) continue;
    const rad = liveRadius(body);
    const edge = projectLens(body.x + rad, body.y, body.z, aspect);
    const pr = edge ? Math.hypot(edge.u - hit.u, (edge.v - hit.v) * aspect) : 0.055;
    const d = Math.hypot(hit.u - u, (hit.v - v) * aspect);
    const reach = Math.max(pr * 1.55, 0.06);
    if (d <= reach && d < bestD) {
      best = body;
      bestD = d;
    }
  }
  return best;
}

/**
 * Move a dragged toy across the camera space onto any mapped surface (table, box, floor) in any direction,
 * or smoothly glide through the air at its current depth when lifted above surfaces.
 */
export function placeOutside(body: Escapee, u: number, v: number, aspect: number, surfs: Surf[] = []) {
  const { ox, oy, oz, dx, dy, dz, look } = rayFromUv(u, v, aspect);
  const rad = liveRadius(body);
  const cur = projectLens(body.x, body.y, body.z, aspect);
  const fallbackDepth = Math.max(0.65, Math.min(4.6, cur?.depth ?? 1.4));

  // Raycast against all mapped landing surfaces (tables & boxes prioritized over floor)
  let hitSurf: Surf | null = null;
  let hitT = 5.4;
  for (const surf of surfs) {
    if (surf.kind === "wall" || surf.kind === "hand") continue;
    const t = slab(ox, oy, oz, dx, dy, dz, surf, hitT);
    if (t == null) continue;
    // Slight preference for elevated surfaces (tables/boxes) over the floor behind them
    if (hitSurf && hitSurf.kind !== "floor" && surf.kind === "floor" && t > hitT - 0.15) continue;
    if (t < hitT) {
      hitT = t;
      hitSurf = surf;
    }
  }

  if (hitSurf) {
    const px = ox + dx * hitT;
    const pz = oz + dz * hitT;
    const top = hitSurf.y + hitSurf.hy;
    // Float cleanly just above the surface so users can drag onto and across any surface in any direction
    body.x = px;
    body.y = Math.max(top + rad + 0.08, oy + dy * hitT + rad * 0.5);
    body.z = pz;
    return;
  }

  // Open-air drag in any direction relative to live camera look
  body.x = look.cx + dx * fallbackDepth;
  body.y = Math.max(rad + 0.06, look.cy + dy * fallbackDepth);
  body.z = look.cz + dz * fallbackDepth;
}

/** Convert drag release into full 3D flick velocity, adding natural forward depth arc for upward/fast throws. */
export function computeOutsideFlick(
  vx: number,
  vy: number,
  vz: number,
  duPerSec: number,
  dvPerSec: number,
) {
  const look = lensPose();
  // Upward/fast screen flicks carry forward momentum into the room so items can be tossed onto distant surfaces
  const screenSpeed = Math.hypot(duPerSec, dvPerSec);
  const forwardPush = Math.max(-2.5, Math.min(5.5, dvPerSec * 2.2));
  const lift = screenSpeed > 0.6 ? Math.min(2.8, screenSpeed * 0.65) : 0;
  let fx = vx + look.fx * forwardPush + look.rx * duPerSec * 0.65;
  let fy = vy + lift;
  let fz = vz + look.fz * forwardPush + look.rz * duPerSec * 0.65;
  const speed = Math.hypot(fx, fy, fz);
  if (speed > 13.5) {
    const k = 13.5 / speed;
    fx *= k;
    fy *= k;
    fz *= k;
  }
  return { vx: fx, vy: fy, vz: fz, speed };
}
