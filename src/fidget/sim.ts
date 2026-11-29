import { FAMILY_KINDS, isTranslucentBall, KINDS, PIECE, type Kind } from "@/fidget/pieces";
import { areaExposedAt, currentSurfaces, latestMappedSurface, liveRadius, stepOutside, type Escapee } from "@/fidget/outside";
import { dropInCurrentView, dropOnView } from "@/fidget/lens";
import { clearTune, remote, setTune, takeCommands, tune, type Act, type SceneAct } from "@/fidget/remote";
import { tilt } from "@/fidget/tilt";

export type Room = {
  halfW: number;
  halfD: number;
  height: number;
};

/** Door set into the far wall, flush with it. Hinge is the left edge. Angle 0 is shut; positive swings deeper into the passage. */
export type Door = {
  angle: number;
  angVel: number;
  height: number;
  width: number;
  hingeX: number;
  z: number;
  depth: number;
};

/** Far wall, hinged along the floor. It stands for 30 seconds, then falls out into the passage. */
export type BackWall = {
  /** Seconds the wall has been standing. */
  age: number;
  released: boolean;
  /** 0 is upright. Positive falls out the back, away from the camera. */
  angle: number;
  angVel: number;
  hingeZ: number;
  width: number;
  height: number;
};

export type Hit = {
  kind: Kind;
  radius: number;
  rel: number;
  x: number;
  y: number;
  z: number;
  key: string;
};

export type Body = {
  i: number;
  id: number;
  kind: Kind;
  tag: (typeof PIECE)[Kind]["tag"];
  material: string;
  size: string;
  color: string;
  base: string;
  r: number;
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
  scale: number;
  opacity: number;
  shard: boolean;
  hidden: boolean;
  spare: boolean;
  mass: number;
  rest: number;
  gravity: number;
  freezeUntil: number;
  thrownUntil: number;
  grabbed: boolean;
  glow: number;
  /** Thin prism. Collides as a plate so the star can lie down and be landed on. */
  plate: boolean;
  /** Baked GSS paint, usually a spectral gradient. Null means a live flat color. */
  ink: string | null;
  /** Extra toy. Simulated, drawn in three.js, left out of the GSS shader so the glass march still finishes. */
  crowd: boolean;
  /** Parked while the GSS view is up, so it does not collide invisibly. */
  parked: boolean;
};

export type Liquid = {
  /** Pooled in the room plus anything still falling. */
  volume: number;
  /** Amount that has landed. Its free surface is the gravity plane. */
  pooled: number;
  /** Amount still in the air, falling from a pop. */
  splash: number;
  r: number;
  g: number;
  b: number;
  /** Unit down. Liquid is every point in the room with dot(down, p) >= level. */
  nx: number;
  ny: number;
  nz: number;
  /** Angular velocity of `down`. Underdamped, so a tilt sloshes past level. */
  wx: number;
  wy: number;
  wz: number;
  /** Plane constant for the current down direction. Volume under it equals `pooled`. */
  level: number;
  /** Deepest point of the pool, measured along down. */
  depth: number;
  /** Zero-mean surface chop, in world units. Does not change the poured volume. */
  ripple: number;
  phase: number;
  /** Recent hits and drags. A fixed ring, so a frame does not allocate. Visual only. */
  wakeX: Float32Array;
  wakeY: Float32Array;
  wakeZ: Float32Array;
  wakeAmp: Float32Array;
  wakeAge: Float32Array;
  wakeHead: number;
  /** Free-surface triangles, xyz tightly packed. */
  surf: Float32Array;
  /** Matching normals. */
  nrm: Float32Array;
  surfCount: number;
  sx: number;
  sy: number;
  sz: number;
  svx: number;
  svy: number;
  svz: number;
};

export type World = {
  room: Room;
  bodies: Body[];
  landed: boolean;
  stillFor: number;
  selected: number;
  /** Colored syrup left by popped glass, ice, and jelly balls. GSS does not draw it. */
  liquid: Liquid;
  /** Bumps when a body's shape or paint changes, so a mesh view can rebuild. */
  rev: number;
  /** When false, the extra pile is parked and a reseed must not drop it into the glass shader. */
  crowdAwake: boolean;
  door: Door;
  /** Far wall. Shut until it falls out on its hinge; toys can then leave into the camera room. */
  back: BackWall;
  /** Toys that passed out through the door and now fall in the camera view. */
  escaped: Escapee[];
  /** Timestamp of last toy dropped into camera space (enforces 25% reduced cadence). */
  lastSpillAt: number;
  /** Counter for 25% pass-through rate when toys reach the door/backwall. */
  spillTick: number;
  /** Last camera exposedStamp handled by stepCameraDrops. */
  handledExposeAt: number;
};

const G = 16;
const SHARDS = 8;
const SPARES = 2;

