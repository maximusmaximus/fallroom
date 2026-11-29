import type { Body, Room, World } from "@/fidget/sim";

export const PITCH = (10 * Math.PI) / 180;
export const DIST = 8;
export const HOLD_MS = 850;

export function camera(world: World) {
  const target = { x: 0, y: world.room.height * 0.46, z: 0 };
  const ro = {
    x: target.x + DIST * Math.cos(PITCH) * Math.sin(0),
    y: target.y + DIST * Math.sin(PITCH),
    z: target.z + DIST * Math.cos(PITCH) * Math.cos(0),
  };
  const fx = target.x - ro.x;
  const fy = target.y - ro.y;
  const fz = target.z - ro.z;
  const fl = Math.hypot(fx, fy, fz) || 1;
  const forward = { x: fx / fl, y: fy / fl, z: fz / fl };
  const rx = forward.y * 0 - forward.z * 1;
  const ry = forward.z * 0 - forward.x * 0;
  const rz = forward.x * 1 - forward.y * 0;
  const rl = Math.hypot(rx, ry, rz) || 1;
  const right = { x: rx / rl, y: ry / rl, z: rz / rl };
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  return { ro, forward, right, up, target };
}

export function ray(canvas: HTMLCanvasElement, clientX: number, clientY: number, world: World) {
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const uvx = (x - rect.width * 0.5) / Math.max(rect.height, 1);
  const uvy = (rect.height * 0.5 - y) / Math.max(rect.height, 1);
  const cam = camera(world);
  const dx = uvx * cam.right.x + uvy * cam.up.x + 1.5 * cam.forward.x;
  const dy = uvx * cam.right.y + uvy * cam.up.y + 1.5 * cam.forward.y;
  const dz = uvx * cam.right.z + uvy * cam.up.z + 1.5 * cam.forward.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { ...cam, dx: dx / len, dy: dy / len, dz: dz / len };
}

export function place(body: Body, x: number, y: number, z: number, room: Room) {
  const r = body.r * body.scale;
  body.x = Math.max(-room.halfW + r, Math.min(room.halfW - r, x));
  body.y = Math.max(r, Math.min(room.height - r, y));
  body.z = Math.max(-room.halfD + r, Math.min(room.halfD - r, z));
}
