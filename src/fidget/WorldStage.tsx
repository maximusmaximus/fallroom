import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import * as THREE from "three";
import { bindGlance, glance } from "@/fidget/glance";
import { onSurvey, surveySource, surveyStream } from "@/fidget/survey";
import {
  EYE,
  LIVE_FIT,
  LIVE_FOV,
  currentSurfaces,
  sceneLocked,
  sceneStatus,
  surfacesVersion,
  type Escapee,
  type Surf,
} from "@/fidget/outside";
import { probeImage } from "@/fidget/cameralight";
import { computeOutsideFlick, pickOutside, placeOutside } from "@/fidget/lens";
import { detectDevice } from "@/fidget/quality";
import { createShapeMaterial, sharedGeometry } from "@/fidget/shapes";
import { createWorld, step, stepCameraDrops, type World } from "@/fidget/sim";
import { tilt } from "@/fidget/tilt";

function poseCamera(
  cam: THREE.PerspectiveCamera,
  euler: THREE.Euler,
  q0: THREE.Quaternion,
  q1: THREE.Quaternion,
  zee: THREE.Vector3,
  mode: "camera" | "off",
) {
  const targetFov = (LIVE_FOV * 180) / Math.PI;
  if (Math.abs(cam.fov - targetFov) > 0.01) {
    cam.fov = targetFov;
    cam.updateProjectionMatrix();
  }
  cam.position.set(EYE.x, EYE.y, EYE.z);
  if (mode === "camera" && glance.active) {
    euler.set(glance.beta, glance.alpha, -glance.gamma, "YXZ");
    cam.quaternion.setFromEuler(euler);
    cam.quaternion.multiply(q1);
    cam.quaternion.multiply(q0.setFromAxisAngle(zee, -glance.orient));
  } else if (mode === "camera") {
    euler.set(-0.62 + tilt.smoothPitch * 0.28, 0, -tilt.smoothRoll * 0.32, "YXZ");
    cam.quaternion.setFromEuler(euler);
  } else {
    euler.set(-0.62, 0, 0, "YXZ");
    cam.quaternion.setFromEuler(euler);
  }
}

function shadeMap() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  grad.addColorStop(0, "rgba(18, 12, 8, 0.9)");
  grad.addColorStop(0.38, "rgba(18, 12, 8, 0.42)");
  grad.addColorStop(1, "rgba(18, 12, 8, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function supportUnder(body: Escapee, surfs: Surf[]) {
  const rad = Math.max(0.024, body.r * Math.max(0.22, body.scale) * LIVE_FIT);
  let top = 0;
  let found = false;
  for (const surf of surfs) {
    if (surf.kind === "hand" || surf.kind === "wall") continue;
    const y = surf.y + surf.hy;
    if (y > body.y + 0.02) continue;
    if (Math.abs(body.x - surf.x) > surf.hx + rad * 1.6) continue;
    if (Math.abs(body.z - surf.z) > surf.hz + rad * 1.6) continue;
    if (!found || y > top) {
      top = y;
      found = true;
    }
  }
  return found ? { top, rad } : null;
}

function Catcher({ surf }: { surf: Surf }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const node = ref.current;
    if (!node) return;
    node.position.set(surf.x, surf.y + surf.hy + 0.004, surf.z);
    node.scale.set(Math.max(0.12, surf.hx * 2), Math.max(0.12, surf.hz * 2), 1);
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} receiveShadow renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <shadowMaterial transparent opacity={0.42} />
    </mesh>
  );
}

function GroundShade({ body, surfs, map }: { body: Escapee; surfs: Surf[]; map: THREE.Texture }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const node = ref.current;
    const material = mat.current;
    if (!node || !material) return;
    const hit = supportUnder(body, surfs);
    if (!hit) {
      node.visible = false;
      return;
    }
    const gap = Math.max(0, body.y - hit.rad - hit.top);
    node.visible = gap < 2.2;
    node.position.set(body.x, hit.top + 0.01, body.z);
    const spread = hit.rad * (1.45 + Math.min(1.6, gap) * 1.15);
    node.scale.set(spread * 2.1, spread * 1.7, 1);
    material.opacity = Math.max(0.04, 0.78 * Math.exp(-gap * 2.0));
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial ref={mat} map={map} transparent depthWrite={false} toneMapped={false} color="#140e0a" />
    </mesh>
  );
}