function hash(n: number) {
  let s = n >>> 0;
  s = Math.imul(s ^ (s >>> 16), 0x7feb352d);
  s = Math.imul(s ^ (s >>> 15), 0x846ca68b);
  s ^= s >>> 16;
  return (s >>> 0) / 4294967296;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function roomFor(width: number, height: number): Room {
  const aspect = clamp(width / Math.max(height, 1), 0.38, 2.2);
  const dist = 8;
  const pitch = (10 * Math.PI) / 180;
  const h = (dist * Math.cos(pitch)) / (1.5 + aspect);
  const w = h * aspect;
  return { halfW: w / 2, halfD: w, height: h };
}

function cameraBasis(room: Room) {
  const pitch = (10 * Math.PI) / 180;
  const dist = 8;
  const targetY = room.height * 0.46;
  const cam = { x: 0, y: targetY + dist * Math.sin(pitch), z: dist * Math.cos(pitch) };
  const fx = -cam.x;
  const fy = targetY - cam.y;
  const fz = -cam.z;
  const fl = Math.hypot(fx, fy, fz) || 1;
  const forward = { x: fx / fl, y: fy / fl, z: fz / fl };
  const rx = -forward.z;
  const rz = forward.x;
  const rl = Math.hypot(rx, rz) || 1;
  const right = { x: rx / rl, y: 0, z: rz / rl };
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  return { cam, forward, right, up };
}

function projectNdcY(room: Room, y: number, z: number) {
  const { cam, forward, up } = cameraBasis(room);
  const vx = -cam.x;
  const vy = y - cam.y;
  const vz = z - cam.z;
  const cy = vx * up.x + vy * up.y + vz * up.z;
  const cz = vx * forward.x + vy * forward.y + vz * forward.z;
  if (!(cz > 1e-4)) return -2;
  return cy / cz / Math.tan((37 * Math.PI) / 180 / 2);
}

/** Door flush with the far wall, at least 15% of the view tall. The passage continues past that wall, away from the camera. */
export function measureDoor(room: Room): Pick<Door, "height" | "width" | "hingeX" | "z" | "depth"> {
  const z = -room.halfD;
  let height = Math.max(0.2, room.height * 0.42);
  for (let i = 0; i < 8; i++) {
    const bottom = projectNdcY(room, 0, z);
    const top = projectNdcY(room, height, z);
    const frac = (top - bottom) / 2;
    if (!(frac > 0.01)) break;
    height *= 0.17 / frac;
  }
  const bottom = projectNdcY(room, 0, z);
  const frac = (projectNdcY(room, height, z) - bottom) / 2;
  if (frac < 0.15) height *= 0.15 / Math.max(frac, 0.02);
  const cap = room.height * 0.92;
  if (height > cap) height = cap;
  const width = Math.min(room.halfW * 0.78, Math.max(0.12, height * 0.5));
  const depth = Math.max(1.15, height * 2.15, width * 2.5);
  const grownH = Math.min(height * 1.25, room.height * 0.92);
  const grownW = Math.min(width * 1.25, room.halfW * 0.92);
  return { height: grownH, width: grownW, hingeX: -grownW / 2, z, depth };
}

export function doorDepth(door: { width: number; height: number; depth?: number }) {
  return door.depth && door.depth > 0 ? door.depth : Math.max(door.width * 1.35, door.height * 0.8);
}

/** The hole in the back, from the door glass out to the whole wall as it falls open. */
export function portalFrame(world: World) {
  const door = world.door;
  const room = world.room;
  const angle = Math.min(world.back?.angle ?? 0, Math.PI / 2);
  const k = angle / (Math.PI / 2);
  const ease = k * k * (3 - 2 * k);
  const shutW = Math.max(0.08, door.width);
  const shutH = Math.max(0.08, door.height);
  const width = shutW + (room.halfW * 2 - shutW) * ease;
  const height = shutH + (room.height - shutH) * ease;
  const cx = door.hingeX + door.width * 0.5 + (0 - (door.hingeX + door.width * 0.5)) * ease;
  const cy = door.height * 0.5 + (room.height * 0.5 - door.height * 0.5) * ease;
  return { cx, cy, width, height, ease, z: -room.halfD - 0.055 };
}

export function coverCrop(imageAspect: number, frameAspect: number) {
  let cu = 1;
  let cv = 1;
  let ou = 0;
  let ov = 0;
  if (imageAspect > frameAspect + 0.001) {
    cu = frameAspect / imageAspect;
    ou = (1 - cu) * 0.5;
  } else if (imageAspect + 0.001 < frameAspect) {
    cv = imageAspect / frameAspect;
    ov = (1 - cv) * 0.5;
  }
  return { cu, cv, ou, ov };
}

/** The swinging slab. t is the distance along the ray. Null when the ray misses the door. */
export function hitDoor(
  door: Door,
  rox: number,
  roy: number,
  roz: number,
  dx: number,
  dy: number,
  dz: number,
) {
  const theta = door.angle;
  const nx = Math.sin(theta);
  const nz = Math.cos(theta);
  const denom = dx * nx + dz * nz;
  if (Math.abs(denom) < 1e-5) return null;
  const t = ((door.hingeX - rox) * nx + (door.z - roz) * nz) / denom;
  if (!(t > 0.02)) return null;
  const x = rox + dx * t;
  const y = roy + dy * t;
  const z = roz + dz * t;
  const u = (x - door.hingeX) * Math.cos(theta) - (z - door.z) * Math.sin(theta);
  if (u < -0.02 || u > door.width + 0.02 || y < -0.02 || y > door.height + 0.02) return null;
  return { t };
}

/** Where a room ray meets the camera picture, unless the shut door is in front of it. */
export function hitPicture(
  world: World,
  rox: number,
  roy: number,
  roz: number,
  dx: number,
  dy: number,
  dz: number,
) {
  const frame = portalFrame(world);
  const zPlane = frame.z;
  if (Math.abs(dz) < 1e-6) return null;
  const t = (zPlane - roz) / dz;
  if (!(t > 0.02)) return null;
  const x = rox + dx * t;
  const y = roy + dy * t;
  const uPlane = (x - frame.cx) / Math.max(0.05, frame.width) + 0.5;
  const vPlane = (y - frame.cy) / Math.max(0.05, frame.height) + 0.5;
  if (uPlane < 0 || uPlane > 1 || vPlane < 0 || vPlane > 1) return null;
  if ((world.back?.angle ?? 0) < 0.45) {
    const doorHit = hitDoor(world.door, rox, roy, roz, dx, dy, dz);
    if (doorHit && doorHit.t < t - 0.02) return null;
  }
  const aspect = cameraAspect();
  const crop = coverCrop(aspect, frame.width / Math.max(0.05, frame.height));
  return {
    t,
    u: crop.ou + uPlane * crop.cu,
    v: crop.ov + vPlane * crop.cv,
  };
}

export function cameraAspect() {
  if (typeof document === "undefined") return 3 / 4;
  const video = document.querySelector("video");
  if (video instanceof HTMLVideoElement && video.videoWidth > 2 && video.videoHeight > 2) {
    return video.videoWidth / video.videoHeight;
  }
  return Math.max(2, window.innerWidth) / Math.max(2, window.innerHeight);
}

const BACK_HOLD = 30;
/** How far the open back lets a toy travel before it spills into the camera room. */
export const BACK_PASSAGE = 0.8;

function measureBack(room: Room): Pick<BackWall, "hingeZ" | "width" | "height"> {
  return { hingeZ: -room.halfD, width: room.halfW * 2, height: room.height };
}

function hexOf(r: number, g: number, b: number) {
  const c = (v: number) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function rgbOf(hex: string) {
  const raw = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#9fd4ff";
  const n = (i: number) => parseInt(raw.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  return { r: n(0), g: n(1), b: n(2) };
}

function paint(kind: Kind, salt: number) {
  const { r, g, b } = rgbOf(PIECE[kind].color);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  h = (h + (hash(salt) * 2 - 1) * 43 + 360) % 360;
  s = clamp(s + (hash(salt + 3) * 2 - 1) * 0.22 + 0.08, 0.2, 1);
  const ll = clamp(l + (hash(salt + 5) * 2 - 1) * 0.06, 0.18, 0.86);
  const c = (1 - Math.abs(2 * ll - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ll - c / 2;
  let rr: number;
  let gg: number;
  let bb: number;
  if (h < 60) [rr, gg, bb] = [c, x, 0];
  else if (h < 120) [rr, gg, bb] = [x, c, 0];
  else if (h < 180) [rr, gg, bb] = [0, c, x];
  else if (h < 240) [rr, gg, bb] = [0, x, c];
  else if (h < 300) [rr, gg, bb] = [x, 0, c];
  else [rr, gg, bb] = [c, 0, x];
  return hexOf(rr + m, gg + m, bb + m);
}

function saturate(hex: string, amount: number) {
  if (amount <= 0.001) return hex;
  const { r, g, b } = rgbOf(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const mid = (max + min) / 2 || 1;
  const k = 1 + amount * 0.65;
  return hexOf(mid + (r - mid) * k, mid + (g - mid) * k, mid + (b - mid) * k);
}

function shuffle<T>(list: T[], salt: number) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(hash((salt + i * 17) >>> 0) * (i + 1));
    const a = out[i];
    const b = out[j];
    if (a === undefined || b === undefined) continue;
    out[i] = b;
    out[j] = a;
  }
  return out;
}

function makeBody(i: number, kind: Kind, radius: number, shard: boolean, spare: boolean, crowd = false): Body {
  const piece = PIECE[kind];
  const ink = !shard && piece.iridescent ? "spectral" : null;
  const color = ink ? piece.color : paint(kind, i * 17 + 3);
  return {
    i,
    id: i,
    kind,
    tag: piece.tag,
    material: piece.material,
    size: "",
    color,
    base: color,
    r: radius,
    x: 0,
    y: -30,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: hash(i * 13 + 1) * Math.PI * 2,
    ry: hash(i * 13 + 2) * Math.PI * 2,
    rz: hash(i * 13 + 3) * Math.PI * 2,
    sx: 0,
    sy: 0,
    sz: 0,
    scale: shard || spare ? 0.001 : 1,
    opacity: shard || spare ? 0 : 1,
    shard,
    hidden: shard || spare,
    spare,
    mass: Math.max(0.22, radius * radius * radius * 10),
    rest: piece.restitution,
    gravity: 1,
    freezeUntil: 0,
    thrownUntil: 0,
    grabbed: false,
    glow: 0,
    plate: kind === "prism" && !shard,
    ink,
    crowd,
    parked: false,
  };
}

function drop(body: Body, room: Room, salt: number) {
  body.parked = false;
  body.hidden = false;
  body.grabbed = false;
  body.spare = false;
  body.scale = 1;
  body.opacity = body.shard ? 0.22 : 1;
  body.vx = (hash(salt + 1) * 2 - 1) * 0.35;
  body.vy = 0;
  body.vz = (hash(salt + 2) * 2 - 1) * 0.35;
  body.sx = body.sy = body.sz = 0;
  const pad = body.r * body.scale + 0.04;
  body.x = (hash(salt + 3) * 2 - 1) * Math.max(0.05, room.halfW - pad);
  body.z = (hash(salt + 5) * 2 - 1) * Math.max(0.05, room.halfD - pad);
  body.y = room.height + body.r + hash(salt + 9) * room.height * 0.85;
}

function emptyLiquid(): Liquid {
  return {
    volume: 0,
    pooled: 0,
    splash: 0,
    r: 0.75,
    g: 0.88,
    b: 1,
    nx: 0,
    ny: -1,
    nz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    level: 0,
    depth: 0,
    ripple: 0,
    phase: 0,
    wakeX: new Float32Array(WAKE_N),
    wakeY: new Float32Array(WAKE_N),
    wakeZ: new Float32Array(WAKE_N),
    wakeAmp: new Float32Array(WAKE_N),
    wakeAge: new Float32Array(WAKE_N),
    wakeHead: 0,
    surf: new Float32Array(0),
    nrm: new Float32Array(0),
    surfCount: 0,
    sx: 0,
    sy: 0,
    sz: 0,
    svx: 0,
    svy: 0,
    svz: 0,
  };
}

function pickFromFamily(kinds: Kind[], count: number, salt: number): Kind[] {
  const out: Kind[] = [];
  let pool = shuffle(kinds, salt);
  for (let n = 0; n < count; n++) {
    if (n > 0 && n % kinds.length === 0) pool = shuffle(kinds, salt + n * 31);
    out.push(pool[n % pool.length]!);
  }
  return out;
}

export function createWorld(width: number, height: number): World {
  const room = roomFor(width, height);
  const salt = (Math.floor(performance.now()) ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  // Balanced shape distribution: equal spheres (10), cubes (10), triangles (10), other polygons (10),
  // plus a few bent curved pipes (4) and gem-looking stones (6) = 50 pieces total.
  const balanced: Kind[] = [
    ...pickFromFamily(FAMILY_KINDS.sphere, 10, salt + 11),
    ...pickFromFamily(FAMILY_KINDS.cube, 10, salt + 23),
    ...pickFromFamily(FAMILY_KINDS.triangle, 10, salt + 37),
    ...pickFromFamily(FAMILY_KINDS.polygon, 10, salt + 53),
    ...pickFromFamily(FAMILY_KINDS.pipe, 4, salt + 71),
    ...pickFromFamily(FAMILY_KINDS.gem, 6, salt + 89),
  ];
  const batch = shuffle(balanced, salt + 101);
  const radii = batch.map((_, n) => {
    const u = hash((salt + n * 19) >>> 0);
    const v = hash((salt + n * 23 + 1) >>> 0);
    const w = hash((salt + n * 31 + 2) >>> 0);
    return 0.04 + u * 0.12 + v * v * 0.4 + w * w * w * 1.15;
  });
  const volume = room.halfW * 2 * room.height * room.halfD * 2;
  const sampleVol = radii.slice(0, 10).reduce((sum, r) => sum + (4 / 3) * Math.PI * r * r * r, 0);
  let fit = Math.cbrt((volume * 0.25) / Math.max(sampleVol, 1e-6));
  const peak = Math.max(...radii.slice(0, 10)) * fit;
  const roomCap = room.halfW * 0.78;
  if (peak > roomCap) fit *= roomCap / peak;
  fit *= 0.5;
  const maxPiece = room.halfW * 0.39;
  const sized = (n: number) => {
    const wobble = 0.36 + hash((salt + n * 53 + 9) >>> 0) * 1.28;
    return Math.min(maxPiece, Math.max(0.04, (radii[n] ?? 0.2) * fit * wobble));
  };
  const bodies: Body[] = [];
  let i = 0;
  for (let n = 0; n < batch.length; n++) {
    const kind = batch[n] ?? "bakelite";
    const body = makeBody(i++, kind, sized(n), false, false, false);
    drop(body, room, n * 23 + salt);
    bodies.push(body);
  }
  const sparePool = shuffle([...KINDS], salt + 131);
  for (let n = 0; n < SPARES; n++) {
    const kind = sparePool[n % sparePool.length] ?? "bakelite";
    bodies.push(makeBody(i++, kind, sized(batch.length + n), false, true));
  }
  for (let n = 0; n < SHARDS; n++) {
    const kind = KINDS[Math.floor(hash((salt + n * 13) >>> 0) * KINDS.length)] ?? "felt";
    const wobble = 0.45 + hash((salt + n * 29) >>> 0) * 1.1;
    bodies.push(makeBody(i++, kind, (0.028 + hash((salt + n + 40) >>> 0) * 0.07) * wobble, true, false));
  }
  return {
    room,
    bodies,
    landed: false,
    stillFor: 0,
    selected: bodies[0]?.id ?? -1,
    liquid: emptyLiquid(),
    rev: 0,
    crowdAwake: true,
    door: { angle: 0, angVel: 0, ...measureDoor(room) },
    back: { age: 0, released: false, angle: 0, angVel: 0, ...measureBack(room) },
    escaped: [],
    lastSpillAt: 0,
    spillTick: 0,
    handledExposeAt: 0,
  };
}

function gravity() {
  const now = performance.now();
  if (remote.hasGyro && now - remote.gyroAt < 900) {
    if (remote.vector) return [remote.gx * G, remote.gy * G, remote.gz * G] as const;
    return [
      Math.sin(remote.roll) * G,
      -Math.cos(remote.roll) * Math.cos(remote.pitch) * G,
      Math.sin(remote.pitch) * G,
    ] as const;
  }
  if (tilt.hasGravity) return [tilt.gx * G, tilt.gy * G, tilt.gz * G] as const;
  const k = 1 - Math.exp(-3.6 * 0.016);
  tilt.smoothRoll += (tilt.roll - tilt.smoothRoll) * k;
  tilt.smoothPitch += (tilt.pitch - tilt.smoothPitch) * k;
  const roll = clamp(tilt.smoothRoll, -1.05, 1.05);
  const pitch = clamp(tilt.smoothPitch, -1.05, 1.05);
  return [Math.sin(roll) * G, -Math.cos(roll) * Math.cos(pitch) * G, Math.sin(pitch) * G] as const;
}

/** Unit-ish fall direction, without advancing the tilt smoother. */
export function gravityNow() {
  const now = performance.now();
  if (remote.hasGyro && now - remote.gyroAt < 900) {
    if (remote.vector) return [remote.gx, remote.gy, remote.gz] as const;
    return [
      Math.sin(remote.roll),
      -Math.cos(remote.roll) * Math.cos(remote.pitch),
      Math.sin(remote.pitch),
    ] as const;
  }
  if (tilt.hasGravity) return [tilt.gx, tilt.gy, tilt.gz] as const;
  const roll = tilt.smoothRoll;
  const pitch = tilt.smoothPitch;
  return [Math.sin(roll), -Math.cos(roll) * Math.cos(pitch), Math.sin(pitch)] as const;
}

function hide(body: Body) {
  body.hidden = true;
  body.grabbed = false;
  body.vx = body.vy = body.vz = 0;
  body.scale = 0.001;
  body.opacity = 0;
  body.y = -30;
  body.thrownUntil = 0;
}

function restock(world: World) {
  let salt = performance.now();
  for (const item of world.bodies) {
    if (item.shard) {
      hide(item);
      continue;
    }
    if (item.spare) continue;
    if (item.crowd && !world.crowdAwake) continue;
    drop(item, world.room, salt);
    salt += 17;
  }
  world.landed = true;
  world.rev += 1;
}

/** Reduced camera-view fall cadence (25% of raw spill rate). */
const CAMERA_DROP_COOLDOWN_MS = 2600;
const CAMERA_EXPOSE_DROP_MS = 3200;
const CAMERA_IDLE_DROP_MS = 6400;
const MAX_ESCAPED = 20;

let spillSerial = 1;

function pushEscapee(world: World, body: Body, spot: { x: number; y: number; z: number }) {
  if (!world.escaped) world.escaped = [];
  if (world.escaped.length >= MAX_ESCAPED) {
    // Recycle oldest non-grabbed item so the camera space stays responsive and balanced
    const oldIdx = world.escaped.findIndex((item) => !item.grabbed);
    if (oldIdx >= 0) world.escaped.splice(oldIdx, 1);
  }
  const rest = Math.max(0.44, Math.min(0.64, body.rest * 1.15));
  world.escaped.push({
    i: spillSerial++,
    kind: body.kind,
    tag: body.tag,
    color: body.base || body.color,
    r: body.r,
    scale: Math.max(0.4, Math.min(body.scale, 1.35)),
    x: spot.x,
    y: spot.y,
    z: spot.z,
    vx: body.vx * 0.08,
    vy: Math.min(-0.2, body.vy * 0.14),
    vz: body.vz * 0.06,
    rx: body.rx,
    ry: body.ry,
    rz: body.rz,
    sx: body.sx * 0.45 + (Math.random() - 0.5) * 1.2,
    sy: body.sy * 0.45 + (Math.random() - 0.5) * 1.2,
    sz: body.sz * 0.45 + (Math.random() - 0.5) * 1.2,
    mass: body.mass,
    rest,
    grabbed: false,
    placed: 1,
    waiting: 0,
  });
}

/**
 * Leave the passage and drop into the camera's room, throttled to 25% frequency so drops
 * feel deliberate and bouncy rather than flooding the view.
 */
function spill(
  world: World,
  body: Body,
  _mouth?: { x0: number; width: number; height: number },
) {
  if (body.hidden || body.spare || body.grabbed || body.parked) return;
  const now = performance.now();
  world.spillTick += 1;
  // 25% pass rate + cooldown; non-passing items bounce gently back inside the room
  if (world.spillTick % 4 !== 1 || now - world.lastSpillAt < CAMERA_DROP_COOLDOWN_MS) {
    body.z = Math.max(body.z, -world.room.halfD + body.r * body.scale + 0.06);
    body.vz = Math.abs(body.vz) * Math.max(0.45, body.rest) + 0.35;
    return;
  }
  world.lastSpillAt = now;
  if (!world.escaped) world.escaped = [];
  const frame = portalFrame(world);
  const across = Math.max(0.08, Math.min(0.92, (body.x - (frame.cx - frame.width * 0.5)) / Math.max(0.08, frame.width)));
  const up = Math.max(0.08, Math.min(0.92, (body.y - (frame.cy - frame.height * 0.5)) / Math.max(0.08, frame.height)));
  const aspect = cameraAspect();
  const crop = coverCrop(aspect, frame.width / Math.max(0.05, frame.height));
  const u = crop.ou + across * crop.cu;
  const v = crop.ov + up * crop.cv;
  const rad = liveRadius({ r: body.r, scale: Math.max(0.4, Math.min(body.scale, 1.35)) });
  const spot = dropOnView(u, v, aspect, currentSurfaces(), rad, world.escaped);
  pushEscapee(world, body, spot);
  hide(body);
  const solids = world.bodies.filter((item) => !item.shard && !item.hidden && !item.spare);
  if (solids.length === 0) restock(world);
}

/**
 * Called while Camera view is open. Drops items into newly exposed camera areas and newly
 * mapped surfaces at the reduced 25% cadence so moving the camera populates new surfaces.
 */
export function stepCameraDrops(world: World, aspect: number, now = performance.now()): boolean {
  const exposedAt = areaExposedAt();
  const newlyExposed = exposedAt > world.handledExposeAt;
  const elapsed = now - world.lastSpillAt;
  const cooldown = newlyExposed ? CAMERA_EXPOSE_DROP_MS : CAMERA_IDLE_DROP_MS;
  if (elapsed < cooldown) return false;
  if (!newlyExposed && world.escaped.length >= 10) return false;

  // Pick a balanced visible toy from the room (or cycle balanced families if room is low)
  const candidates = world.bodies.filter((item) => !item.shard && !item.hidden && !item.spare && !item.grabbed);
  const body = candidates[Math.floor(Math.random() * candidates.length)];
  if (!body) return false;

  const rad = liveRadius({ r: body.r, scale: Math.max(0.4, Math.min(body.scale, 1.35)) });
  const spot = dropInCurrentView(aspect, currentSurfaces(), world.escaped, rad, latestMappedSurface());
  pushEscapee(world, body, spot);
  hide(body);
  world.lastSpillAt = now;
  if (newlyExposed) world.handledExposeAt = exposedAt;
  const solids = world.bodies.filter((item) => !item.shard && !item.hidden && !item.spare);
  if (solids.length === 0) restock(world);
  return true;
}

function hexRgb(hex: string) {
  return rgbOf(hex);
}

/** Glass, ice, and jelly spheres leave their volume as mixed-color water. The new liquid falls from the toy. */
function pour(world: World, body: Body) {
  if (body.shard || !isTranslucentBall(body.kind)) return;
  const radius = body.r * Math.max(body.scale, 0.001);
  const vol = (4 / 3) * Math.PI * radius * radius * radius;
  if (!(vol > 0)) return;
  const c = hexRgb(body.base || body.color);
  const L = world.liquid;
  const prev = L.volume;
  const next = prev + vol;
  L.volume = next;
  L.r = (L.r * prev + c.r * vol) / next;
  L.g = (L.g * prev + c.g * vol) / next;
  L.b = (L.b * prev + c.b * vol) / next;
  const s = L.splash;
  const ns = s + vol;
  if (s < 1e-8) {
    L.sx = body.x;
    L.sy = Math.max(body.y, 0.05);
    L.sz = body.z;
    L.svx = body.vx;
    L.svy = body.vy;
    L.svz = body.vz;
  } else {
    L.sx = (L.sx * s + body.x * vol) / ns;
    L.sy = (L.sy * s + Math.max(body.y, 0.05) * vol) / ns;
    L.sz = (L.sz * s + body.z * vol) / ns;
    L.svx = (L.svx * s + body.vx * vol) / ns;
    L.svy = (L.svy * s + body.vy * vol) / ns;
    L.svz = (L.svz * s + body.vz * vol) / ns;
  }
  L.splash = ns;
}

type V3 = { x: number; y: number; z: number };

function v3(x: number, y: number, z: number): V3 {
  return { x, y, z };
}
function vdot(a: V3, b: V3) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function vadd(a: V3, b: V3): V3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function vsub(a: V3, b: V3): V3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function vmul(a: V3, s: number): V3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
function vcross(a: V3, b: V3): V3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function vlen(a: V3) {
  return Math.hypot(a.x, a.y, a.z);
}
function vnorm(a: V3): V3 {
  const len = vlen(a) || 1;
  return vmul(a, 1 / len);
}
function vlerp(a: V3, b: V3, t: number): V3 {
  return vadd(a, vmul(vsub(b, a), t));
}

function roomCorners(room: Room): V3[] {
  const out: V3[] = [];
  for (const x of [-room.halfW, room.halfW]) {
    for (const y of [0, room.height]) {
      for (const z of [-room.halfD, room.halfD]) out.push(v3(x, y, z));
    }
  }
  return out;
}

function roomSpan(room: Room) {
  return room.halfW * 2 * room.halfD * 2 * room.height;
}

/** Outward-wound faces of the closed room. */
function roomFaces(room: Room): V3[][] {
  const x0 = -room.halfW;
  const x1 = room.halfW;
  const y0 = 0;
  const y1 = room.height;
  const z0 = -room.halfD;
  const z1 = room.halfD;
  return [
    [v3(x0, y1, z0), v3(x0, y1, z1), v3(x1, y1, z1), v3(x1, y1, z0)],
    [v3(x0, y0, z1), v3(x0, y0, z0), v3(x1, y0, z0), v3(x1, y0, z1)],
    [v3(x1, y0, z0), v3(x1, y1, z0), v3(x1, y1, z1), v3(x1, y0, z1)],
    [v3(x0, y0, z1), v3(x0, y1, z1), v3(x0, y1, z0), v3(x0, y0, z0)],
    [v3(x0, y0, z1), v3(x1, y0, z1), v3(x1, y1, z1), v3(x0, y1, z1)],
    [v3(x0, y0, z0), v3(x0, y1, z0), v3(x1, y1, z0), v3(x1, y0, z0)],
  ];
}

function clipPoly(poly: V3[], n: V3, level: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = vdot(n, a) - level;
    const db = vdot(n, b) - level;
    const aIn = da >= -1e-6;
    const bIn = db >= -1e-6;
    if (aIn && bIn) out.push(b);
    else if (aIn && !bIn) out.push(vlerp(a, b, da / (da - db)));
    else if (!aIn && bIn) {
      out.push(vlerp(a, b, da / (da - db)));
      out.push(b);
    }
  }
  return out;
}

function samePoint(a: V3, b: V3) {
  return Math.abs(a.x - b.x) < 1e-5 && Math.abs(a.y - b.y) < 1e-5 && Math.abs(a.z - b.z) < 1e-5;
}

function capPolygon(faces: V3[][], n: V3, level: number): V3[] {
  const pts: V3[] = [];
  for (const face of faces) {
    for (const p of face) {
      if (Math.abs(vdot(n, p) - level) > 2e-4) continue;
      if (!pts.some((q) => samePoint(q, p))) pts.push(p);
    }
  }
  if (pts.length < 3) return [];
  let c = v3(0, 0, 0);
  for (const p of pts) c = vadd(c, p);
  c = vmul(c, 1 / pts.length);
  const t1 = vnorm(Math.abs(n.y) < 0.9 ? vcross(n, v3(0, 1, 0)) : vcross(n, v3(1, 0, 0)));
  const t2 = vcross(n, t1);
  pts.sort((a, b) => {
    const da = vsub(a, c);
    const db = vsub(b, c);
    return Math.atan2(vdot(da, t2), vdot(da, t1)) - Math.atan2(vdot(db, t2), vdot(db, t1));
  });
  pts.reverse();
  return pts;
}

function polyVolume(faces: V3[][]): number {
  let sum = 0;
  for (const face of faces) {
    if (face.length < 3) continue;
    const a = face[0];
    for (let i = 1; i < face.length - 1; i++) {
      const b = face[i];
      const c = face[i + 1];
      sum += vdot(a, vcross(b, c));
    }
  }
  return sum / 6;
}

function clipLiquid(room: Room, down: V3, level: number) {
  const n = vnorm(down);
  const faces = roomFaces(room)
    .map((face) => clipPoly(face, n, level))
    .filter((face) => face.length >= 3);
  return { n, faces, cap: capPolygon(faces, n, level) };
}

/** Volume of the room on the side dot(down, p) >= level. `down` need not be unit. */
export function liquidFillVolume(room: Room, down: V3, level: number): number {
  const n = vnorm(down);
  let inside = 0;
  for (const c of roomCorners(room)) if (vdot(n, c) >= level - 1e-7) inside += 1;
  const full = roomSpan(room);
  if (inside === 0) return 0;
  if (inside === 8) return full;
  const { faces, cap } = clipLiquid(room, n, level);
  const closed = cap.length >= 3 ? [...faces, cap] : faces;
  const vol = polyVolume(closed);
  return Number.isFinite(vol) ? Math.max(0, vol) : 0;
}

function solveLevel(room: Room, down: V3, volume: number) {
  const n = vnorm(down);
  let smin = Infinity;
  let smax = -Infinity;
  for (const c of roomCorners(room)) {
    const s = vdot(n, c);
    if (s < smin) smin = s;
    if (s > smax) smax = s;
  }
  const full = roomSpan(room);
  if (!(volume > 1e-12)) return smax;
  if (volume >= full - 1e-8) return smin;
  let lo = smin;
  let hi = smax;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) * 0.5;
    if (liquidFillVolume(room, n, mid) > volume) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

function liquidDepth(room: Room, n: V3, level: number) {
  let max = 0;
  for (const c of roomCorners(room)) {
    const d = vdot(n, c) - level;
    if (d > max) max = d;
  }
  return max;
}

const WAKE_N = 32;
/** Half again as slow as the watery pool, so a tilt creeps instead of snapping. */
const SLOSH_W = 3.6;
/** Half again the old damping (0.22). Still underdamped, so the surface sloshes, then settles. */
const SLOSH_Z = 0.33;

function sloshDown(L: Liquid, tx: number, ty: number, tz: number, dt: number) {
  const steps = 2;
  const h = dt / steps;
  const dampC = 2 * SLOSH_Z * SLOSH_W;
  for (let s = 0; s < steps; s++) {
    const dx = L.nx;
    const dy = L.ny;
    const dz = L.nz;
    const ax = dy * tz - dz * ty;
    const ay = dz * tx - dx * tz;
    const az = dx * ty - dy * tx;
    const sinT = Math.hypot(ax, ay, az);
    const cosT = clamp(dx * tx + dy * ty + dz * tz, -1, 1);
    const theta = Math.atan2(sinT, cosT);
    if (sinT > 1e-5) {
      const ix = ax / sinT;
      const iy = ay / sinT;
      const iz = az / sinT;
      const wAx = L.wx * ix + L.wy * iy + L.wz * iz;
      const acc = SLOSH_W * SLOSH_W * theta - dampC * wAx;
      L.wx += ix * acc * h;
      L.wy += iy * acc * h;
      L.wz += iz * acc * h;
    } else {
      const damp = Math.exp(-dampC * h);
      L.wx *= damp;
      L.wy *= damp;
      L.wz *= damp;
      if (cosT < 0) {
        const px = Math.abs(dy) < 0.8 ? 0 : 1;
        const py = Math.abs(dy) < 0.8 ? 1 : 0;
        const kx = -dz * py;
        const ky = dz * px;
        const kz = dx * py - dy * px;
        const kl = Math.hypot(kx, ky, kz) || 1;
        L.wx += (kx / kl) * SLOSH_W * theta * h;
        L.wy += (ky / kl) * SLOSH_W * theta * h;
        L.wz += (kz / kl) * SLOSH_W * theta * h;
      }
    }
    const wlen = Math.hypot(L.wx, L.wy, L.wz);
    const ang = wlen * h;
    if (ang > 1e-8) {
      const ix = L.wx / wlen;
      const iy = L.wy / wlen;
      const iz = L.wz / wlen;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const cx = iy * dz - iz * dy;
      const cy = iz * dx - ix * dz;
      const cz = ix * dy - iy * dx;
      const ad = ix * dx + iy * dy + iz * dz;
      const ox = dx * cos + cx * sin + ix * ad * (1 - cos);
      const oy = dy * cos + cy * sin + iy * ad * (1 - cos);
      const oz = dz * cos + cz * sin + iz * ad * (1 - cos);
      const m = Math.hypot(ox, oy, oz) || 1;
      L.nx = ox / m;
      L.ny = oy / m;
      L.nz = oz / m;
    }
  }
}

function growSurf(L: Liquid, need: number) {
  if (L.surf.length >= need && L.nrm.length >= need) return;
  const cap = Math.max(need, L.surf.length * 2, 288);
  const p = new Float32Array(cap);
  const n = new Float32Array(cap);
  p.set(L.surf);
  n.set(L.nrm);
  L.surf = p;
  L.nrm = n;
}

function pushTri(L: Liquid, count: number, a: V3, b: V3, c: V3) {
  const ab = vsub(b, a);
  const ac = vsub(c, a);
  const cr = vcross(ab, ac);
  if (vlen(cr) < 1e-10) return count;
  const n = vnorm(cr);
  growSurf(L, count + 9);
  const p = L.surf;
  const nr = L.nrm;
  const verts = [a, b, c];
  for (let i = 0; i < 3; i++) {
    const v = verts[i];
    p[count] = v.x;
    nr[count] = n.x;
    p[count + 1] = v.y;
    nr[count + 1] = n.y;
    p[count + 2] = v.z;
    nr[count + 2] = n.z;
    count += 3;
  }
  return count;
}

function offsetFace(face: V3[], room: Room, pad: number): V3[] {
  const mid = face.reduce((s, p) => vadd(s, p), v3(0, 0, 0));
  const c = vmul(mid, 1 / face.length);
  const inward = vnorm(vsub(v3(0, room.height * 0.5, 0), c));
  return face.map((p) => {
    const q = vadd(p, vmul(inward, pad));
    return v3(
      clamp(q.x, -room.halfW + pad * 0.2, room.halfW - pad * 0.2),
      clamp(q.y, pad * 0.2, room.height - pad * 0.2),
      clamp(q.z, -room.halfD + pad * 0.2, room.halfD - pad * 0.2),
    );
  });
}

function smoothNormals(p: Float32Array, nr: Float32Array, count: number) {
  const acc = new Map<string, V3>();
  const keyOf = (i: number) => `${p[i].toFixed(4)},${p[i + 1].toFixed(4)},${p[i + 2].toFixed(4)}`;
  for (let i = 0; i < count; i += 9) {
    const n = v3(nr[i], nr[i + 1], nr[i + 2]);
    for (const k of [0, 3, 6]) {
      const key = keyOf(i + k);
      const have = acc.get(key);
      acc.set(key, have ? vadd(have, n) : n);
    }
  }
  for (let i = 0; i < count; i += 3) {
    const a = acc.get(keyOf(i));
    if (!a) continue;
    const n = vnorm(a);
    nr[i] = n.x;
    nr[i + 1] = n.y;
    nr[i + 2] = n.z;
  }
}

function stampWake(L: Liquid, x: number, y: number, z: number, amp: number) {
  const reach2 = 0.085 * 0.085;
  let best = -1;
  let bestD = reach2;
  for (let i = 0; i < WAKE_N; i++) {
    if (L.wakeAmp[i] < 1e-4 || L.wakeAge[i] > 0.1) continue;
    const dx = L.wakeX[i] - x;
    const dy = L.wakeY[i] - y;
    const dz = L.wakeZ[i] - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD) {
      bestD = d2;
      best = i;
    }
  }
  const strength = Math.min(0.06, amp);
  if (best >= 0) {
    if (strength > L.wakeAmp[best]) L.wakeAmp[best] = strength;
    return;
  }
  const i = L.wakeHead % WAKE_N;
  L.wakeHead = i + 1;
  L.wakeX[i] = x;
  L.wakeY[i] = y;
  L.wakeZ[i] = z;
  L.wakeAmp[i] = strength;
  L.wakeAge[i] = 0;
}

function ageWakes(L: Liquid, dt: number) {
  for (let i = 0; i < WAKE_N; i++) {
    if (L.wakeAmp[i] < 1e-5) continue;
    L.wakeAge[i] += dt;
    if (L.wakeAge[i] > 1.35) L.wakeAmp[i] = 0;
  }
}

function stirLiquid(world: World) {
  const L = world.liquid;
  if (L.pooled < 1e-6) return;
  const dxn = L.nx;
  const dyn = L.ny;
  const dzn = L.nz;
  const level = L.level;
  for (const body of world.bodies) {
    if (body.hidden || body.spare || body.parked) continue;
    const rad = body.r * Math.max(0.2, body.scale);
    const depthIn = body.x * dxn + body.y * dyn + body.z * dzn - level;
    if (depthIn < -rad * 0.96 || depthIn > rad * 2.1 + 0.1) continue;
    const sink = (depthIn + rad) / Math.max(rad, 0.04);
    if (sink < 0.08) continue;
    const speed = Math.hypot(body.vx, body.vy, body.vz);
    if (speed < 0.32) continue;
    const amp = Math.min(0.05, (0.006 + speed * 0.009) * Math.min(1.2, rad / 0.1) * Math.min(1, sink));
    stampWake(L, body.x - dxn * depthIn, body.y - dyn * depthIn, body.z - dzn * depthIn, amp);
  }
}

function surfaceLift(
  L: Liquid,
  touch: { x: number; y: number; z: number; rad: number; amp: number; phase: number }[],
  base: V3,
  down: V3,
  t1: V3,
  t2: V3,
  amp: number,
  phase: number,
  capH: number,
) {
  const u = vdot(base, t1);
  const v = vdot(base, t2);
  const w1 = Math.sin(u * 4.1 + phase * 1.05) * Math.sin(v * 3.05 - phase * 0.55);
  const w2 = Math.sin((u + v * 0.55) * 6.6 + phase * 1.35);
  let h = (w1 * 0.62 + w2 * 0.38) * amp * 0.65;
  const bx = base.x;
  const by = base.y;
  const bz = base.z;
  const dxn = down.x;
  const dyn = down.y;
  const dzn = down.z;
  for (let i = 0; i < WAKE_N; i++) {
    const wa = L.wakeAmp[i];
    if (wa < 1e-4) continue;
    const age = L.wakeAge[i];
    const dx = bx - L.wakeX[i];
    const dy = by - L.wakeY[i];
    const dz = bz - L.wakeZ[i];
    const along = dx * dxn + dy * dyn + dz * dzn;
    const r = Math.hypot(dx - dxn * along, dy - dyn * along, dz - dzn * along);
    const band = r - age * 0.42;
    const sigma = 0.11 + age * 0.05;
    const ring = Math.sin(band * 8.2) * Math.exp(-(band * band) / (sigma * sigma * 5.5));
    h += wa * ring * Math.exp(-age * 1.55);
  }
  for (let i = 0; i < touch.length; i++) {
    const b = touch[i];
    const dx = bx - b.x;
    const dy = by - b.y;
    const dz = bz - b.z;
    const along = dx * dxn + dy * dyn + dz * dzn;
    const r = Math.hypot(dx - dxn * along, dy - dyn * along, dz - dzn * along);
    if (r > b.rad * 2.6 + 0.05) continue;
    const nrm = r / Math.max(b.rad, 0.045);
    const dent = Math.exp(-nrm * nrm * 1.45);
    const crown = Math.exp(-((nrm - 1.2) * (nrm - 1.2)) * 3.8);
    const pulse = Math.sin(phase * 1.15 - nrm * 5.5 + b.phase) * Math.exp(-nrm * 0.85) * 0.18;
    h += (-dent * 1.05 + crown * 0.42 + pulse) * b.amp;
  }
  if (h > capH) return capH;
  if (h < -capH) return -capH;
  return h;
}

function poolContacts(L: Liquid, bodies: Body[]) {
  const touch: { x: number; y: number; z: number; rad: number; amp: number; phase: number }[] = [];
  const dxn = L.nx;
  const dyn = L.ny;
  const dzn = L.nz;
  const level = L.level;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b.hidden || b.spare || b.parked) continue;
    const rad = b.r * Math.max(0.2, b.scale);
    const depthIn = b.x * dxn + b.y * dyn + b.z * dzn - level;
    if (depthIn < -rad * 0.96 || depthIn > rad * 2.15 + 0.12) continue;
    const sink = Math.min(1, Math.max(0, (depthIn + rad) / Math.max(rad * 0.85, 0.04)));
    if (sink < 0.06) continue;
    const speed = Math.hypot(b.vx, b.vy, b.vz);
    touch.push({
      x: b.x - dxn * depthIn,
      y: b.y - dyn * depthIn,
      z: b.z - dzn * depthIn,
      rad,
      amp: Math.min(0.042, rad * 0.28) * (0.35 + 0.65 * sink) * (0.7 + Math.min(speed, 2.5) * 0.22),
      phase: b.i * 0.7,
    });
  }
  return touch;
}

function rebuildSurface(L: Liquid, room: Room, bodies: Body[]) {
  const n = vnorm(v3(L.nx, L.ny, L.nz));
  const { faces, cap } = clipLiquid(room, n, L.level);
  const outward = vmul(n, -1);
  let count = 0;
  const pad = Math.min(0.016, Math.max(0.0035, L.depth * 0.3));
  for (const face of faces) {
    const moved = offsetFace(face, room, pad);
    for (let i = 1; i < moved.length - 1; i++) count = pushTri(L, count, moved[0], moved[i], moved[i + 1]);
  }
  if (cap.length >= 3) {
    let c = v3(0, 0, 0);
    for (const p of cap) c = vadd(c, p);
    c = vmul(c, 1 / cap.length);
    const tu = vnorm(Math.abs(outward.y) < 0.92 ? vcross(outward, v3(0, 1, 0)) : vcross(outward, v3(1, 0, 0)));
    const tv = vcross(outward, tu);
    const amp = L.ripple;
    const phase = L.phase;
    const capH = Math.min(0.05, Math.max(0.008, L.depth * 0.7));
    const touch = poolContacts(L, bodies);
    const place = (base: V3, edge: number) => {
      const e = edge * edge;
      const lift = surfaceLift(L, touch, base, n, tu, tv, amp, phase, capH);
      return vadd(base, vmul(outward, 0.0015 * e + lift * e));
    };
    const steps = 4;
    for (let i = 0; i < cap.length; i++) {
      const A = cap[i];
      const B = cap[(i + 1) % cap.length];
      for (let s = 0; s < steps; s++) {
        const s0 = s / steps;
        const s1 = (s + 1) / steps;
        for (let t = 0; t < steps; t++) {
          const t0 = t / steps;
          const t1 = (t + 1) / steps;
          const at = (sv: number, tvv: number) => place(vlerp(vlerp(A, B, sv), c, tvv), tvv);
          const p00 = at(s0, t0);
          const p10 = at(s1, t0);
          const p01 = at(s0, t1);
          const p11 = at(s1, t1);
          count = pushTri(L, count, p00, p10, p11);
          count = pushTri(L, count, p00, p11, p01);
        }
      }
    }
  }
  if (count >= 9) smoothNormals(L.surf, L.nrm, count);
  L.surfCount = count;
}

function mergeSplash(L: Liquid) {
  const down = v3(L.nx, L.ny, L.nz);
  const vn = L.svx * down.x + L.svy * down.y + L.svz * down.z;
  const tx = L.svx - down.x * vn;
  const ty = L.svy - down.y * vn;
  const tz = L.svz - down.z * vn;
  const kick = 0.41;
  L.wx += (down.y * tz - down.z * ty) * kick;
  L.wy += (down.z * tx - down.x * tz) * kick;
  L.wz += (down.x * ty - down.y * tx) * kick;
  const speed = Math.hypot(tx, ty, tz) + Math.abs(vn);
  L.ripple = Math.min(0.06, L.ripple + speed * 0.008);
  stampWake(L, L.sx, L.sy, L.sz, Math.min(0.06, 0.01 + speed * 0.014));
  L.pooled += L.splash;
  L.splash = 0;
  L.svx = L.svy = L.svz = 0;
}

function splashLanded(L: Liquid, room: Room, rad: number) {
  const down = v3(L.nx, L.ny, L.nz);
  if (L.pooled > 1e-6) {
    const s = L.sx * down.x + L.sy * down.y + L.sz * down.z;
    if (s + rad >= L.level - 0.004) return true;
  }
  const lead = v3(L.sx + down.x * rad, L.sy + down.y * rad, L.sz + down.z * rad);
  const eps = 0.006;
  return (
    lead.x <= -room.halfW + eps ||
    lead.x >= room.halfW - eps ||
    lead.y <= eps ||
    lead.y >= room.height - eps ||
    lead.z <= -room.halfD + eps ||
    lead.z >= room.halfD - eps
  );
}

function flowLiquid(world: World, dt: number, gx: number, gy: number, gz: number) {
  const L = world.liquid;
  const room = world.room;
  const gmag = Math.hypot(gx, gy, gz);
  const tx = gmag > 0.2 ? gx / gmag : L.nx;
  const ty = gmag > 0.2 ? gy / gmag : L.ny;
  const tz = gmag > 0.2 ? gz / gmag : L.nz;
  sloshDown(L, tx, ty, tz, dt);
  if (L.splash > 1e-6) {
    L.svx += gx * dt;
    L.svy += gy * dt;
    L.svz += gz * dt;
    const damp = Math.exp(-0.35 * dt);
    L.svx *= damp;
    L.svy *= damp;
    L.svz *= damp;
    L.sx += L.svx * dt;
    L.sy += L.svy * dt;
    L.sz += L.svz * dt;
    const rad = Math.cbrt((L.splash * 3) / (4 * Math.PI));
    if (splashLanded(L, room, rad)) mergeSplash(L);
    else {
      const minX = -room.halfW + rad;
      const maxX = room.halfW - rad;
      const minZ = -room.halfD + rad;
      const maxZ = room.halfD - rad;
      if (L.sx < minX) {
        L.sx = minX;
        L.svx = Math.abs(L.svx) * 0.25;
      } else if (L.sx > maxX) {
        L.sx = maxX;
        L.svx = -Math.abs(L.svx) * 0.25;
      }
      if (L.sz < minZ) {
        L.sz = minZ;
        L.svz = Math.abs(L.svz) * 0.25;
      } else if (L.sz > maxZ) {
        L.sz = maxZ;
        L.svz = -Math.abs(L.svz) * 0.25;
      }
      const ceil = room.height - rad;
      if (L.sy > ceil) {
        L.sy = ceil;
        L.svy = -Math.abs(L.svy) * 0.2;
      }
      if (L.sy < rad) {
        L.sy = rad;
        if (L.svy < 0) L.svy = -L.svy * 0.2;
      }
    }
  }
  if (L.pooled > 1e-8) {
    const n = vnorm(v3(L.nx, L.ny, L.nz));
    L.nx = n.x;
    L.ny = n.y;
    L.nz = n.z;
    const full = roomSpan(room);
    L.level = solveLevel(room, n, Math.min(L.pooled, full));
    L.depth = liquidDepth(room, n, L.level);
    const err = Math.acos(clamp(n.x * tx + n.y * ty + n.z * tz, -1, 1));
    const wmag = Math.hypot(L.wx, L.wy, L.wz);
    L.phase += dt * (2.15 + wmag * 0.22);
    const capAmp = Math.min(0.045, Math.max(0.003, L.depth * 0.2));
    L.ripple = Math.min(capAmp, L.ripple * Math.exp(-2.02 * dt) + (wmag * 0.016 + err * 0.06) * dt);
    ageWakes(L, dt);
    stirLiquid(world);
    rebuildSurface(L, room, world.bodies);
  } else {
    L.depth = 0;
    L.surfCount = 0;
    L.ripple *= Math.exp(-2.02 * dt);
    ageWakes(L, dt);
  }
}



function explode(world: World, body: Body) {
  pour(world, body);
  const at = { x: body.x, y: body.y, z: body.z };
  hide(body);
  const shards = world.bodies.filter((item) => item.shard);
  let n = 0;
  for (const shard of shards) {
    const ang = (n / shards.length) * Math.PI * 2 + hash(n + body.i);
    const up = 0.35 + hash(n + 8) * 0.9;
    shard.hidden = false;
    shard.x = at.x;
    shard.y = at.y;
    shard.z = at.z;
    shard.vx = Math.cos(ang) * (2.2 + hash(n + 2) * 2);
    shard.vy = up * 3.2;
    shard.vz = Math.sin(ang) * (2.2 + hash(n + 4) * 2);
    shard.scale = 1;
    shard.opacity = 0.2;
    shard.sx = 0;
    shard.sy = 0;
    shard.sz = 0;
    shard.color = paint(shard.kind, body.i * 31 + n);
    shard.base = shard.color;
    shard.ink = null;
    n += 1;
  }
  const solids = world.bodies.filter((item) => !item.shard && !item.hidden && !item.spare);
  if (solids.length === 0) restock(world);
  else world.rev += 1;
}

export function bodyById(world: World, id: number) {
  return world.bodies.find((body) => body.id === id);
}

function fresh(world: World) {
  return world.bodies.find((item) => item.spare || (item.hidden && !item.shard && !item.crowd));
}

function duplicate(world: World, body: Body) {
  const spare = fresh(world);
  if (!spare) return;
  spare.spare = false;
  spare.hidden = false;
  spare.parked = false;
  spare.crowd = false;
  spare.kind = body.kind;
  spare.tag = body.tag;
  spare.material = body.material;
  spare.size = "";
  spare.ink = body.ink;
  spare.color = body.base;
  spare.base = body.base;
  spare.r = body.r;
  spare.plate = body.plate && !body.shard;
  spare.mass = body.mass;
  spare.x = body.x + 0.08;
  spare.y = body.y + body.r * 0.4;
  spare.z = body.z;
  spare.scale = 1;
  spare.opacity = 1;
  spare.vx = 0.4;
  spare.vy = 1.2;
  spare.vz = 0.2;
  spare.rx = body.rx;
  spare.ry = body.ry;
  spare.rz = body.rz;
  world.rev += 1;
}

function targetBody(world: World, id: number, kind?: string | null) {
  if (id >= 0) {
    const hit = bodyById(world, id);
    if (hit && !hit.hidden && !hit.spare) return hit;
  }
  if (kind) {
    const match = world.bodies.find(
      (item) => !item.hidden && !item.shard && !item.spare && item.kind === kind,
    );
    if (match) return match;
  }
  return world.bodies.find((item) => !item.hidden && !item.shard && !item.spare);
}

function act(world: World, op: Act, id: number, kind?: string | null) {
  const body = targetBody(world, id, kind);
  if (!body) return;
  const now = performance.now();
  if (op === "explode") {
    explode(world, body);
    clearTune(body.id);
    return;
  }
  if (op === "duplicate") {
    duplicate(world, body);
    return;
  }
  if (op === "glow") {
    body.glow = body.glow > 0.2 ? 0 : 1;
    setTune(body.id, { glow: body.glow });
    return;
  }
  if (op === "grow") {
    body.r = Math.min(world.room.halfW * 0.39, body.r * 1.22);
    world.rev += 1;
    return;
  }
  if (op === "shrink") {
    body.r = Math.max(0.035, body.r * 0.82);
    world.rev += 1;
    return;
  }
  if (op === "toss") {
    body.vy += 6.5;
    body.vx += (hash(body.i + 4) * 2 - 1) * 1.4;
    body.vz += (hash(body.i + 8) * 2 - 1) * 1.4;
    body.thrownUntil = now + 5000;
    return;
  }
  if (op === "paint") {
    body.ink = null;
    body.base = paint(body.kind, Math.floor(now) + body.i * 9);
    body.color = body.base;
    world.rev += 1;
    return;
  }
  if (op === "float") {
    body.gravity = body.gravity < 0.6 ? 1 : 0.18;
    setTune(body.id, { gravity: body.gravity });
    return;
  }
  if (op === "heavy") {
    body.gravity = body.gravity > 1.4 ? 1 : 2.1;
    setTune(body.id, { gravity: body.gravity });
    return;
  }
  if (op === "freeze") {
    body.freezeUntil = now + 4200;
    setTune(body.id, { freezeUntil: body.freezeUntil });
  }
}

function sceneAct(world: World, op: SceneAct) {
  const now = performance.now();
  const live = world.bodies.filter((body) => !body.hidden && !body.spare);
  if (op === "still") {
    for (const body of live) {
      body.vx = body.vy = body.vz = 0;
      body.sx = body.sy = body.sz = 0;
    }
    return;
  }
  if (op === "gather") {
    for (const body of live) {
      body.vx += -body.x * 2.4;
      body.vz += -body.z * 2.4;
      body.vy += 0.8;
    }
    return;
  }
  if (op === "scatter") {
    for (const body of live) {
      const d = Math.hypot(body.x, body.z) || 1;
      body.vx += (body.x / d) * 3.2;
      body.vz += (body.z / d) * 3.2;
      body.vy += 2.2;
      body.thrownUntil = now + 5000;
    }
    return;
  }
  const kick = op === "burst" ? 6.5 : 2.4;
  for (const body of live) {
    body.vx += (hash(body.i + Math.floor(now)) * 2 - 1) * kick;
    body.vy += hash(body.i + 5) * kick;
    body.vz += (hash(body.i + 9) * 2 - 1) * kick;
    body.thrownUntil = now + 5000;
  }
}

function rotYZ(a: number) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}
function rotXZ(a: number) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, 0, -s, 0, 1, 0, s, 0, c];
}
function rotXY(a: number) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}
function mulM(a: number[], b: number[]) {
  const m = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      m[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return m;
}
function transpose(m: number[]) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}
function applyM(m: number[], x: number, y: number, z: number) {
  return {
    x: m[0] * x + m[1] * y + m[2] * z,
    y: m[3] * x + m[4] * y + m[5] * z,
    z: m[6] * x + m[7] * y + m[8] * z,
  };
}

