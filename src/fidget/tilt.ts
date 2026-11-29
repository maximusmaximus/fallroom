/** Smoothed view + gravity. Device motion wins, including upside down. */
export const tilt = {
  roll: 0,
  pitch: 0,
  smoothRoll: 0,
  smoothPitch: 0,
  gx: 0,
  gy: -1,
  gz: 0,
  hasGravity: false,
  device: false,
  freeze: false,
};

const MAX_ROLL = Math.PI;
const MAX_PITCH = Math.PI;

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

let motionAt = 0;

function setGravity(x: number, y: number, z: number) {
  const len = Math.hypot(x, y, z);
  if (len < 0.2) return;
  tilt.device = true;
  tilt.hasGravity = true;
  tilt.gx = x / len;
  tilt.gy = y / len;
  tilt.gz = z / len;
  tilt.roll = clamp(Math.asin(clamp(tilt.gx, -1, 1)), -MAX_ROLL, MAX_ROLL);
  tilt.pitch = clamp(Math.asin(clamp(tilt.gz, -1, 1)), -MAX_PITCH, MAX_PITCH);
}

export function bindTilt(target: Window) {
  const onMove = (e: PointerEvent) => {
    if (tilt.device || e.pointerType === "touch") return;
    const nx = (e.clientX / Math.max(target.innerWidth, 1)) * 2 - 1;
    const ny = (e.clientY / Math.max(target.innerHeight, 1)) * 2 - 1;
    tilt.roll = clamp(nx * 0.95, -1.05, 1.05);
    tilt.pitch = clamp(ny * 0.78, -1.05, 1.05);
    tilt.hasGravity = false;
  };

  const onMotion = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null || g.z == null) return;
    const len = Math.hypot(g.x, g.y, g.z);
    if (len < 4 || len > 24) return;
    motionAt = performance.now();
    setGravity(-g.x, -g.y, -g.z);
  };

  const onDevice = (e: DeviceOrientationEvent) => {
    if (performance.now() - motionAt < 400) return;
    if (e.beta == null || e.gamma == null) return;
    const beta = (e.beta * Math.PI) / 180;
    const gamma = (e.gamma * Math.PI) / 180;
    const x = Math.sin(gamma);
    const y = -Math.cos(gamma) * Math.sin(beta);
    const z = -Math.cos(gamma) * Math.cos(beta);
    setGravity(x, y, z);
  };

  target.addEventListener("pointermove", onMove, { passive: true });
  target.addEventListener("devicemotion", onMotion);
  target.addEventListener("deviceorientation", onDevice);
  return () => {
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("devicemotion", onMotion);
    target.removeEventListener("deviceorientation", onDevice);
  };
}

export async function requestMotion(): Promise<boolean> {
  const ask = async (Ctor: { requestPermission?: () => Promise<PermissionState | string> } | undefined) => {
    if (!Ctor || typeof Ctor.requestPermission !== "function") return true;
    try {
      const result = await Ctor.requestPermission();
      return result === "granted";
    } catch {
      return false;
    }
  };
  const orient = await ask(DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> });
  const motion = await ask(
    (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent,
  );
  return orient || motion;
}

export function motionNeedsGesture(): boolean {
  const DOE = DeviceOrientationEvent as unknown as { requestPermission?: unknown };
  return typeof DOE.requestPermission === "function";
}