function Fallen({ body, software }: { body: Escapee; software: boolean }) {
  const ref = useRef<THREE.Group>(null);
  // Shared unit-radius geometry from shapes.ts (do not dispose per instance)
  const geom = useMemo(() => sharedGeometry(body.kind, false, software), [body.kind, software]);
  const mat = useMemo(
    () => createShapeMaterial(body.kind, body.color, body.r * LIVE_FIT, false, software),
    [body.kind, body.color, body.r, software],
  );
  useEffect(() => () => mat.dispose(), [mat]);

  useFrame(() => {
    const node = ref.current;
    if (!node) return;
    node.position.set(body.x, body.y, body.z);
    node.rotation.set(body.rx, body.ry, body.rz);
    node.scale.setScalar(body.r * Math.max(0.22, body.scale) * LIVE_FIT);
  });
  return (
    <group ref={ref}>
      <mesh geometry={geom} material={mat} castShadow={!software} receiveShadow={!software} />
    </group>
  );
}

function CameraLight({
  software,
  target,
  videoRef,
}: {
  software: boolean;
  target: THREE.Object3D;
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  const { gl, scene } = useThree();
  const amb = useRef<THREE.AmbientLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const scratch = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 32;
    return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true }) };
  }, []);
  const env = useRef<{
    pmrem: THREE.PMREMGenerator;
    scene: THREE.Scene;
    mesh: THREE.Mesh;
    tex: THREE.VideoTexture | null;
    target: THREE.WebGLRenderTarget | null;
    probeAt: number;
    pmremAt: number;
  } | null>(null);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(6, 28, 18),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide }),
    );
    envScene.add(mesh);
    env.current = { pmrem, scene: envScene, mesh, tex: null, target: null, probeAt: 0, pmremAt: 0 };
    return () => {
      const rig = env.current;
      if (scene.environment && rig?.target && scene.environment === rig.target.texture) scene.environment = null;
      rig?.target?.dispose();
      rig?.tex?.dispose();
      if (rig) {
        rig.mesh.geometry.dispose();
        const mat = rig.mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
      pmrem.dispose();
      envScene.clear();
      env.current = null;
    };
  }, [gl, scene]);

  useFrame(() => {
    const rig = env.current;
    const video = videoRef.current;
    if (!rig || !video || video.readyState < 2 || video.videoWidth < 2) return;
    const now = performance.now();
    if (now - rig.probeAt < 100) return;
    rig.probeAt = now;

    const ctx = scratch.ctx;
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, scratch.canvas.width, scratch.canvas.height);
    let probe;
    try {
      probe = probeImage(ctx.getImageData(0, 0, scratch.canvas.width, scratch.canvas.height).data, scratch.canvas.width, scratch.canvas.height);
    } catch {
      return;
    }
    amb.current?.color.setRGB(probe.ar, probe.ag, probe.ab);
    if (amb.current) amb.current.intensity = 0.12 + probe.lum * 0.95;
    hemi.current?.color.setRGB(probe.kr, probe.kg, probe.kb);
    hemi.current?.groundColor.setRGB(probe.gr, probe.gg, probe.gb);
    if (hemi.current) hemi.current.intensity = 0.2 + probe.lum * 0.75;
    if (sun.current) {
      sun.current.position.set(EYE.x + probe.lx * 4.4, EYE.y + probe.ly * 3.6, EYE.z + probe.lz * 2.4);
      sun.current.color.setRGB(Math.min(1, probe.kr + 0.12), Math.min(1, probe.kg + 0.12), Math.min(1, probe.kb + 0.12));
      sun.current.intensity = 0.32 + probe.lum * 2.6;
      sun.current.target = target;
    }
    scene.environmentIntensity = 0.45 + probe.lum * 1.25;

    if (!rig.tex) {
      const tex = new THREE.VideoTexture(video);
      tex.colorSpace = THREE.SRGBColorSpace;
      rig.tex = tex;
      const material = rig.mesh.material;
      if (material instanceof THREE.MeshBasicMaterial) {
        material.map = tex;
        material.needsUpdate = true;
      }
    }
    if (now - rig.pmremAt < 480) return;
    rig.pmremAt = now;
    try {
      const next = rig.pmrem.fromScene(rig.scene, 0.1);
      if (rig.target) rig.target.dispose();
      rig.target = next;
      scene.environment = next.texture;
    } catch {
      rig.pmremAt = now;
    }
  });

  return (
    <>
      <ambientLight ref={amb} intensity={0.45} />
      <hemisphereLight ref={hemi} args={["#f4f1ea", "#6a6258", 0.4]} />
      <directionalLight
        ref={sun}
        position={[0.6, 3.2, 1.4]}
        intensity={1.2}
        castShadow={!software}
        target={target}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={0.4}
        shadow-camera-far={16}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
      />
    </>
  );
}

