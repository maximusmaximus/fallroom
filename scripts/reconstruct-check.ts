import { poseFromPairs, type Lens } from "../src/fidget/reconstruct.ts";

function basis(yaw: number, pitch: number, pos: { x: number; y: number; z: number }): Lens {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const f = { x: sp * sy, y: -sp, z: -cp * cy };
  // Rx(pitch)*(0,0,-1) = (0, sin(pitch), -cos(pitch)), then Ry(yaw).
  // pitch is negative when looking down, so sin(pitch) < 0 and the ray drops.
  const f2 = {
    x: Math.sin(pitch) * 0 + -Math.cos(pitch) * sy,
    y: Math.sin(pitch),
    z: -Math.cos(pitch) * cy,
  };
  void f;
  const r = { x: cy, y: 0, z: -sy };
  const u = {
    x: Math.cos(pitch) * sy,
    y: Math.cos(pitch),
    z: Math.cos(pitch) * cy * 0 + Math.sin(pitch) * cy,
  };
  const up = { x: Math.sin(pitch) * sy, y: Math.cos(pitch), z: Math.sin(pitch) * cy };
  void u;
  return {
    cx: pos.x,
    cy: pos.y,
    cz: pos.z,
    fx: f2.x,
    fy: f2.y,
    fz: f2.z,
    ux: up.x,
    uy: up.y,
    uz: up.z,
    rx: r.x,
    ry: r.y,
    rz: r.z,
    fov: (58 * Math.PI) / 180,
  };
}

function project(origin: { x: number; y: number; z: number }, look: Lens, p: { x: number; y: number; z: number }, w: number, h: number) {
  const d = { x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z };
  const lx = d.x * look.rx + d.y * look.ry + d.z * look.rz;
  const ly = d.x * look.ux + d.y * look.uy + d.z * look.uz;
  const lz = d.x * look.fx + d.y * look.fy + d.z * look.fz;
  if (!(lz > 0.05)) return null;
  const tan = Math.tan(look.fov * 0.5);
  const aspect = w / h;
  const ndcX = lx / lz / (tan * aspect);
  const ndcY = ly / lz / tan;
  return { x: ((ndcX + 1) * 0.5 * w) - 0.5, y: ((1 - ndcY) * 0.5 * h) - 0.5 };
}

const w = 192;
const h = 320;
const o0 = { x: 0, y: 1.38, z: 0.42 };
const shift = { x: 0.07, y: 0.01, z: -0.05 };
const o1 = { x: o0.x + shift.x, y: o0.y + shift.y, z: o0.z + shift.z };
const look0 = basis(0, -0.62, o0);
const look1true = basis(0.04, -0.66, o1);
const look1 = basis(0.04, -0.66, o0);
const points: { x: number; y: number; z: number }[] = [];
for (let ix = -2; ix <= 2; ix++) {
  for (let iz = 0; iz <= 3; iz++) points.push({ x: ix * 0.22, y: 0, z: -1.15 - iz * 0.28 });
}
for (let ix = -1; ix <= 1; ix++) {
  for (let iz = 0; iz <= 2; iz++) points.push({ x: ix * 0.16, y: 0.74, z: -1.35 - iz * 0.18 });
}
const pairs = [];
for (const point of points) {
  const a = project(o0, look0, point, w, h);
  const b = project(o1, look1true, point, w, h);
  if (!a || !b) continue;
  pairs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, y: point.y });
}
const floorPairs = pairs.filter((pair) => pair.y === 0);
const posed = poseFromPairs(pairs, look0, look1, w, h);
const top = posed?.points.filter((point) => point.y > 0.4) ?? [];
const meanY = top.length ? top.reduce((sum, point) => sum + point.y, 0) / top.length : 0;
const errT = posed ? Math.hypot(posed.shift.x - shift.x, posed.shift.y - shift.y, posed.shift.z - shift.z) : 99;
console.log(JSON.stringify({
  pairs: pairs.length,
  floor: floorPairs.length,
  floorY: floorPairs.slice(0, 3).map((pair) => [pair.ay, pair.by]),
  shift: posed?.shift,
  errT,
  tops: top.length,
  meanY,
}, null, 2));
if (!(errT < 0.03 && Math.abs(meanY - 0.74) < 0.08 && top.length >= 5)) process.exit(1);
