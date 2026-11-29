import { mount, type EmbeddedScene } from "gss-lang";
import { useEffect, useRef, type MutableRefObject } from "react";
import { audio } from "@/fidget/audio";
import { buildSheet, listed, sheetKey } from "@/fidget/sheet";
import { HOLD_MS, place, ray } from "@/fidget/look";
import {
  bodyById,
  createWorld,
  explodeBody,
  parkCrowd,
  pick,
  roomFor,
  step,
  type World,
} from "@/fidget/sim";
import { remote } from "@/fidget/remote";
import { detectDevice } from "@/fidget/quality";
import { tilt } from "@/fidget/tilt";

type Grab = {
  id: number;
  pointerId: number;
  mode: "hold" | "flick";
  from: number;
  moved: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  lastT: number;
  vx: number;
  vy: number;
  vz: number;
};

function push(scene: EmbeddedScene, world: World, dark: boolean) {
  const room = world.room;
  scene.setProperty("--hw", room.halfW);
  scene.setProperty("--hh", room.height);
  scene.setProperty("--hd", room.halfD);
  scene.setProperty("--sun", dark ? 0.42 : 1.15);
  scene.setProperty("--fa", dark ? "#14141a" : "#f7f4ee");
  scene.setProperty("--fb", dark ? "#050506" : "#b7aea0");
  scene.setProperty("--wa", dark ? "#1a1a20" : "#f3efe8");
  scene.setProperty("--wb", dark ? "#0c0c10" : "#cfc6b8");
  for (const body of world.bodies) {
    if (!listed(body)) continue;
    const i = body.i;
    scene.setProperty(`--x${i}`, body.x);
    scene.setProperty(`--y${i}`, body.y);
    scene.setProperty(`--z${i}`, body.z);
    scene.setProperty(`--s${i}`, body.scale);
    scene.setProperty(`--rx${i}`, `${((body.rx * 180) / Math.PI).toFixed(2)}deg`);
    scene.setProperty(`--ry${i}`, `${((body.ry * 180) / Math.PI).toFixed(2)}deg`);
    scene.setProperty(`--rz${i}`, `${((body.rz * 180) / Math.PI).toFixed(2)}deg`);
    if (!body.ink) scene.setProperty(`--c${i}`, body.color);
  }
}