/** Drag or flick any item in the camera view across or onto any mapped surface in any direction. */
function Grabber({ world }: { world: World }) {
  const { gl, camera } = useThree();
  const grab = useRef<{
    i: number;
    pointerId: number;
    mode: "hold" | "flick";
    moved: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastZ: number;
    lastT: number;
    u: number;
    v: number;
    du: number;
    dv: number;
    vx: number;
    vy: number;
    vz: number;
  } | null>(null);

  useEffect(() => {
    const canvas = gl.domElement;
    const point = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const u = (event.clientX - rect.left) / Math.max(1, rect.width);
      const v = 1 - (event.clientY - rect.top) / Math.max(1, rect.height);
      const cam = camera as THREE.PerspectiveCamera;
      return { u, v, aspect: cam.aspect || rect.width / Math.max(1, rect.height) };
    };
    const onDown = (event: PointerEvent) => {
      if (grab.current) return;
      const at = point(event);
      const toy = pickOutside(world.escaped ?? [], at.u, at.v, at.aspect);
      if (!toy) return;
      event.preventDefault();
      toy.grabbed = true;
      toy.vx = toy.vy = toy.vz = 0;
      grab.current = {
        i: toy.i,
        pointerId: event.pointerId,
        mode: "hold",
        moved: 0,
        startX: event.clientX,
        startY: event.clientY,
        lastX: toy.x,
        lastY: toy.y,
        lastZ: toy.z,
        lastT: performance.now(),
        u: at.u,
        v: at.v,
        du: 0,
        dv: 0,
        vx: 0,
        vy: 0,
        vz: 0,
      };
    };
    const onMove = (event: PointerEvent) => {
      const state = grab.current;
      if (!state || event.pointerId !== state.pointerId) return;
      state.moved = Math.hypot(event.clientX - state.startX, event.clientY - state.startY);
      if (state.mode === "hold" && state.moved > 14) state.mode = "flick";
      if (state.mode !== "flick") return;
      const toy = (world.escaped ?? []).find((item) => item.i === state.i);
      if (!toy) return;
      const at = point(event);
      const now = performance.now();
      const span = Math.max(0.016, (now - state.lastT) / 1000);
      const du = (at.u - state.u) / span;
      const dv = (at.v - state.v) / span;
      placeOutside(toy, at.u, at.v, at.aspect, currentSurfaces());
      state.vx = (toy.x - state.lastX) / span;
      state.vy = (toy.y - state.lastY) / span;
      state.vz = (toy.z - state.lastZ) / span;
      state.du = du;
      state.dv = dv;
      state.lastX = toy.x;
      state.lastY = toy.y;
      state.lastZ = toy.z;
      state.lastT = now;
      state.u = at.u;
      state.v = at.v;
    };
    const onUp = (event: PointerEvent) => {
      const state = grab.current;
      if (!state || event.pointerId !== state.pointerId) return;
      grab.current = null;
      const toy = (world.escaped ?? []).find((item) => item.i === state.i);
      if (!toy) return;
      toy.grabbed = false;
      if (state.mode !== "flick") return;
      const flick = computeOutsideFlick(state.vx, state.vy, state.vz, state.du, state.dv);
      if (flick.speed > 0.35) {
        toy.vx = flick.vx;
        toy.vy = flick.vy;
        toy.vz = flick.vz;
      }
    };
    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      const state = grab.current;
      if (!state) return;
      const toy = (world.escaped ?? []).find((item) => item.i === state.i);
      if (toy) toy.grabbed = false;
    };
  }, [camera, gl, world]);

  useFrame(() => {
    const state = grab.current;
    if (!state || state.mode !== "flick") return;
    const toy = (world.escaped ?? []).find((item) => item.i === state.i);
    if (!toy) return;
    const cam = camera as THREE.PerspectiveCamera;
    placeOutside(toy, state.u, state.v, cam.aspect || 1, currentSurfaces());
  });
  return null;
}

