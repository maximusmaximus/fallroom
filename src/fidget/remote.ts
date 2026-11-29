import { KINDS, type Kind } from "@/fidget/pieces";

export const ACTS = [
  "explode",
  "duplicate",
  "glow",
  "grow",
  "shrink",
  "toss",
  "paint",
  "float",
  "heavy",
  "freeze",
] as const;

export const SCENES = ["stir", "burst", "still", "gather", "scatter"] as const;

export type Act = (typeof ACTS)[number];
export type SceneAct = (typeof SCENES)[number];

export type ToySnap = {
  id: number;
  kind: Kind;
  color: string;
  radius: number;
};

export type Tune = {
  gravity: number;
  glow: number;
  freezeUntil: number;
};

type Command =
  | { t: "select"; kind: Kind | null; id: number }
  | { t: "act"; op: Act; kind: Kind | null; id: number }
  | { t: "scene"; op: SceneAct };

export type Wire =
  | { t: "gyro"; roll: number; pitch: number; x?: number; y?: number; z?: number }
  | { t: "select"; kind: Kind | null; id: number }
  | { t: "act"; op: Act; kind: Kind | null; id: number }
  | { t: "scene"; op: SceneAct }
  | { t: "roster"; toys: ToySnap[]; selected: number };

const ACT_SET = new Set<string>(ACTS);
const SCENE_SET = new Set<string>(SCENES);
const KIND_SET = new Set<string>(KINDS);

export const KIND_LABEL: Record<Kind, string> = {
  milk: "Milk glass",
  neon: "Neon jelly",
  chrome: "Chrome sphere",
  amber: "Amber sphere",
  bakelite: "Bakelite cube",
  felt: "Felt cube",
  hammer: "Hammered cube",
  ice: "Ice cube",
  tetra: "Tetrahedron",
  pyramid: "Brass pyramid",
  wedge: "Porcelain wedge",
  celadon: "Celadon cone",
  octa: "Copper octahedron",
  dodeca: "Slate dodecahedron",
  icosa: "Jade icosahedron",
  prism: "Star prism",
  elbow: "Brass elbow pipe",
  scurve: "Copper S-pipe",
  arch: "Chrome arch pipe",
  diamond: "Diamond gem",
  emerald: "Emerald crystal",
  ruby: "Ruby gem",
  amethyst: "Amethyst crystal",
};

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function makeCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let code = "";
  for (const b of bytes) code += ALPHABET[b % ALPHABET.length];
  return code;
}

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 4);
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function isKind(v: unknown): v is Kind {
  return typeof v === "string" && KIND_SET.has(v);
}

export const tune = new Map<number, Tune>();

export function setTune(id: number, patch: Partial<Tune>) {
  const prev = tune.get(id) ?? { gravity: 1, glow: 0, freezeUntil: 0 };
  tune.set(id, { ...prev, ...patch });
}

export function clearTune(id: number) {
  tune.delete(id);
}

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribeRemote(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyRemote() {
  ping();
}

function ping() {
  refreshSnapshot();
  for (const fn of listeners) fn();
}

export const remote = {
  linked: false,
  failed: false,
  roll: 0,
  pitch: 0,
  gx: 0,
  gy: -1,
  gz: 0,
  vector: false,
  gyroAt: 0,
  hasGyro: false,
  selected: -1,
  roster: [] as ToySnap[],
  queue: [] as Command[],
  publish: null as null | ((toys: ToySnap[], selected: number) => void),
};

let snapshot = {
  linked: false,
  failed: false,
  roll: 0,
  pitch: 0,
  hasGyro: false,
  selected: -1,
  roster: [] as ToySnap[],
};

/** Stable getSnapshot for useSyncExternalStore — a new object every call loops in production. */
export function remoteSnapshot() {
  return snapshot;
}

function refreshSnapshot() {
  snapshot = {
    linked: remote.linked,
    failed: remote.failed,
    roll: remote.roll,
    pitch: remote.pitch,
    hasGyro: remote.hasGyro,
    selected: remote.selected,
    roster: remote.roster,
  };
}

export function ingest(data: unknown, role: "host" | "pad") {
  if (!data || typeof data !== "object") return;
  const msg = data as Partial<Wire>;
  if (role === "pad") {
    if (msg.t !== "roster" || !Array.isArray(msg.toys)) return;
    const toys: ToySnap[] = [];
    for (const row of msg.toys) {
      if (!row || typeof row !== "object") continue;
      const toy = row as Partial<ToySnap>;
      if (typeof toy.id !== "number" || !isKind(toy.kind) || typeof toy.color !== "string") continue;
      toys.push({
        id: toy.id,
        kind: toy.kind,
        color: toy.color,
        radius: typeof toy.radius === "number" ? toy.radius : 0.2,
      });
    }
    remote.roster = toys;
    remote.selected = typeof msg.selected === "number" ? msg.selected : -1;
    ping();
    return;
  }
  if (msg.t === "gyro" && typeof msg.roll === "number" && typeof msg.pitch === "number") {
    remote.roll = clamp(msg.roll, -Math.PI, Math.PI);
    remote.pitch = clamp(msg.pitch, -Math.PI, Math.PI);
    if (typeof msg.x === "number" && typeof msg.y === "number" && typeof msg.z === "number") {
      const len = Math.hypot(msg.x, msg.y, msg.z) || 1;
      remote.gx = msg.x / len;
      remote.gy = msg.y / len;
      remote.gz = msg.z / len;
      remote.vector = true;
    } else {
      remote.vector = false;
    }
    remote.gyroAt = performance.now();
    remote.hasGyro = true;
    return;
  }
  if (msg.t === "select") {
    remote.queue.push({
      t: "select",
      kind: isKind(msg.kind) ? msg.kind : null,
      id: typeof msg.id === "number" ? msg.id : -1,
    });
    return;
  }
  if (msg.t === "act" && typeof msg.op === "string" && ACT_SET.has(msg.op)) {
    remote.queue.push({
      t: "act",
      op: msg.op as Act,
      kind: isKind(msg.kind) ? msg.kind : null,
      id: typeof msg.id === "number" ? msg.id : -1,
    });
    return;
  }
  if (msg.t === "scene" && typeof msg.op === "string" && SCENE_SET.has(msg.op)) {
    remote.queue.push({ t: "scene", op: msg.op as SceneAct });
  }
}

export function takeCommands(max = 3): Command[] {
  if (!remote.queue.length) return [];
  return remote.queue.splice(0, max);
}

if (import.meta.env?.DEV && typeof window !== "undefined") {
  (window as unknown as { __fallroom?: typeof remote }).__fallroom = remote;
}