export function Stage({
  dark,
  width,
  height,
  onLanded,
  onFps,
  worldRef,
  onMenu,
}: {
  dark: boolean;
  width: number;
  height: number;
  onLanded: () => void;
  onFps: (fps: number) => void;
  worldRef: MutableRefObject<World | null>;
  onMenu?: (id: number, x: number, y: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef(worldRef);
  slotRef.current = worldRef;
  const darkRef = useRef(dark);
  const sizeRef = useRef({ width, height });
  const landedRef = useRef(onLanded);
  const fpsRef = useRef(onFps);
  const menuRef = useRef(onMenu);
  darkRef.current = dark;
  sizeRef.current = { width, height };
  landedRef.current = onLanded;
  fpsRef.current = onFps;
  menuRef.current = onMenu;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    host.replaceChildren(canvas);
    const slot = slotRef.current;
    const count = slot.current?.bodies.filter((body) => !body.shard && !body.spare).length ?? 0;
    if (!slot.current || count < 40) slot.current = createWorld(sizeRef.current.width, sizeRef.current.height);
    const world = slot.current;
    parkCrowd(world);
    const density = detectDevice().software ? 0.25 : 1;
    let view: EmbeddedScene;
    let key = sheetKey(world.bodies);
    canvas.dataset.rebuilds = "0";
    try {
      view = mount(canvas, buildSheet(world.room, world.bodies, density), { controls: false });
    } catch (error) {
      canvas.dataset.gssError = error instanceof Error ? error.message : "GSS failed";
      return () => canvas.remove();
    }
    push(view, world, darkRef.current);
    const api = {
      explode() {
        const body = world.bodies.find((item) => !item.hidden && !item.shard && !item.spare);
        if (!body) return "";
        explodeBody(world, body);
        return body.kind;
      },
      liquid() {
        return { ...world.liquid };
      },
    };
    (window as unknown as { __fallroom?: typeof api }).__fallroom = api;

    const grab = { current: null as Grab | null };
    let last = performance.now();
    let frames = 0;
    let fpsAt = last;
    let told = false;
    let rosterAt = 0;
    let stop = false;

    const frame = (now: number) => {
      if (stop) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      world.room = roomFor(sizeRef.current.width, sizeRef.current.height);
      const holding = grab.current;
      if (holding && holding.mode === "hold") {
        const body = bodyById(world, holding.id);
        if (body && !body.hidden) {
          const k = Math.min(1, (now - holding.from) / HOLD_MS);
          const s = k * k * (3 - 2 * k);
          body.scale = 1 + 0.2 * s;
          body.vx = body.vy = body.vz = 0;
          if (k >= 1) {
            explodeBody(world, body);
            grab.current = null;
          }
        }
      }
      const hits = step(world, dt);
      for (const hit of hits) {
        audio.hit(hit.kind, hit.radius, hit.rel, { x: hit.x, y: hit.y, z: hit.z }, hit.key);
      }
      if (holding?.mode === "flick") {
        const body = bodyById(world, holding.id);
        if (body) place(body, holding.lastX, holding.lastY, holding.lastZ, world.room);
      }
      try {
        const next = sheetKey(world.bodies);
        if (next !== key) {
          view.update(buildSheet(world.room, world.bodies, density));
          key = next;
          canvas.dataset.rebuilds = String(Number(canvas.dataset.rebuilds ?? "0") + 1);
        }
        push(view, world, darkRef.current);
      } catch (error) {
        canvas.dataset.gssError = error instanceof Error ? error.message : "GSS failed";
      }
      if (!told && world.landed) {
        told = true;
        landedRef.current();
      }
      frames += 1;
      if (now - fpsAt > 1000) {
        fpsRef.current((frames * 1000) / (now - fpsAt));
        frames = 0;
        fpsAt = now;
      }
      if (now - rosterAt > 400 && remote.publish) {
        rosterAt = now;
        remote.publish(
          world.bodies
            .filter((body) => !body.hidden && !body.shard)
            .map((body) => ({ id: body.id, kind: body.kind, color: body.color, radius: body.r })),
          world.selected,
        );
      }
      requestAnimationFrame(frame);
    };
    const raf = requestAnimationFrame(frame);

    const onDown = (event: PointerEvent) => {
      if (grab.current) return;
      audio.unlock();
      const sight = ray(canvas, event.clientX, event.clientY, world);
      const body = pick(world, sight.ro.x, sight.ro.y, sight.ro.z, sight.dx, sight.dy, sight.dz);
      if (!body) return;
      event.preventDefault();
      world.selected = body.id;
      body.grabbed = true;
      body.vx = body.vy = body.vz = 0;
      grab.current = {
        id: body.id,
        pointerId: event.pointerId,
        mode: "hold",
        from: performance.now(),
        moved: 0,
        startX: event.clientX,
        startY: event.clientY,
        lastX: body.x,
        lastY: body.y,
        lastZ: body.z,
        lastT: performance.now(),
        vx: 0,
        vy: 0,
        vz: 0,
      };
    };

    const onMove = (event: PointerEvent) => {
      const state = grab.current;
      if (!state || event.pointerId !== state.pointerId) return;
      const body = bodyById(world, state.id);
      if (!body) return;
      state.moved = Math.hypot(event.clientX - state.startX, event.clientY - state.startY);
      if (state.mode === "hold" && state.moved > 26) {
        state.mode = "flick";
        body.scale = 1;
      }
      if (state.mode !== "flick") return;
      const sight = ray(canvas, event.clientX, event.clientY, world);
      const planeN = sight.forward;
      const denom = sight.dx * planeN.x + sight.dy * planeN.y + sight.dz * planeN.z;
      if (Math.abs(denom) < 1e-5) return;
      const t =
        ((body.x - sight.ro.x) * planeN.x + (body.y - sight.ro.y) * planeN.y + (body.z - sight.ro.z) * planeN.z) /
        denom;
      if (t < 0) return;
      const x = sight.ro.x + sight.dx * t;
      const y = sight.ro.y + sight.dy * t;
      const z = sight.ro.z + sight.dz * t;
      const now = performance.now();
      const span = Math.max(0.016, (now - state.lastT) / 1000);
      state.vx = (x - state.lastX) / span;
      state.vy = (y - state.lastY) / span;
      state.vz = (z - state.lastZ) / span;
      state.lastX = x;
      state.lastY = y;
      state.lastZ = z;
      state.lastT = now;
      place(body, x, y, z, world.room);
    };

    const onUp = (event: PointerEvent) => {
      const state = grab.current;
      if (!state || event.pointerId !== state.pointerId) return;
      grab.current = null;
      const body = bodyById(world, state.id);
      if (!body || body.hidden) return;
      body.grabbed = false;
      if (state.mode === "flick") {
        const speed = Math.hypot(state.vx, state.vy, state.vz);
        if (speed > 0.4) {
          const scale = Math.min(speed, 14) / speed;
          body.vx = state.vx * scale;
          body.vy = state.vy * scale;
          body.vz = state.vz * scale;
        }
        body.thrownUntil = performance.now() + 5000;
        audio.armThrow(body.id);
        body.scale = 1;
        body.opacity = 1;
        return;
      }
      const k = Math.min(1, (performance.now() - state.from) / HOLD_MS);
      if (k <= 0.15 && state.moved < 14) menuRef.current?.(body.id, event.clientX, event.clientY);
      else if (k > 0.15) {
        body.scale = 1;
        body.opacity = 1;
      }
    };

    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      tilt.freeze = false;
      const hooked = window as unknown as { __fallroom?: unknown };
      if (hooked.__fallroom) delete hooked.__fallroom;
      view.destroy();
      canvas.remove();
    };
  }, []);

  return <div ref={hostRef} className="fallroom-canvas" />;
}