/** World-to-local, matching the GSS SDF: yz by rx, then xz by ry, then xy by rz. */
function gssW2L(rx: number, ry: number, rz: number) {
  return mulM(rotXY(rz), mulM(rotXZ(ry), rotYZ(rx)));
}

/** Row-major world-from-local. Local Z is the prism's thin axis. */
export function gssWorld(rx: number, ry: number, rz: number) {
  return transpose(gssW2L(rx, ry, rz));
}

function plateSize(body: Body) {
  const s = body.r * Math.max(body.scale, 0.001);
  return { R: s, H: s * 0.16 };
}

function inertiaOf(body: Body) {
  const radius = Math.max(0.045, body.r * Math.max(body.scale, 0.15));
  const mass = Math.max(body.mass, 0.05);
  return mass * radius * radius * (body.plate ? 0.28 : 0.4);
}

function capSpin(body: Body) {
  const speed = Math.hypot(body.sx, body.sy, body.sz);
  if (speed > 14) {
    const scale = 14 / speed;
    body.sx *= scale;
    body.sy *= scale;
    body.sz *= scale;
  }
}

function torque(body: Body, ix: number, iy: number, iz: number, x: number, y: number, z: number) {
  if (body.grabbed) return;
  const rx = x - body.x;
  const ry = y - body.y;
  const rz = z - body.z;
  const invI = 1 / inertiaOf(body);
  body.sx += (ry * iz - rz * iy) * invI;
  body.sy += (rz * ix - rx * iz) * invI;
  body.sz += (rx * iy - ry * ix) * invI;
  capSpin(body);
}