function LiveScene({
  world,
  mode,
  software,
  videoRef,
  onFps,
  onReady,
}: {
  world: World;
  mode: "camera" | "off";
  software: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  onFps: (fps: number) => void;
  onReady: (ready: boolean) => void;
}) {
  const { camera, gl } = useThree();
  const euler = useMemo(() => new THREE.Euler(), []);
  const q0 = useMemo(() => new THREE.Quaternion(), []);
  const q1 = useMemo(() => new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), []);
  const zee = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  const shade = useMemo(() => shadeMap(), []);
  const sunTarget = useMemo(() => {
    const node = new THREE.Object3D();
    node.position.set(0, 0.2, -1.15);
    return node;
  }, []);
  const [surfs, setSurfList] = useState<Surf[]>(currentSurfaces());
  const surfVerRef = useRef(surfacesVersion());
  const fpsAt = useRef(performance.now());
  const frames = useRef(0);
  const toyCount = useRef(world.escaped.length);
  const ready = useRef(false);
  const [, setToyTick] = useState(0);

  useEffect(() => {
    gl.setClearColor(0x000000, 0);
    gl.shadowMap.enabled = !software;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }, [gl, software]);

  useEffect(() => () => shade?.dispose(), [shade]);

  useFrame((_, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    poseCamera(cam, euler, q0, q1, zee, mode);
    const now = performance.now();
    frames.current += 1;
    if (now - fpsAt.current > 1000) {
      onFps((frames.current * 1000) / (now - fpsAt.current));
      frames.current = 0;
      fpsAt.current = now;
    }
    const ver = surfacesVersion();
    if (ver !== surfVerRef.current) {
      surfVerRef.current = ver;
      setSurfList(currentSurfaces());
    }
    if (mode === "camera") {
      stepCameraDrops(world, cam.aspect || 1, now);
    }
    step(world, Math.min(dt, 0.05));
    if (world.escaped.length !== toyCount.current) {
      toyCount.current = world.escaped.length;
      setToyTick((n) => n + 1);
    }
    const open = sceneLocked();
    if (open !== ready.current) {
      ready.current = open;
      onReady(open);
    }
  });

  const shown = mode === "camera" ? world.escaped : [];
  return (
    <>
      <primitive object={sunTarget} />
      <CameraLight software={software} target={sunTarget} videoRef={videoRef} />
      {surfs
        .filter((surf) => surf.kind === "floor" || surf.kind === "table" || surf.kind === "box")
        .map((surf, index) => (
          <Catcher key={`catch:${surf.kind}:${surf.id}:${index}`} surf={surf} />
        ))}
      {shown.map((body) => (
        <Fallen key={body.i} body={body} software={software} />
      ))}
      {shade
        ? shown.map((body) => <GroundShade key={`shade:${body.i}`} body={body} surfs={surfs} map={shade} />)
        : null}
      <Grabber world={world} />
    </>
  );
}

