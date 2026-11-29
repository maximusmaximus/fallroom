import * as THREE from "three";
import { glance } from "@/fidget/glance";
import { EYE, LIVE_FOV, liveRadius, type Escapee, type Surf } from "@/fidget/outside";
import { tilt } from "@/fidget/tilt";

const euler = new THREE.Euler();
const q = new THREE.Quaternion();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const zee = new THREE.Vector3(0, 0, 1);
const forward = new THREE.Vector3();
const up = new THREE.Vector3();
const right = new THREE.Vector3();

/** The same pose the live camera view uses, so a toy in the door sits on what that picture shows. */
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
    u: (dx * look.rx + dy * look.ry + dz * look.rz) / depth / (tan * Math.max(aspect, 0.2)) * 0.5 + 0.5,
    v: (dx * look.ux + dy * look.uy + dz * look.uz) / depth / tan * 0.5 + 0.5,
  };
}

function slab(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, surf: Surf) {
  let t0 = 0.2;
  let t1 = 8;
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

/** Where a point in the camera picture meets a real surface, just above it so the toy can finish falling. */
export function dropOnView(u: number, v: number, aspect: number, surfs: Surf[], rad: number) {
  const look = lensPose();
  const ndcX = u * 2 - 1;
  const ndcY = v * 2 - 1;
  const tan = Math.tan(look.fov * 0.5);
  let dx = look.rx * ndcX * tan * Math.max(aspect, 0.2) + look.ux * ndcY * tan + look.fx;
  let dy = look.ry * ndcX * tan * Math.max(aspect, 0.2) + look.uy * ndcY * tan + look.fy;
  let dz = look.rz * ndcX * tan * Math.max(aspect, 0.2) + look.uz * ndcY * tan + look.fz;
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;
  let bestT = 2.2;
  let best: Surf | null = null;
  for (const surf of surfs) {
    if (surf.kind === "wall" || surf.kind === "hand") continue;
    const t = slab(look.cx, look.cy, look.cz, dx, dy, dz, surf);
    if (t == null || t >= bestT) continue;
    bestT = t;
    best = surf;
  }
  const reach = best ? Math.max(0.35, bestT - 0.05) : 1.15;
  let x = look.cx + dx * reach;
  let y = look.cy + dy * reach;
  let z = look.cz + dz * reach;
  if (best) {
    const top = best.y + best.hy;
    x = Math.min(best.x + best.hx - rad * 0.4, Math.max(best.x - best.hx + rad * 0.4, x));
    z = Math.min(best.z + best.hz - rad * 0.4, Math.max(best.z - best.hz + rad * 0.4, z));
    y = top + rad + 0.2;
  }
  return { x, y, z };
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
    const pr = edge ? Math.hypot(edge.u - hit.u, (edge.v - hit.v) * aspect) : 0.05;
    const d = Math.hypot(hit.u - u, (hit.v - v) * aspect);
    const reach = Math.max(pr * 1.45, 0.05);
    if (d <= reach && d < bestD) {
      best = body;
      bestD = d;
    }
  }
  return best;
}

/** Slide a toy across the picture, keeping its distance from the lens. */
export function placeOutside(body: Escapee, u: number, v: number, aspect: number) {
  const look = lensPose();
  const cur = projectLens(body.x, body.y, body.z, aspect);
  const depth = cur?.depth ?? 1.2;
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
  body.x = look.cx + dx * depth;
  body.y = look.cy + dy * depth;
  body.z = look.cz + dz * depth;
}