function pointVel(body: Body, x: number, y: number, z: number) {
  const rx = x - body.x;
  const ry = y - body.y;
  const rz = z - body.z;
  return {
    x: body.vx + body.sy * rz - body.sz * ry,
    y: body.vy + body.sz * rx - body.sx * rz,
    z: body.vz + body.sx * ry - body.sy * rx,
  };
}

function lever2(body: Body, x: number, y: number, z: number, tx: number, ty: number, tz: number) {
  const rx = x - body.x;
  const ry = y - body.y;
  const rz = z - body.z;
  const cx = ry * tz - rz * ty;
  const cy = rz * tx - rx * tz;
  const cz = rx * ty - ry * tx;
  return (cx * cx + cy * cy + cz * cz) / inertiaOf(body);
}

/** Friction against a still surface. Cancels skid and turns it into roll. */
function grip(body: Body, nx: number, ny: number, nz: number, x: number, y: number, z: number, load: number) {
  if (body.grabbed) return;
  const vel = pointVel(body, x, y, z);
  let tx = vel.x;
  let ty = vel.y;
  let tz = vel.z;
  const along = tx * nx + ty * ny + tz * nz;
  tx -= along * nx;
  ty -= along * ny;
  tz -= along * nz;
  const vt = Math.hypot(tx, ty, tz);
  if (vt < 1e-4) return;
  const ux = tx / vt;
  const uy = ty / vt;
  const uz = tz / vt;
  const inv = 1 / Math.max(body.mass, 0.05) + lever2(body, x, y, z, ux, uy, uz);
  const jt = Math.min(0.92 * Math.max(load, body.mass * 0.85), vt / inv);
  kick(body, -ux * jt, -uy * jt, -uz * jt, x, y, z);
}