export function WorldStage({
  width,
  height,
  onFps,
  worldRef,
}: {
  width: number;
  height: number;
  onFps: (fps: number) => void;
  worldRef: MutableRefObject<World | null>;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [mode, setMode] = useState<"camera" | "off">("off");
  const software = useMemo(() => detectDevice().software, []);
  if (!worldRef.current) worldRef.current = createWorld(width, height);
  const world = worldRef.current;
  if (!world.escaped) world.escaped = [];

  useEffect(() => bindGlance(window), []);

  useEffect(() => {
    const debug = import.meta.env.DEV || new URLSearchParams(window.location.search).has("debug");
    if (!debug) return;
    const api = {
      locked: () => sceneLocked(),
      status: () => sceneStatus(),
      out: () =>
        world.escaped.map((body) => ({
          x: +body.x.toFixed(2),
          y: +body.y.toFixed(2),
          z: +body.z.toFixed(2),
          vx: +body.vx.toFixed(2),
          vy: +body.vy.toFixed(2),
          r: +body.r.toFixed(3),
          scale: +body.scale.toFixed(3),
          kind: body.kind,
          waiting: body.waiting ? 1 : 0,
        })),
      surfs: () =>
        currentSurfaces()
          .filter((surf) => surf.kind === "hand" || surf.kind === "box" || surf.kind === "table" || surf.kind === "floor")
          .map((surf) => ({
            kind: surf.kind,
            x: +surf.x.toFixed(2),
            y: +surf.y.toFixed(2),
            z: +surf.z.toFixed(2),
            top: +(surf.y + surf.hy).toFixed(2),
          })),
    };
    (window as unknown as { __fallroom?: typeof api }).__fallroom = api;
    return () => {
      const hooked = window as unknown as { __fallroom?: typeof api };
      if (hooked.__fallroom === api) delete hooked.__fallroom;
    };
  }, [world]);

  useEffect(() => {
    let dead = false;
    const video = videoRef.current;
    const attach = (next: MediaStream | null) => {
      if (dead) return;
      const live = !!next && next.getVideoTracks().some((track) => track.readyState === "live");
      if (!live || !next) {
        setMode("off");
        return;
      }
      if (video) {
        if (video.srcObject !== next) {
          video.srcObject = next;
          video.playsInline = true;
        }
        const reveal = () => {
          if (dead) return;
          if (video.readyState >= 2 && video.videoWidth > 2) setMode("camera");
        };
        void video.play().then(reveal).catch(() => {
          window.setTimeout(() => {
            if (dead) return;
            if (video.readyState >= 2 && video.videoWidth > 2) {
              void video.play().catch(() => {});
              setMode("camera");
              return;
            }
            setMode("off");
          }, 150);
        });
      }
      setMode("camera");
    };
    const follow = () => {
      const live = surveyStream();
      if (live && live.getVideoTracks().some((track) => track.readyState === "live")) attach(live);
      else setMode(surveySource() === "camera" ? "camera" : "off");
    };
    follow();
    const unlisten = onSurvey(follow);
    return () => {
      dead = true;
      unlisten();
      if (video) video.srcObject = null;
    };
  }, []);

  const note =
    mode !== "camera"
      ? "Allow the camera and pan around the room. Objects fall onto surfaces you expose and can be dragged or flicked anywhere."
      : world.escaped.length
        ? "Move the camera to expose new surfaces. Drag or flick any piece onto another surface in any direction."
        : "Pan the camera across floors, desks, or shelves — pieces will drop onto newly mapped surfaces.";

  return (
    <div className="fallroom-live">
      <video ref={videoRef} className="fallroom-live-video" playsInline muted autoPlay style={{ opacity: mode === "camera" ? 1 : 0 }} />
      <Canvas
        className="fallroom-canvas"
        dpr={software ? 0.6 : [1, 1.25]}
        shadows={software ? false : "soft"}
        gl={{ antialias: !software, alpha: true, powerPreference: "high-performance" }}
        camera={{ fov: (LIVE_FOV * 180) / Math.PI, near: 0.05, far: 40, position: [EYE.x, EYE.y, EYE.z] }}
      >
        <LiveScene world={world} mode={mode} software={software} videoRef={videoRef} onFps={onFps} onReady={() => {}} />
      </Canvas>
      <p className="fallroom-live-note">{note}</p>
    </div>
  );
}
