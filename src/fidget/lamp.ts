/** A hanging lamp. x,y,z is the direction from the pivot to the heavy end. */
export type Pend = { x: number; y: number; z: number; vx: number; vy: number; vz: number };

export type RoomBox = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
};

/**
 * The heavy end falls along gravity and stays on the cord.
 * Gravity is the direction things fall, the same one the toys use.
 */
export function stepPendant(p: Pend, gx: number, gy: number, gz: number, length: number, dt: number) {
  const glen = Math.hypot(gx, gy, gz) || 1;
  const ax = (gx / glen) * 16;
  const ay = (gy / glen) * 16;
  const az = (gz / glen) * 16;
  const L = Math.max(0.25, length);
  const gr = ax * p.x + ay * p.y + az * p.z;
  p.vx += (ax - p.x * gr) * dt;
  p.vy += (ay - p.y * gr) * dt;
  p.vz += (az - p.z * gr) * dt;
  const damp = Math.exp(-0.65 * dt);
  p.vx *= damp;
  p.vy *= damp;
  p.vz *= damp;
  p.x += (p.vx / L) * dt;
  p.y += (p.vy / L) * dt;
  p.z += (p.vz / L) * dt;
  const len = Math.hypot(p.x, p.y, p.z) || 1;
  p.x /= len;
  p.y /= len;
  p.z /= len;
  const vr = p.vx * p.x + p.vy * p.y + p.vz * p.z;
  p.vx -= p.x * vr;
  p.vy -= p.y * vr;
  p.vz -= p.z * vr;
}

/** Keep the heavy end inside the room. Hitting a wall bounces it, and the cord shortens only if the full length cannot fit. */
export function bouncePendant(
  p: Pend,
  length: number,
  pivot: { x: number; y: number; z: number },
  box: RoomBox,
  radius: number,
) {
  const L = Math.max(0.25, length);
  const rad = Math.max(0.02, radius);
  const xLo = (box.minX + rad - pivot.x) / L;
  const xHi = (box.maxX - rad - pivot.x) / L;
  const yLo = (box.minY + rad - pivot.y) / L;
  const yHi = (box.maxY - rad - pivot.y) / L;
  const zLo = (box.minZ + rad - pivot.z) / L;
  const zHi = (box.maxZ - rad - pivot.z) / L;
  const inside = (x: number, y: number, z: number) =>
    x >= xLo - 1e-4 && x <= xHi + 1e-4 && y >= yLo - 1e-4 && y <= yHi + 1e-4 && z >= zLo - 1e-4 && z <= zHi + 1e-4;

  for (let n = 0; n < 5; n++) {
    let nx = 0;
    let ny = 0;
    let nz = 0;
    if (p.x < xLo) {
      p.x = xLo;
      nx = 1;
    } else if (p.x > xHi) {
      p.x = xHi;
      nx = -1;
    }
    if (p.y < yLo) {
      p.y = yLo;
      ny = 1;
    } else if (p.y > yHi) {
      p.y = yHi;
      ny = -1;
    }
    if (p.z < zLo) {
      p.z = zLo;
      nz = 1;
    } else if (p.z > zHi) {
      p.z = zHi;
      nz = -1;
    }
    const len = Math.hypot(p.x, p.y, p.z) || 1;
    if (nx || ny || nz) {
      const nlen = Math.hypot(nx, ny, nz) || 1;
      nx /= nlen;
      ny /= nlen;
      nz /= nlen;
      const vn = p.vx * nx + p.vy * ny + p.vz * nz;
      if (vn < 0) {
        p.vx -= 1.55 * vn * nx;
        p.vy -= 1.55 * vn * ny;
        p.vz -= 1.55 * vn * nz;
      }
    }
    if (len > 1) {
      p.x /= len;
      p.y /= len;
      p.z /= len;
      continue;
    }
    const ux = p.x / len;
    const uy = p.y / len;
    const uz = p.z / len;
    if (inside(ux, uy, uz)) {
      p.x = ux;
      p.y = uy;
      p.z = uz;
      return L;
    }
    return Math.max(0.2, L * len);
  }
  const len = Math.hypot(p.x, p.y, p.z) || 1;
  if (!inside(p.x / len, p.y / len, p.z / len)) return Math.max(0.2, L * Math.min(1, len));
  p.x /= len;
  p.y /= len;
  p.z /= len;
  return L;
}