function rub(
  a: Body,
  b: Body,
  nx: number,
  ny: number,
  nz: number,
  x: number,
  y: number,
  z: number,
  load: number,
) {
  const va = pointVel(a, x, y, z);
  const vb = pointVel(b, x, y, z);
  let tx = vb.x - va.x;
  let ty = vb.y - va.y;
  let tz = vb.z - va.z;
  const along = tx * nx + ty * ny + tz * nz;
  tx -= along * nx;
  ty -= along * ny;
  tz -= along * nz;
  const vt = Math.hypot(tx, ty, tz);
  if (vt < 1e-4) return;
  const ux = tx / vt;
  const uy = ty / vt;
  const uz = tz / vt;
  const invA = a.grabbed ? 0 : 1 / Math.max(a.mass, 0.05);
  const invB = b.grabbed ? 0 : 1 / Math.max(b.mass, 0.05);
  const inv =
    invA +
    invB +
    (a.grabbed ? 0 : lever2(a, x, y, z, ux, uy, uz)) +
    (b.grabbed ? 0 : lever2(b, x, y, z, ux, uy, uz));
  if (!(inv > 1e-8)) return;
  const normal = Math.max(load, 0.45 * Math.min(a.mass, b.mass));
  const jt = Math.min(0.84 * normal, vt / inv);
  if (!a.grabbed) kick(a, ux * jt, uy * jt, uz * jt, x, y, z);
  if (!b.grabbed) kick(b, -ux * jt, -uy * jt, -uz * jt, x, y, z);
}

