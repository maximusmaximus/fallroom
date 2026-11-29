import { armSceneGate, liveRadius, lockedSurfaces, observeScene, sceneLocked, sceneOpen, shell, stepOutside } from "@/fidget/outside.ts";

function toy(y = 1.4) {
  return {
    i: 1,
    kind: "bakelite",
    tag: "sphere",
    color: "#ccc",
    r: 0.2,
    scale: 1,
    x: 0.1,
    y,
    z: -1.1,
    vx: 0.4,
    vy: -1,
    vz: -0.3,
    rx: 0,
    ry: 0,
    rz: 0,
    sx: 1,
    sy: 0,
    sz: 0,
    mass: 0.4,
    rest: 0.2,
    waiting: 0,
  };
}

function tableAt(x, top) {
  const hy = top / 2;
  return {
    id: "table",
    kind: "table",
    x,
    y: hy,
    z: -1.4,
    hx: 0.4,
    hy,
    hz: 0.3,
    vx: 0,
    vy: 0,
    vz: 0,
  };
}

function handAt(x) {
  return {
    id: "hand",
    kind: "hand",
    x,
    y: 0.4,
    z: -0.8,
    hx: 0.1,
    hy: 0.1,
    hz: 0.1,
    vx: 0,
    vy: 0,
    vz: 0,
  };
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

armSceneGate(false);
assert(sceneOpen(), "gate defaults open so the room view still simulates");
assert(!sceneLocked(), "gate defaults unlocked");
const free = toy();
const freeY = free.y;
stepOutside([free], shell(), 0.016);
assert(free.y < freeY, "ungated toy still falls");
assert(!free.waiting, "ungated toy is not held");

armSceneGate(true);
assert(!sceneOpen(), "armed camera holds the room shut");
const held = toy();
const heldY = held.y;
stepOutside([held], shell(), 0.016);
assert(held.waiting === 1, "toy waits while the wireframe is open");
assert(held.y === heldY && held.vy === 0 && held.vx === 0, "waiting toy does not fall");

for (let i = 0; i < 12; i++) {
  const far = i % 2 === 0 ? 2.2 : 2.85;
  observeScene([...shell(far), tableAt(-0.3, 0.74), handAt(i * 0.2)]);
}
assert(!sceneLocked(), "a floor that keeps jumping never locks");
stepOutside([held], shell(), 0.016);
assert(held.waiting === 1 && held.y === heldY, "jitter keeps the toy held");

armSceneGate(false);
armSceneGate(true);
const room = [...shell(2.5), tableAt(-0.3, 0.74)];
for (let i = 0; i < 8; i++) {
  observeScene(room.map((surf) => ({ ...surf, x: surf.x + (surf.kind === "hand" ? i : 0) })));
  observeScene([...room.map((surf) => ({ ...surf })), handAt(Math.sin(i) * 0.8)]);
}
assert(sceneLocked(), "a steady floor and table lock even while a hand moves");
const frozen = lockedSurfaces([...shell(2.5), tableAt(0.9, 0.2), handAt(0.4)]);
const lockedTable = frozen.find((surf) => surf.kind === "table");
assert(lockedTable && Math.abs(lockedTable.x + 0.3) < 0.001, "locked table ignores a later jump");
assert(frozen.some((surf) => surf.kind === "hand" && Math.abs(surf.x - 0.4) < 0.001), "hands stay live after the lock");
assert(!frozen.some((surf) => surf.kind === "table" && surf.x > 0.5), "the jumped table is not used");

const drop = toy(0.3);
drop.waiting = 1;
drop.r = 0.2;
drop.x = -0.3;
drop.z = -1.4;
stepOutside([drop], frozen, 0.016);
assert(drop.waiting === 0, "lock releases the toy");
assert(drop.y > 1, `release lifts the toy above the wireframe, y=${drop.y}`);
assert(drop.vy < 0, "released toy is falling");

let landed = false;
for (let i = 0; i < 240; i++) stepOutside([drop], frozen, 0.016);
const rad = liveRadius(drop);
const supports = frozen
  .filter((surf) => surf.kind === "floor" || surf.kind === "table" || surf.kind === "box")
  .map((surf) => surf.y + surf.hy + rad);
const nearest = Math.min(...supports.map((top) => Math.abs(drop.y - top)));
landed = nearest < 0.08 && Math.abs(drop.vy) < 0.35;
assert(landed, `toy should rest on a locked surface, y=${drop.y.toFixed(3)} vy=${drop.vy.toFixed(3)} nearest=${nearest.toFixed(3)}`);

armSceneGate(false);
const again = toy();
const againY = again.y;
stepOutside([again], shell(), 0.016);
assert(sceneOpen() && again.y < againY, "leaving the camera lets escapees simulate again");

console.log("scene gate ok");