/** World-from-local, turned by a world-space spin, then stored as the GSS Euler angles. */
function integrateSpin(body: Body, dt: number) {
  const speed = Math.hypot(body.sx, body.sy, body.sz);
  if (speed < 0.02) return;
  const ox = body.sx / speed;
  const oy = body.sy / speed;
  const oz = body.sz / speed;
  const th = Math.min(speed * dt, 0.45);
  const c = Math.cos(th);
  const s = Math.sin(th);
  const t = 1 - c;
  const turn = [
    t * ox * ox + c,
    t * ox * oy - s * oz,
    t * ox * oz + s * oy,
    t * ox * oy + s * oz,
    t * oy * oy + c,
    t * oy * oz - s * ox,
    t * ox * oz - s * oy,
    t * oy * oz + s * ox,
    t * oz * oz + c,
  ];
  const turned = mulM(turn, gssWorld(body.rx, body.ry, body.rz));
  const w2l = transpose(turned);
  const sy = clamp(w2l[6], -1, 1);
  const cy = Math.sqrt(Math.max(0, 1 - sy * sy));
  body.ry = Math.asin(sy);
  if (cy > 1e-4) {
    body.rz = Math.atan2(w2l[3], w2l[0]);
    body.rx = Math.atan2(w2l[7], w2l[8]);
  } else {
    body.rx = 0;
    body.rz = Math.atan2(-w2l[1], w2l[4]);
  }
}

function hitOf(body: Body, rel: number, x: number, y: number, z: number, key: string, hits: Hit[], now: number) {
  if (body.thrownUntil <= now || rel < 0.45) return;
  hits.push({
    kind: body.kind,
    radius: body.r * body.scale,
    rel,
    x,
    y,
    z,
    key,
  });
}

function kick(body: Body, ix: number, iy: number, iz: number, x: number, y: number, z: number) {
  const inv = 1 / Math.max(body.mass, 0.05);
  body.vx += ix * inv;
  body.vy += iy * inv;
  body.vz += iz * inv;
  torque(body, ix, iy, iz, x, y, z);
}

function separate(
  a: Body,
  b: Body,
  nx: number,
  ny: number,
  nz: number,
  pen: number,
  x: number,
  y: number,
  z: number,
  hits: Hit[],
  now: number,
) {
  const invA = a.grabbed ? 0 : 1 / Math.max(a.mass, 0.05);
  const invB = b.grabbed ? 0 : 1 / Math.max(b.mass, 0.05);
  const inv = invA + invB;
  if (inv <= 0 || pen <= 0) return;
  if (!a.grabbed) {
    a.x -= nx * pen * (invA / inv);
    a.y -= ny * pen * (invA / inv);
    a.z -= nz * pen * (invA / inv);
  }
  if (!b.grabbed) {
    b.x += nx * pen * (invB / inv);
    b.y += ny * pen * (invB / inv);
    b.z += nz * pen * (invB / inv);
  }
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const rvz = b.vz - a.vz;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  let jn = 0;
  if (vn < 0) {
    const e = Math.min(a.rest, b.rest);
    jn = (-(1 + e) * vn) / inv;
    if (!a.grabbed) kick(a, -nx * jn, -ny * jn, -nz * jn, x, y, z);
    if (!b.grabbed) kick(b, nx * jn, ny * jn, nz * jn, x, y, z);
    const rel = -vn;
    const key = `pair:${a.i}:${b.i}:${Math.round(x * 8)}:${Math.round(y * 8)}`;
    hitOf(a, rel, x, y, z, key, hits, now);
    hitOf(b, rel, x, y, z, key, hits, now);
  }
  rub(a, b, nx, ny, nz, x, y, z, jn);
}

function spherePair(a: Body, b: Body, hits: Hit[], now: number) {
  const ra = a.r * a.scale;
  const rb = b.r * b.scale;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const min = ra + rb;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= min * min || d2 < 1e-8) return;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const nz = dz / d;
  separate(a, b, nx, ny, nz, min - d, a.x + nx * ra, a.y + ny * ra, a.z + nz * ra, hits, now);
}

function platePair(plate: Body, ball: Body, hits: Hit[], now: number) {
  const { R, H } = plateSize(plate);
  const w2l = gssW2L(plate.rx, plate.ry, plate.rz);
  const L = applyM(w2l, ball.x - plate.x, ball.y - plate.y, ball.z - plate.z);
  const br = ball.r * ball.scale;
  const radial = Math.hypot(L.x, L.y);
  let nx = 0;
  let ny = 0;
  let nz: number;
  let dist: number;
  let inside: boolean;
  let cx: number;
  let cy: number;
  let cz: number;
  if (radial < 1e-6) {
    dist = Math.abs(Math.abs(L.z) - H);
    nz = L.z >= 0 ? 1 : -1;
    inside = Math.abs(L.z) < H;
    cx = 0;
    cy = 0;
    cz = nz * H;
  } else if (radial <= R && Math.abs(L.z) <= H) {
    inside = true;
    const toSide = R - radial;
    const toCap = H - Math.abs(L.z);
    if (toCap < toSide) {
      dist = toCap;
      nz = L.z >= 0 ? 1 : -1;
      nx = 0;
      ny = 0;
      cx = L.x;
      cy = L.y;
      cz = nz * H;
    } else {
      dist = toSide;
      nx = L.x / radial;
      ny = L.y / radial;
      nz = 0;
      cx = nx * R;
      cy = ny * R;
      cz = L.z;
    }
  } else {
    const cr = Math.min(R, radial);
    cx = (L.x / radial) * cr;
    cy = (L.y / radial) * cr;
    cz = clamp(L.z, -H, H);
    const qx = L.x - cx;
    const qy = L.y - cy;
    const qz = L.z - cz;
    dist = Math.hypot(qx, qy, qz) || 1;
    nx = qx / dist;
    ny = qy / dist;
    nz = qz / dist;
    inside = false;
  }
  const pen = inside ? br + dist : br - dist;
  if (pen <= 0) return;
  const l2w = transpose(w2l);
  const N = applyM(l2w, nx, ny, nz);
  const C = applyM(l2w, cx, cy, cz);
  separate(plate, ball, N.x, N.y, N.z, pen, plate.x + C.x, plate.y + C.y, plate.z + C.z, hits, now);
}

function pair(a: Body, b: Body, hits: Hit[], now: number) {
  if (a.plate && b.plate) {
    spherePair(a, b, hits, now);
    return;
  }
  if (a.plate) platePair(a, b, hits, now);
  else if (b.plate) platePair(b, a, hits, now);
  else spherePair(a, b, hits, now);
}

const DOOR_LIMIT = 1.7;

function syncDoor(world: World) {
  const fit = measureDoor(world.room);
  if (!world.door) {
    world.door = { angle: 0, angVel: 0, ...fit };
    return;
  }
  world.door.height = fit.height;
  world.door.width = fit.width;
  world.door.hingeX = fit.hingeX;
  world.door.z = fit.z;
  world.door.depth = fit.depth;
}

/** Gravity swings the slab. Level, it shuts and covers the opening. A tilt swings it clear. */
function stepDoor(world: World, gx: number, gz: number, dt: number) {
  syncDoor(world);
  const door = world.door;
  if (world.back?.released) {
    door.angVel = 0;
    door.angle *= Math.exp(-10 * dt);
    if (Math.abs(door.angle) < 0.012) door.angle = 0;
    return;
  }
  const target = clamp(-gx * 0.14 + gz * 0.18, -DOOR_LIMIT, DOOR_LIMIT);
  const alpha = (target - door.angle) * 22 - door.angVel * 5.2;
  door.angVel += alpha * dt;
  if (door.angVel > 5) door.angVel = 5;
  else if (door.angVel < -5) door.angVel = -5;
  door.angle += door.angVel * dt;
  if (door.angle > DOOR_LIMIT) {
    door.angle = DOOR_LIMIT;
    if (door.angVel > 0) door.angVel *= -0.22;
  } else if (door.angle < -DOOR_LIMIT) {
    door.angle = -DOOR_LIMIT;
    if (door.angVel < 0) door.angVel *= -0.22;
  }
}

function pushDoor(body: Body, door: Door, hits: Hit[], now: number) {
  if (body.grabbed || body.hidden) return;
  const theta = door.angle;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const radius = body.plate ? body.r * Math.max(body.scale, 0.2) * 0.85 : body.r * body.scale;
  const qx = body.x - door.hingeX;
  const qy = body.y;
  const qz = body.z - door.z;
  const u = qx * cos - qz * sin;
  const v = qy;
  const uC = clamp(u, 0, door.width);
  const vC = clamp(v, 0, door.height);
  const cx = door.hingeX + uC * cos;
  const cy = vC;
  const cz = door.z - uC * sin;
  const dx = body.x - cx;
  const dy = body.y - cy;
  const dz = body.z - cz;
  const dist = Math.hypot(dx, dy, dz);
  const reach = radius + 0.024;
  if (dist >= reach || dist < 1e-8) return;
  const pen = reach - dist;
  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;
  const rx = cx - door.hingeX;
  const rz = cz - door.z;
  const rel = (body.vx - door.angVel * rz) * nx + body.vy * ny + (body.vz + door.angVel * rx) * nz;
  body.x += nx * pen;
  body.y += ny * pen;
  body.z += nz * pen;
  if (!(rel < 0)) return;
  const doorMass = Math.max(0.35, door.width * door.height * 2.4);
  const inertia = Math.max(1e-4, (doorMass * door.width * door.width) / 3);
  const lever = nx * rz - nz * rx;
  const invMass = 1 / Math.max(body.mass, 0.08);
  const j = (-1.2 * rel) / (invMass + (lever * lever) / inertia);
  body.vx += j * nx * invMass;
  body.vy += j * ny * invMass;
  body.vz += j * nz * invMass;
  torque(body, j * nx * invMass * body.mass, j * ny * invMass * body.mass, j * nz * invMass * body.mass, cx, cy, cz);
  door.angVel -= (j * lever) / inertia;
  if (body.thrownUntil > now && -rel > 0.45) {
    hits.push({
      kind: "felt",
      radius: 0.35,
      rel: -rel,
      x: cx,
      y: cy,
      z: cz,
      key: `door:${body.i}`,
    });
  }
}

/** The far wall has left its frame, so the whole back of the room is a way out. */
function backOpen(wall: BackWall | undefined) {
  return !!wall?.released && wall.angle > 0.02;
}

function backFar(wall: BackWall) {
  return wall.hingeZ - BACK_PASSAGE;
}

/** Gravity takes the released wall out through the back. Heavy, so it drops instead of flicking. */
function stepBack(world: World, dt: number) {
  const fit = measureBack(world.room);
  if (!world.back) world.back = { age: 0, released: false, angle: 0, angVel: 0, ...fit };
  const wall = world.back;
  wall.hingeZ = fit.hingeZ;
  wall.width = fit.width;
  wall.height = fit.height;
  if (!wall.released) {
    wall.age += dt;
    wall.angle = 0;
    wall.angVel = 0;
    if (wall.age < BACK_HOLD) return;
    wall.released = true;
    wall.angVel = 0.38;
  }
  const h = Math.max(wall.height, 0.35);
  const theta = wall.angle;
  const alpha = (8.2 / h) * Math.sin(theta);
  wall.angVel = (wall.angVel + alpha * dt) * Math.exp(-0.72 * dt);
  if (wall.angVel > 2.4) wall.angVel = 2.4;
  else if (wall.angVel < -1.4) wall.angVel = -1.4;
  wall.angle += wall.angVel * dt;
  const limit = Math.PI / 2;
  if (wall.angle > limit) {
    wall.angle = limit;
    wall.angVel = wall.angVel > 0.45 ? -wall.angVel * 0.12 : 0;
  } else if (wall.angle < 0) {
    wall.angle = 0;
    if (wall.angVel < 0) wall.angVel = 0;
  }
}

/** The falling slab shoves whatever it meets. Thrown toys tick the felt; the wall itself stays quiet. */
function pushBack(body: Body, wall: BackWall, hits: Hit[], now: number) {
  if (!wall?.released || wall.angle < 0.015 || body.grabbed || body.hidden) return;
  const radius = body.plate ? body.r * Math.max(body.scale, 0.2) * 0.85 : body.r * body.scale;
  const theta = wall.angle;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const half = wall.width * 0.5;
  const py = body.y;
  const pz = body.z - wall.hingeZ;
  const v = py * cos - pz * sin;
  // Off the hinge, on the room side of the slab: the barrel is not a wall.
  if (v < -0.01) return;
  const xC = clamp(body.x, -half, half);
  const vC = clamp(v, 0, wall.height);
  const cy = vC * cos;
  const cz = wall.hingeZ - vC * sin;
  const dx = body.x - xC;
  const dy = body.y - cy;
  const dz = body.z - cz;
  const dist = Math.hypot(dx, dy, dz);
  const reach = radius + 0.034;
  if (!(dist < reach) || dist < 1e-8) return;
  const pen = Math.min(reach - dist, radius);
  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;
  const wallVy = -vC * sin * wall.angVel;
  const wallVz = -vC * cos * wall.angVel;
  const rel = body.vx * nx + (body.vy - wallVy) * ny + (body.vz - wallVz) * nz;
  body.x += nx * pen;
  body.y += ny * pen;
  body.z += nz * pen;
  if (!(rel < 0)) return;
  const mass = Math.max(8, wall.width * wall.height * 16);
  const inertia = Math.max(0.25, (mass * wall.height * wall.height) / 3);
  const invMass = 1 / Math.max(body.mass, 0.08);
  const j = (-1.05 * rel) / (invMass + (vC * vC) / inertia);
  body.vx += j * nx * invMass;
  body.vy += j * ny * invMass;
  body.vz += j * nz * invMass;
  torque(body, j * nx * invMass * body.mass, j * ny * invMass * body.mass, j * nz * invMass * body.mass, xC, cy, cz);
  wall.angVel += (j * vC) / inertia;
  if (body.thrownUntil > now && -rel > 0.45) {
    hits.push({
      kind: "felt",
      radius: 0.4,
      rel: -rel,
      x: xC,
      y: cy,
      z: cz,
      key: `back:${body.i}`,
    });
  }
}

/** Past the fallen wall, the whole back is a short passage that spills into the camera room. */
function wideBounds(body: Body, world: World, r: number) {
  const wall = world.back;
  if (!backOpen(wall)) return false;
  if (body.z >= wall.hingeZ - Math.min(0.02, r * 0.2)) return false;
  const room = world.room;
  const far = backFar(wall);
  const x0 = -room.halfW + r;
  const x1 = room.halfW - r;
  if (x1 > x0) {
    if (body.x < x0) {
      body.x = x0;
      if (body.vx < 0) body.vx = -body.vx * body.rest;
    } else if (body.x > x1) {
      body.x = x1;
      if (body.vx > 0) body.vx = -body.vx * body.rest;
    }
  }
  const ceil = room.height - r;
  if (body.y > ceil) {
    body.y = ceil;
    if (body.vy > 0) body.vy = -body.vy * body.rest;
  }
  if (body.y < r) {
    const speed = body.vy < 0 ? -body.vy : 0;
    body.y = r;
    if (body.vy < 0) body.vy = -body.vy * body.rest;
    grip(body, 0, 1, 0, body.x, 0, body.z, body.mass * speed * (1 + body.rest));
  }
  if (body.z < far + r && body.vz < -0.18) {
    spill(world, body, { x0: -room.halfW, width: room.halfW * 2, height: room.height });
    return true;
  }
  if (body.z < far + r) {
    body.z = far + r;
    if (body.vz < 0) body.vz = -body.vz * body.rest;
  }
  return true;
}

function inMouth(x: number, y: number, door: Door, inset: number) {
  return x > door.hingeX + inset && x < door.hingeX + door.width - inset && y > inset && y < door.height - inset;
}

function bounds(body: Body, world: World, hits: Hit[], now: number) {
  if (body.plate) {
    plateBounds(body, world, hits, now);
    return;
  }
  const r = body.r * body.scale;
  if (wideBounds(body, world, r)) return;
  const room = world.room;
  const door = world.door;
  const open = backOpen(world.back);
  const bounce = (axis: "x" | "y" | "z", limit: number, sign: number) => {
    const v = axis === "x" ? body.vx : axis === "y" ? body.vy : body.vz;
    const speed = Math.abs(v);
    if (axis === "x") body.x = sign < 0 ? -limit + r : limit - r;
    if (axis === "y") body.y = sign < 0 ? r : room.height - r;
    if (axis === "z") body.z = sign < 0 ? -limit + r : limit - r;
    if (axis === "x") body.vx = -v * body.rest;
    if (axis === "y") body.vy = -v * body.rest;
    if (axis === "z") body.vz = -v * body.rest;
    const jn = body.mass * speed * (1 + body.rest);
    const nx = axis === "x" ? -sign : 0;
    const ny = axis === "y" ? -sign : 0;
    const nz = axis === "z" ? -sign : 0;
    const cx = axis === "x" ? (sign < 0 ? -limit : limit) : body.x;
    const cy = axis === "y" ? (sign < 0 ? 0 : room.height) : body.y;
    const cz = axis === "z" ? (sign < 0 ? -limit : limit) : body.z;
    grip(body, nx, ny, nz, cx, cy, cz, jn);
    if (body.thrownUntil > now && speed > 0.45) {
      hits.push({
        kind: "felt",
        radius: 0.4,
        rel: speed,
        x: body.x,
        y: body.y,
        z: body.z,
        key: `wall:${body.i}:${axis}:${sign}`,
      });
    }
  };
  const mouth = !open && inMouth(body.x, body.y, door, Math.min(r * 0.15, door.width * 0.08));
  const past = body.z < door.z - Math.min(0.02, r * 0.25) && mouth;
  if (past) {
    const far = door.z - doorDepth(door);
    const x0 = door.hingeX + r;
    const x1 = door.hingeX + door.width - r;
    if (x1 > x0) {
      if (body.x < x0) {
        body.x = x0;
        if (body.vx < 0) body.vx = -body.vx * body.rest;
      } else if (body.x > x1) {
        body.x = x1;
        if (body.vx > 0) body.vx = -body.vx * body.rest;
      }
    }
    const ceil = door.height - r;
    if (ceil > r * 0.35 && body.y > ceil) {
      body.y = ceil;
      if (body.vy > 0) body.vy = -body.vy * body.rest;
    }
    if (body.y < r) {
      const speed = body.vy < 0 ? -body.vy : 0;
      body.y = r;
      if (body.vy < 0) body.vy = -body.vy * body.rest;
      grip(body, 0, 1, 0, body.x, 0, body.z, body.mass * speed * (1 + body.rest));
    }
    if (body.z < far + r && body.vz < -0.18) {
      spill(world, body);
      return;
    }
    if (body.z < far + r) {
      body.z = far + r;
      if (body.vz < 0) body.vz = -body.vz * body.rest;
    }
    return;
  }
  if (body.x - r < -room.halfW) bounce("x", room.halfW, -1);
  if (body.x + r > room.halfW) bounce("x", room.halfW, 1);
  if (body.z - r < -room.halfD && !mouth && !open) bounce("z", room.halfD, -1);
  if (body.z + r > room.halfD) bounce("z", room.halfD, 1);
  if (body.y - r < 0) bounce("y", 0, -1);
  if (body.y + r > room.height) bounce("y", room.height, 1);
}

function plateBounds(body: Body, world: World, hits: Hit[], now: number) {
  const room = world.room;
  const door = world.door;
  const open = backOpen(world.back);
  const farWide = open ? backFar(world.back) : 0;
  const { R, H } = plateSize(body);
  const l2w = transpose(gssW2L(body.rx, body.ry, body.rz));
  let worst: { pen: number; nx: number; ny: number; nz: number; x: number; y: number; z: number } | null = null;
  const consider = (pen: number, nx: number, ny: number, nz: number, x: number, y: number, z: number) => {
    if (pen <= 0) return;
    if (!worst || pen > worst.pen) worst = { pen, nx, ny, nz, x, y, z };
  };
  const far = door.z - doorDepth(door);
  const x0 = door.hingeX;
  const x1 = door.hingeX + door.width;
  for (const z of [-H, H]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const p = applyM(l2w, Math.cos(a) * R, Math.sin(a) * R, z);
      const x = body.x + p.x;
      const y = body.y + p.y;
      const zz = body.z + p.z;
      const hole = !open && inMouth(x, y, door, 0.02);
      consider(-y, 0, 1, 0, x, 0, zz);
      if (zz < door.z && hole) {
        consider(x0 - x, 1, 0, 0, x0, y, zz);
        consider(x - x1, -1, 0, 0, x1, y, zz);
        consider(y - door.height, 0, -1, 0, x, door.height, zz);
        consider(far - zz, 0, 0, 1, x, y, far);
      } else if (open && zz < world.back.hingeZ) {
        consider(y - room.height, 0, -1, 0, x, room.height, zz);
        consider(-room.halfW - x, 1, 0, 0, -room.halfW, y, zz);
        consider(x - room.halfW, -1, 0, 0, room.halfW, y, zz);
        consider(farWide - zz, 0, 0, 1, x, y, farWide);
      } else {
        consider(y - room.height, 0, -1, 0, x, room.height, zz);
        consider(-room.halfW - x, 1, 0, 0, -room.halfW, y, zz);
        consider(x - room.halfW, -1, 0, 0, room.halfW, y, zz);
        if (!hole && !open) consider(-room.halfD - zz, 0, 0, 1, x, y, -room.halfD);
        consider(zz - room.halfD, 0, 0, -1, x, y, room.halfD);
      }
    }
  }
  if (!worst) return;
  const hit = worst as { pen: number; nx: number; ny: number; nz: number; x: number; y: number; z: number };
  const leavingDoor = !open && !body.grabbed && body.z < far + 0.04 && body.vz < -0.18 && inMouth(body.x, body.y, door, 0.02);
  const leavingWide = open && !body.grabbed && body.z < farWide + 0.05 && body.vz < -0.18;
  body.x += hit.nx * hit.pen;
  body.y += hit.ny * hit.pen;
  body.z += hit.nz * hit.pen;
  const vn = body.vx * hit.nx + body.vy * hit.ny + body.vz * hit.nz;
  if (vn < 0) {
    const j = -(1 + body.rest) * vn * body.mass;
    kick(body, hit.nx * j, hit.ny * j, hit.nz * j, hit.x, hit.y, hit.z);
    grip(body, hit.nx, hit.ny, hit.nz, hit.x, hit.y, hit.z, Math.abs(j));
    if (body.thrownUntil > now && -vn > 0.45) {
      hits.push({
        kind: "felt",
        radius: 0.4,
        rel: -vn,
        x: hit.x,
        y: hit.y,
        z: hit.z,
        key: `wall:${body.i}:plate`,
      });
    }
  }
  if (leavingDoor) spill(world, body);
  else if (leavingWide) spill(world, body, { x0: -room.halfW, width: room.halfW * 2, height: room.height });
}

export function step(world: World, dt: number): Hit[] {
  const stepDt = Math.min(dt, 0.033);
  const now = performance.now();
  for (const command of takeCommands(6)) {
    if (command.t === "select") {
      const body = targetBody(world, command.id, command.kind);
      if (body) world.selected = body.id;
    } else if (command.t === "act") act(world, command.op, command.id, command.kind);
    else if (command.t === "scene") sceneAct(world, command.op);
  }
  const [gx, gy, gz] = gravity();
  const hits: Hit[] = [];
  for (const body of world.bodies) {
    if (body.hidden || body.grabbed) continue;
    const tuned = tune.get(body.id);
    if (tuned) {
      body.gravity = tuned.gravity;
      body.glow = tuned.glow;
      if (tuned.freezeUntil > body.freezeUntil) body.freezeUntil = tuned.freezeUntil;
    }
    if (now < body.freezeUntil) {
      body.vx = body.vy = body.vz = 0;
      body.sx = body.sy = body.sz = 0;
      continue;
    }
    const g = body.gravity;
    body.vx += gx * g * stepDt;
    body.vy += gy * g * stepDt;
    body.vz += gz * g * stepDt;
    const damp = Math.exp(-0.55 * stepDt);
    body.vx *= damp;
    body.vy *= damp;
    body.vz *= damp;
    const spinDamp = Math.exp(-0.18 * stepDt);
    body.sx *= spinDamp;
    body.sy *= spinDamp;
    body.sz *= spinDamp;
    body.x += body.vx * stepDt;
    body.y += body.vy * stepDt;
    body.z += body.vz * stepDt;
  }
  stepDoor(world, gx, gz, stepDt);
  stepBack(world, stepDt);
  const live = world.bodies.filter((body) => !body.hidden);
  for (let n = 0; n < 6; n++) {
    for (const body of live) {
      bounds(body, world, hits, now);
      if (!body.grabbed && !backOpen(world.back)) pushDoor(body, world.door, hits, now);
      if (!body.grabbed && world.back) pushBack(body, world.back, hits, now);
    }
    for (let a = 0; a < live.length; a++) {
      for (let b = a + 1; b < live.length; b++) {
        const left = live[a];
        const right = live[b];
        if (left && right) pair(left, right, hits, now);
      }
    }
  }
  for (const body of live) {
    if (!body.grabbed) {
      integrateSpin(body, stepDt);
      const lin = Math.hypot(body.vx, body.vy, body.vz);
      const ang = Math.hypot(body.sx, body.sy, body.sz);
      if (lin < 0.05 && ang < 0.45) body.sx = body.sy = body.sz = 0;
      else if (lin < 0.2) {
        const settle = Math.exp(-1.8 * stepDt);
        body.sx *= settle;
        body.sy *= settle;
        body.sz *= settle;
      }
    }
    const speed = Math.hypot(body.vx, body.vy, body.vz);
    const air = body.y > body.r * body.scale + 0.2 ? clamp((speed - 0.15) / 1.6, 0, 1) : 0;
    const glow = body.kind === "neon" ? 0.35 + body.glow : body.glow;
    if (!body.ink) body.color = air > 0.01 || glow > 0.01 ? saturate(body.base, Math.max(air, glow * 0.65)) : body.base;
  }
  if (!world.landed) {
    const solids = world.bodies.filter((body) => !body.shard && !body.spare);
    const ready = solids.every((body) => body.hidden || Math.hypot(body.vx, body.vy, body.vz) < 0.35);
    if (ready) {
      world.stillFor += stepDt;
      if (world.stillFor > 0.6) world.landed = true;
    } else world.stillFor = 0;
  }
  flowLiquid(world, stepDt, gx, gy, gz);
  if (world.escaped?.length) stepOutside(world.escaped, currentSurfaces(), stepDt);
  return hits;
}

export function performAct(world: World, op: Act, id: number, kind?: string | null) {
  act(world, op, id, kind);
}

export function explodeBody(world: World, body: Body) {
  explode(world, body);
}

export function pick(world: World, rox: number, roy: number, roz: number, dx: number, dy: number, dz: number) {
  let best: Body | undefined;
  let bestT = 1e9;
  for (const body of world.bodies) {
    if (body.hidden || body.spare) continue;
    const r = body.r * Math.max(body.scale, 0.15);
    const ox = body.x - rox;
    const oy = body.y - roy;
    const oz = body.z - roz;
    const b = ox * dx + oy * dy + oz * dz;
    const c = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - c;
    if (disc < 0) continue;
    const t = b - Math.sqrt(disc);
    if (t > 0.01 && t < bestT) {
      bestT = t;
      best = body;
    }
  }
  return best;
}
