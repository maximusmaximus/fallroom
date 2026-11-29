import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { audio } from "@/fidget/audio";
import { probeImage, shadeToy } from "@/fidget/cameralight";
import { projectLens, pickOutside, placeOutside } from "@/fidget/lens";
import { stepPendant, bouncePendant } from "@/fidget/lamp";
import { DIST, HOLD_MS, PITCH, place, ray } from "@/fidget/look";
import { PIECE, type Kind } from "@/fidget/pieces";
import { detectDevice } from "@/fidget/quality";
import { remote } from "@/fidget/remote";
import {
  bodyById,
  createWorld,
  explodeBody,
  gssWorld,
  pick,
  releaseCrowd,
  roomFor,
  step,
  gravityNow,
  hitPicture,
  cameraAspect,
  portalFrame,
  type Body,
  type World,
} from "@/fidget/sim";
import { currentSurfaces, liveRadius, sceneLocked, sceneStatus } from "@/fidget/outside";
import { tilt } from "@/fidget/tilt";

type Grab = {
  id: number;
  where: "room" | "out";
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
  u: number;
  v: number;
  vx: number;
  vy: number;
  vz: number;
};

type Finish =
  | { family: "matte"; rough: number }
  | { family: "metal"; rough: number; tint: string | null }
  | { family: "glass"; ior: number; rough: number; tint: string | null }
  | { family: "jelly"; rough: number };

function finishOf(material: string): Finish {
  if (material === "ice") return { family: "glass", ior: 1.31, rough: 0.22, tint: "#cfeaff" };
  if (material === "chrome") return { family: "metal", rough: 0.05, tint: "#f2f6f8" };
  if (material === "gold") return { family: "metal", rough: 0.2, tint: "#d4af37" };
  if (material.startsWith("jelly")) {
    const density = Number(material.match(/[\d.]+/)?.[0] ?? 0.3);
    return { family: "jelly", rough: 0.08 + density * 0.15 };
  }
  if (material.startsWith("metal")) {
    const rough = Number(material.match(/[\d.]+/)?.[0] ?? 0.3);
    return { family: "metal", rough, tint: null };
  }
  if (material.startsWith("glass")) {
    const tint = material.match(/#[0-9a-fA-F]{6}/)?.[0] ?? null;
    const nums = [...material.matchAll(/(\d+\.?\d*)/g)].map((hit) => Number(hit[1]));
    const ior = nums.find((n) => n >= 1 && n <= 3) ?? 1.5;
    const named = material.match(/(?:frosted|wavy|hammered|blurred)\s+([\d.]+)/);
    const rough = named ? Number(named[1]) : (nums.find((n) => n < 1) ?? 0);
    return { family: "glass", ior, rough: Math.min(0.8, rough), tint };
  }
  return { family: "matte", rough: 0.86 };
}

function starGeometry(radius: number) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = (i % 2 === 0 ? 1 : 0.42) * radius;
    const x = Math.cos(a) * rad;
    const y = -Math.sin(a) * rad;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const depth = radius * 0.32;
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

function geometryFor(body: Body, software: boolean) {
  const r = body.r;
  const seg = software ? 12 : 28;
  if (body.shard) return new THREE.SphereGeometry(r, seg, seg);
  switch (body.kind as Kind) {
    case "bakelite":
    case "felt":
    case "hammer":
      return new THREE.BoxGeometry(r * 1.55, r * 1.55, r * 1.55);
    case "brass":
    case "copper":
    case "porcelain":
      return new THREE.CylinderGeometry(r * 0.72, r * 0.72, r * 1.7, seg);
    case "celadon":
      return new THREE.ConeGeometry(r, r * 1.7, seg);
    case "rubber":
      return new THREE.CapsuleGeometry(r * 0.45, r * 1.2, software ? 4 : 8, seg);
    case "flare":
      return new THREE.TorusGeometry(r * 0.85, r * 0.28, software ? 8 : 16, software ? 16 : 32);
    case "prism":
      return starGeometry(r);
    case "aureole":
      return new THREE.TorusGeometry(r * 0.81, r * 0.19, software ? 8 : 12, software ? 16 : 28);
    case "arc":
      return new THREE.TorusGeometry(r * 0.8, r * 0.12, software ? 6 : 10, software ? 12 : 20, Math.PI);
    default:
      return new THREE.SphereGeometry(r, seg, seg);
  }
}

function materialFor(body: Body, software: boolean) {
  const piece = PIECE[body.kind];
  const spectral = !body.shard && !!body.ink;
  const finish = finishOf(body.shard ? "matte()" : piece.material);
  const color = new THREE.Color(spectral ? "#f4f7ff" : body.color);
  if (body.shard) {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.28,
      metalness: 0,
      transparent: true,
      opacity: 0.22,
      transmission: software ? 0 : 0.55,
      thickness: body.r,
      depthWrite: false,
    });
  }
  if (finish.family === "glass") {
    const shown = spectral ? new THREE.Color("#f4f7ff") : color;
    return new THREE.MeshPhysicalMaterial({
      color: shown,
      roughness: Math.max(0.02, finish.rough),
      metalness: 0,
      transmission: software ? 0 : 0.72,
      thickness: Math.max(0.05, body.r * 1.4),
      ior: finish.ior,
      transparent: software || spectral,
      opacity: software ? 0.72 : 1,
      depthWrite: true,
      iridescence: spectral ? 1 : 0,
      iridescenceIOR: 1.4,
      attenuationColor: shown,
      attenuationDistance: Math.max(0.15, body.r * 2.2),
      envMapIntensity: 1.15,
    });
  }
  if (finish.family === "jelly") {
    return new THREE.MeshPhysicalMaterial({
      color,
      emissive: color.clone(),
      emissiveIntensity: body.kind === "flare" ? 0.55 : 0.28,
      roughness: finish.rough,
      metalness: 0,
      transmission: software ? 0 : 0.92,
      thickness: Math.max(0.04, body.r),
      ior: 1.2,
      transparent: true,
      opacity: software ? 0.72 : 0.9,
      depthWrite: true,
    });
  }
  if (finish.family === "metal") {
    const tint = finish.tint ? new THREE.Color(finish.tint) : color;
    return new THREE.MeshPhysicalMaterial({
      color: spectral ? new THREE.Color("#ffffff") : tint,
      roughness: finish.rough,
      metalness: 1,
      iridescence: spectral ? 1 : 0,
      iridescenceIOR: 1.7,
      envMapIntensity: 1.25,
    });
  }
  return new THREE.MeshStandardMaterial({
    color,
    roughness: finish.rough,
    metalness: 0,
  });
}

const PAPER = Math.floor(Math.random() * 7);
const PAPER_HUE = Math.random() * 360;

function paperRng() {
  let a = (Math.floor(PAPER_HUE * 997) ^ (PAPER * 0x9e3779b1)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paintTone(h: number, s: number, l: number, dark: boolean) {
  const light = dark ? Math.max(4, l * 0.22) : l;
  const sat = dark ? s * 0.4 : s;
  return `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(sat)}% ${Math.round(light)}%)`;
}

function wallTexture(dark: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  const rand = paperRng();
  const hue = PAPER_HUE;
  if (!ctx) return tex;
  const base = paintTone(hue, 28, 84, dark);
  const ink = paintTone(hue + 24, 55, 34, dark);
  const wash = paintTone(hue - 16, 42, 58, dark);
  const line = paintTone(hue + 48, 62, 26, dark);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  if (PAPER === 0) {
    for (let x = 0; x < 256; x += 28) {
      ctx.fillStyle = x % 56 === 0 ? ink : wash;
      ctx.fillRect(x, 0, 14, 256);
      ctx.fillStyle = line;
      ctx.fillRect(x + 13, 0, 2, 256);
    }
  } else if (PAPER === 1) {
    ctx.fillStyle = wash;
    for (let y = -32; y < 288; y += 48) {
      for (let x = -32; x < 288; x += 48) {
        ctx.save();
        ctx.translate(x + ((y / 48) % 2) * 24, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-14, -14, 28, 28);
        ctx.strokeStyle = line;
        ctx.strokeRect(-14, -14, 28, 28);
        ctx.restore();
      }
    }
  } else if (PAPER === 2) {
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = rand() > 0.5 ? ink : line;
      ctx.globalAlpha = 0.35 + rand() * 0.5;
      ctx.beginPath();
      ctx.arc(rand() * 256, rand() * 256, 1 + rand() * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (PAPER === 3) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    for (let y = 0; y < 256; y += 18) {
      const flip = (y / 18) % 2 === 0;
      for (let x = -20; x < 276; x += 22) {
        ctx.beginPath();
        ctx.moveTo(x, y + (flip ? 16 : 0));
        ctx.lineTo(x + 18, y + (flip ? 0 : 16));
        ctx.stroke();
      }
    }
  } else if (PAPER === 4) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    for (let band = 0; band < 8; band++) {
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 8) {
        const y = band * 32 + 16 + Math.sin(x * 0.08 + band) * 8;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (PAPER === 5) {
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = line;
    ctx.lineWidth = 4;
    for (let y = 0; y <= 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    for (let x = 0; x <= 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = wash;
    for (let i = 0; i < 18; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 10 + rand() * 22;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, ink);
      g.addColorStop(1, base);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return tex;
}

function WallPaint({ map, floor }: { map: THREE.Texture; floor?: boolean }) {
  return (
    <meshPhysicalMaterial
      map={map}
      color={floor ? "#d5c8b6" : "#ffffff"}
      roughness={floor ? 0.7 : 0.46}
      metalness={0.03}
      clearcoat={floor ? 0.12 : 0.46}
      clearcoatRoughness={0.26}
      iridescence={floor ? 0.16 : 0.66}
      iridescenceIOR={1.9}
      iridescenceThicknessRange={floor ? [90, 220] : [160, 560]}
      sheen={floor ? 0.08 : 0.62}
      sheenRoughness={0.38}
      sheenColor={floor ? "#e6d3b4" : "#ffe7bf"}
      envMapIntensity={floor ? 0.3 : 0.85}
    />
  );
}

function Studio({ software }: { software: boolean }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    if (software) return;
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    return () => {
      target.dispose();
      room.clear();
      pmrem.dispose();
      if (scene.environment === target.texture) scene.environment = null;
    };
  }, [gl, scene, software]);
  return null;
}

function Rig({ world }: { world: World }) {
  const { camera } = useThree();
  useFrame(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const y = world.room.height * 0.46;
    cam.fov = 37;
    cam.position.set(0, y + DIST * Math.sin(PITCH), DIST * Math.cos(PITCH));
    cam.near = 0.05;
    cam.far = 48;
    cam.lookAt(0, y, 0);
    cam.updateProjectionMatrix();
  });
  return null;
}

function RoomMesh({ world, dark }: { world: World; dark: boolean }) {
  const tex = useMemo(() => wallTexture(dark), [dark]);
  const floor = useRef<THREE.Mesh>(null);
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame(() => {
    const w = world.room.halfW * 2;
    const d = world.room.halfD * 2;
    const h = world.room.height;
    const halfW = world.room.halfW;
    floor.current?.scale.set(w, 0.08, d);
    floor.current?.position.set(0, -0.04, 0);
    left.current?.scale.set(0.06, h, d);
    left.current?.position.set(-halfW - 0.03, h / 2, 0);
    right.current?.scale.set(0.06, h, d);
    right.current?.position.set(halfW + 0.03, h / 2, 0);
  });
  return (
    <>
      <mesh ref={floor} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} floor />
      </mesh>
      <mesh ref={left} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} />
      </mesh>
      <mesh ref={right} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} />
      </mesh>
    </>
  );
}

function Passage({ world, dark }: { world: World; dark: boolean }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(48 * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(48 * 3), 3));
    return g;
  }, []);
  const mesh = useRef<THREE.Mesh>(null);
  useEffect(() => () => geo.dispose(), [geo]);
  const darkRef = useRef(dark);
  darkRef.current = dark;
  useFrame(() => {
    if (mesh.current) mesh.current.visible = false;
  });
  return (
    <mesh ref={mesh} geometry={geo} renderOrder={1}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

function Door({ world }: { world: World }) {
  const frame = useRef<THREE.Group>(null);
  const pivot = useRef<THREE.Group>(null);
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  const top = useRef<THREE.Mesh>(null);
  const bottom = useRef<THREE.Mesh>(null);
  const knob = useRef<THREE.Mesh>(null);
  const slab = useRef<THREE.Mesh>(null);
  const hingeA = useRef<THREE.Mesh>(null);
  const hingeB = useRef<THREE.Mesh>(null);
  const hingeC = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const door = world.door;
    if (!door) return;
    const zWall = -world.room.halfD - 0.03;
    const originZ = door.z - zWall;
    frame.current?.position.set(door.hingeX, 0, originZ);
    if (pivot.current) {
      pivot.current.position.set(door.hingeX, 0, originZ);
      pivot.current.rotation.y = door.angle;
    }
    const t = Math.max(0.05, Math.min(door.width, door.height) * 0.16);
    left.current?.scale.set(t, door.height, 1);
    left.current?.position.set(t * 0.5, door.height * 0.5, 0.04);
    right.current?.scale.set(t, door.height, 1);
    right.current?.position.set(door.width - t * 0.5, door.height * 0.5, 0.04);
    top.current?.scale.set(Math.max(0.02, door.width - t * 2), t, 1);
    top.current?.position.set(door.width * 0.5, door.height - t * 0.5, 0.04);
    bottom.current?.scale.set(Math.max(0.02, door.width - t * 2), t, 1);
    bottom.current?.position.set(door.width * 0.5, t * 0.5, 0.04);
    if (slab.current) {
      const innerW = Math.max(0.04, door.width - t * 2);
      const innerH = Math.max(0.04, door.height - t * 2);
      slab.current.scale.set(innerW, innerH, 1);
      slab.current.position.set(door.width * 0.5, door.height * 0.5, 0.045);
    }
    if (knob.current) knob.current.position.set(door.width - t * 0.55, door.height * 0.46, 0.04);
    const knuckles = [hingeA.current, hingeB.current, hingeC.current];
    const spots = [0.16, 0.5, 0.84];
    for (let i = 0; i < knuckles.length; i++) {
      const knuckle = knuckles[i];
      if (!knuckle) continue;
      knuckle.position.set(0, door.height * spots[i], 0.02);
      knuckle.scale.set(1.35, Math.max(0.09, door.height * 0.11), 1.35);
    }
  });
  const panelColor = "#8d5a32";
  const metal = "#e0b15a";
  return (
    <>
      <group ref={frame}>
        {[left, right, top, bottom].map((ref, i) => (
          <mesh key={i} ref={ref} castShadow receiveShadow>
            <boxGeometry args={[1, 1, 0.08]} />
            <meshStandardMaterial color={panelColor} roughness={0.72} metalness={0} />
          </mesh>
        ))}
        {[hingeA, hingeB, hingeC].map((ref, i) => (
          <mesh key={i} ref={ref} castShadow>
            <cylinderGeometry args={[0.02, 0.02, 1, 8]} />
            <meshStandardMaterial color={metal} roughness={0.4} metalness={0.62} />
          </mesh>
        ))}
      </group>
      <group ref={pivot}>
        <mesh ref={slab} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 0.07]} />
          <meshStandardMaterial color="#6b4228" roughness={0.78} metalness={0} />
        </mesh>
        <mesh ref={knob} castShadow>
          <sphereGeometry args={[0.028, 12, 10]} />
          <meshStandardMaterial color={metal} roughness={0.38} metalness={0.55} />
        </mesh>
      </group>
    </>
  );
}

function BackBoards({ world, dark }: { world: World; dark: boolean }) {
  const tex = useMemo(() => wallTexture(dark), [dark]);
  const backL = useRef<THREE.Mesh>(null);
  const backR = useRef<THREE.Mesh>(null);
  const backT = useRef<THREE.Mesh>(null);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame(() => {
    const h = world.room.height;
    const halfW = world.room.halfW;
    const door = world.door;
    const lip = 0.014;
    const x0 = door.hingeX + lip;
    const x1 = door.hingeX + door.width - lip;
    const dh = Math.min(h - 0.02, door.height - lip);
    const leftW = Math.max(0.02, x0 - (-halfW - 0.06));
    const rightW = Math.max(0.02, halfW + 0.06 - x1);
    const headH = Math.max(0.02, h - dh);
    backL.current?.scale.set(leftW, h, 0.06);
    backL.current?.position.set(-halfW - 0.06 + leftW * 0.5, h / 2, 0);
    backR.current?.scale.set(rightW, h, 0.06);
    backR.current?.position.set(x1 + rightW * 0.5, h / 2, 0);
    backT.current?.scale.set(Math.max(0.02, x1 - x0), headH, 0.06);
    backT.current?.position.set((x0 + x1) * 0.5, dh + headH * 0.5, 0);
  });
  return (
    <>
      <mesh ref={backL} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} />
      </mesh>
      <mesh ref={backR} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} />
      </mesh>
      <mesh ref={backT} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} />
      </mesh>
    </>
  );
}

function HugeHinge({ world }: { world: World }) {
  const pin = useRef<THREE.Mesh>(null);
  const k0 = useRef<THREE.Mesh>(null);
  const k1 = useRef<THREE.Mesh>(null);
  const k2 = useRef<THREE.Mesh>(null);
  const k3 = useRef<THREE.Mesh>(null);
  const k4 = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const halfW = world.room.halfW;
    const width = halfW * 2;
    const rad = Math.max(0.055, Math.min(0.09, world.room.height * 0.028));
    const knuckles = [k0.current, k1.current, k2.current, k3.current, k4.current];
    const spots = [0.06, 0.28, 0.5, 0.72, 0.94];
    if (pin.current) {
      pin.current.scale.set(rad * 0.72, width * 1.02, rad * 0.72);
      pin.current.position.set(0, rad * 0.95, 0.02);
    }
    for (let i = 0; i < knuckles.length; i++) {
      const knuckle = knuckles[i];
      if (!knuckle) continue;
      const len = width * (i % 2 === 0 ? 0.15 : 0.09);
      knuckle.scale.set(rad * 1.35, len, rad * 1.35);
      knuckle.position.set(-halfW + width * (spots[i] ?? 0.5), rad * 0.95, 0.02);
    }
  });
  return (
    <group>
      <mesh ref={pin} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[1, 1, 1, 16]} />
        <meshStandardMaterial color="#6e5a3a" roughness={0.42} metalness={0.72} />
      </mesh>
      {[k0, k1, k2, k3, k4].map((ref, i) => (
        <mesh key={i} ref={ref} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[1, 1, 1, 14]} />
          <meshStandardMaterial color="#e0b15a" roughness={0.32} metalness={0.78} />
        </mesh>
      ))}
    </group>
  );
}

/** Floor hinge at the far wall. After thirty seconds the whole wall falls out through the back. */
function FarWall({ world, dark }: { world: World; dark: boolean }) {
  const pivot = useRef<THREE.Group>(null);
  useFrame(() => {
    const root = pivot.current;
    if (!root) return;
    root.position.set(0, 0, -world.room.halfD - 0.03);
    root.rotation.x = -(world.back?.angle ?? 0);
  });
  return (
    <group ref={pivot}>
      <BackBoards world={world} dark={dark} />
      <Door world={world} />
      <HugeHinge world={world} />
    </group>
  );
}

function BackPassage({ world, dark }: { world: World; dark: boolean }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(48 * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(48 * 3), 3));
    return g;
  }, []);
  const mesh = useRef<THREE.Mesh>(null);
  useEffect(() => () => geo.dispose(), [geo]);
  const darkRef = useRef(dark);
  darkRef.current = dark;
  useFrame(() => {
    if (mesh.current) mesh.current.visible = false;
  });
  return (
    <mesh ref={mesh} geometry={geo} renderOrder={1} visible={false}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

function Pool({ world, software }: { world: World; software: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const blob = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshPhysicalMaterial>(null);
  const blobMat = useRef<THREE.MeshPhysicalMaterial>(null);
  const geo = useMemo(() => new THREE.BufferGeometry(), []);
  const { gl } = useThree();
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => {
    let target: THREE.WebGLRenderTarget | null = null;
    let room: RoomEnvironment | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    try {
      pmrem = new THREE.PMREMGenerator(gl);
      room = new RoomEnvironment();
      target = pmrem.fromScene(room, 0.02);
      const tex = target.texture;
      const apply = (m: THREE.MeshPhysicalMaterial | null) => {
        if (!m) return;
        m.envMap = tex;
        m.needsUpdate = true;
      };
      apply(mat.current);
      apply(blobMat.current);
    } catch {
      target?.dispose();
      target = null;
    }
    return () => {
      const tex = target?.texture;
      if (tex) {
        if (mat.current?.envMap === tex) mat.current.envMap = null;
        if (blobMat.current?.envMap === tex) blobMat.current.envMap = null;
      }
      target?.dispose();
      room?.clear();
      pmrem?.dispose();
    };
  }, [gl]);
  useFrame(() => {
    const L = world.liquid;
    const show = L.pooled > 1e-6 && L.surfCount >= 9;
    if (mesh.current) mesh.current.visible = show;
    if (show && mat.current) {
      const need = L.surfCount;
      const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
      if (!pos || pos.array.length !== need) {
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(L.surf.subarray(0, need)), 3));
        geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(L.nrm.subarray(0, need)), 3));
        geo.computeBoundingSphere();
      } else {
        (pos.array as Float32Array).set(L.surf.subarray(0, need));
        pos.needsUpdate = true;
        const nrm = geo.getAttribute("normal") as THREE.BufferAttribute;
        (nrm.array as Float32Array).set(L.nrm.subarray(0, need));
        nrm.needsUpdate = true;
      }
      const depth = Math.max(0.02, L.depth);
      mat.current.color.setRGB(L.r, L.g, L.b, THREE.SRGBColorSpace);
      mat.current.attenuationColor.setRGB(L.r, L.g, L.b, THREE.SRGBColorSpace);
      mat.current.emissive.setRGB(L.r * 0.03, L.g * 0.03, L.b * 0.03, THREE.SRGBColorSpace);
      mat.current.thickness = depth * 1.5;
      mat.current.attenuationDistance = Math.max(0.04, depth);
      mat.current.opacity = software ? 0.66 : Math.min(0.7, 0.32 + Math.min(depth, 0.55) * 0.5);
      mat.current.envMapIntensity = software ? 1.45 : 2.6;
    }
    const drop = blob.current;
    if (drop) {
      const falling = L.splash > 1e-6;
      drop.visible = falling;
      if (falling && blobMat.current) {
        const radius = Math.cbrt((L.splash * 3) / (4 * Math.PI));
        drop.scale.setScalar(Math.max(0.04, radius * 2));
        drop.position.set(L.sx, L.sy, L.sz);
        blobMat.current.color.setRGB(L.r, L.g, L.b, THREE.SRGBColorSpace);
        blobMat.current.attenuationColor.setRGB(L.r, L.g, L.b, THREE.SRGBColorSpace);
        blobMat.current.thickness = Math.max(0.05, radius * 3);
        blobMat.current.attenuationDistance = Math.max(0.04, radius * 1.2);
        blobMat.current.envMapIntensity = software ? 1.45 : 2.6;
      }
    }
  });
  const opacity = software ? 0.66 : 0.48;
  const transmission = software ? 0 : 0.72;
  return (
    <>
      <mesh ref={mesh} geometry={geo} visible={false} renderOrder={3} frustumCulled={false}>
        <meshPhysicalMaterial
          ref={mat}
          transparent
          opacity={opacity}
          transmission={transmission}
          roughness={0.012}
          metalness={0}
          ior={1.5}
          thickness={0.12}
          clearcoat={1}
          clearcoatRoughness={0.02}
          specularIntensity={1.2}
          envMapIntensity={software ? 1.45 : 2.6}
          emissive="#000000"
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={blob} visible={false} renderOrder={3}>
        <sphereGeometry args={[0.5, software ? 16 : 32, software ? 12 : 24]} />
        <meshPhysicalMaterial
          ref={blobMat}
          transparent
          opacity={opacity}
          transmission={transmission}
          roughness={0.02}
          metalness={0}
          ior={1.5}
          thickness={0.1}
          clearcoat={1}
          clearcoatRoughness={0.03}
          specularIntensity={1.15}
          envMapIntensity={software ? 1.45 : 2.6}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}

function Toy({ body, software }: { body: Body; software: boolean }) {
  const group = useRef<THREE.Group>(null);
  const mat = useRef<THREE.Material>(null);
  const basis = useMemo(() => new THREE.Matrix4(), []);
  const geom = useMemo(() => geometryFor(body, software), [body, software]);
  const made = useMemo(() => materialFor(body, software), [body, software]);
  useEffect(
    () => () => {
      geom.dispose();
      made.dispose();
    },
    [geom, made],
  );
  useFrame(() => {
    const node = group.current;
    if (!node) return;
    const hidden = body.hidden || body.spare;
    node.visible = !hidden;
    if (hidden) return;
    node.position.set(body.x, body.y, body.z);
    node.scale.setScalar(Math.max(0.001, body.scale));
    const tiltX = body.kind === "flare" && !body.shard ? (78 * Math.PI) / 180 : 0;
    const w = gssWorld(body.rx + tiltX, body.ry, body.rz);
    basis.set(w[0], w[1], w[2], 0, w[3], w[4], w[5], 0, w[6], w[7], w[8], 0, 0, 0, 0, 1);
    node.quaternion.setFromRotationMatrix(basis);
    const live = mat.current;
    if (!live) return;
    const spectral = !body.shard && !!body.ink;
    if (!spectral && "color" in live && live.color instanceof THREE.Color) live.color.set(body.color);
    if ("emissive" in live && live.emissive instanceof THREE.Color && (body.kind === "flare" || body.kind === "neon")) {
      live.emissive.set(body.color);
      if ("emissiveIntensity" in live) {
        live.emissiveIntensity = body.kind === "flare" ? 0.45 + body.glow * 0.9 : 0.22 + body.glow * 0.4;
      }
    }
  });
  return (
    <group ref={group}>
      <mesh
        geometry={geom}
        material={made}
        ref={(node) => {
          mat.current = node?.material instanceof THREE.Material ? node.material : null;
        }}
        castShadow={!software && !body.shard}
        receiveShadow={!software}
      />
    </group>
  );
}

function Driver({
  world,
  dark,
  width,
  height,
  onLanded,
  onFps,
  onRev,
  menuRef,
}: {
  world: World;
  dark: boolean;
  width: number;
  height: number;
  onLanded: () => void;
  onFps: (fps: number) => void;
  onRev: (rev: number) => void;
  menuRef: MutableRefObject<((id: number, x: number, y: number) => void) | undefined>;
}) {
  const { gl, scene } = useThree();
  const sizeRef = useRef({ width, height });
  const darkRef = useRef(dark);
  const landedRef = useRef(onLanded);
  const fpsRef = useRef(onFps);
  const revRef = useRef(onRev);
  sizeRef.current = { width, height };
  darkRef.current = dark;
  landedRef.current = onLanded;
  fpsRef.current = onFps;
  revRef.current = onRev;
  const grab = useRef<Grab | null>(null);
  const seen = useRef(world.rev);

  useEffect(() => {
    const canvas = gl.domElement;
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
      door() {
        const door = world.door;
        const back = world.back;
        return door
          ? {
              angle: door.angle,
              height: door.height,
              width: door.width,
              z: door.z,
              hingeX: door.hingeX,
              backAge: back?.age ?? 0,
              backAngle: back?.angle ?? 0,
              backReleased: !!back?.released,
              room: { halfW: world.room.halfW, halfD: world.room.halfD, height: world.room.height },
            }
          : null;
      },
      openBack() {
        const back = world.back;
        if (!back) return false;
        back.released = true;
        back.angle = Math.PI / 2;
        back.angVel = 0;
        return true;
      },
      pour() {
        const ball = world.bodies.find((item) => {
          if (item.hidden || item.shard || item.spare || item.tag !== "sphere") return false;
          const material = item.material;
          return material === "ice" || material.startsWith("glass") || material.startsWith("jelly");
        });
        if (!ball) return null;
        const radius = ball.r * ball.scale;
        const expect = (4 / 3) * Math.PI * radius * radius * radius;
        const kind = ball.kind;
        explodeBody(world, ball);
        return { kind, expect, liquid: { ...world.liquid } };
      },
      count() {
        const live = world.bodies.filter((item) => !item.hidden && !item.shard && !item.spare);
        const radii = live.map((item) => item.r);
        return {
          n: live.length,
          kinds: new Set(live.map((item) => item.kind)).size,
          min: Math.min(...radii),
          max: Math.max(...radii),
        };
      },
      through() {
        const visible = world.bodies.filter((item) => !item.hidden && !item.shard && !item.spare && !item.parked);
        visible.sort((a, b) => b.r * b.scale - a.r * a.scale);
        const body = visible[0];
        if (!body) return "";
        const door = world.door;
        const rad = body.r * Math.max(body.scale, 0.4);
        body.grabbed = false;
        body.x = door.hingeX + door.width * 0.55;
        body.y = Math.min(Math.max(rad + 0.02, door.height * 0.42), door.height - rad - 0.02);
        body.z = door.z - door.depth - rad;
        body.vx = 0;
        body.vy = 0;
        body.vz = -1.4;
        body.sx = body.sy = body.sz = 0;
        return body.kind;
      },
      tuck() {
        for (const body of world.bodies) {
          if (body.hidden || body.spare) continue;
          body.grabbed = false;
          body.x *= 0.25;
          body.y = body.r * Math.max(body.scale, 0.2) + 0.02;
          body.z = 1.15;
          body.vx = body.vy = body.vz = 0;
        }
        return true;
      },
      locked: () => sceneLocked(),
      status: () => sceneStatus(),
      surfs: () =>
        currentSurfaces()
          .filter((surf) => surf.kind === "hand" || surf.kind === "box" || surf.kind === "table" || surf.kind === "floor")
          .map((surf) => ({
            kind: surf.kind,
            x: +surf.x.toFixed(2),
            y: +surf.y.toFixed(2),
            z: +surf.z.toFixed(2),
            top: +(surf.y + surf.hy).toFixed(2),
            vx: +surf.vx.toFixed(2),
            vz: +surf.vz.toFixed(2),
          })),
      out: () =>
        (world.escaped ?? []).map((body) => ({
          x: +body.x.toFixed(2),
          y: +body.y.toFixed(2),
          z: +body.z.toFixed(2),
          vx: +body.vx.toFixed(2),
          vy: +body.vy.toFixed(2),
          r: +body.r.toFixed(3),
          scale: +body.scale.toFixed(3),
          waiting: body.waiting ? 1 : 0,
          color: body.color,
        })),
      mark() {
        const body = world.escaped?.[0];
        if (!body) return "";
        body.color = "#ff2bd6";
        return body.color;
      },
      lean(roll: number) {
        tilt.hasGravity = false;
        tilt.device = false;
        tilt.roll = roll;
        tilt.smoothRoll = roll;
        tilt.pitch = 0;
        tilt.smoothPitch = 0;
        return roll;
      },
    };
    (window as unknown as { __fallroom?: typeof api }).__fallroom = api;
    const onDown = (event: PointerEvent) => {
      if (grab.current) return;
      audio.unlock();
      const sight = ray(canvas, event.clientX, event.clientY, world);
      const picture = hitPicture(world, sight.ro.x, sight.ro.y, sight.ro.z, sight.dx, sight.dy, sight.dz);
      const body = pick(world, sight.ro.x, sight.ro.y, sight.ro.z, sight.dx, sight.dy, sight.dz);
      let bodyT = Infinity;
      if (body) {
        bodyT = (body.x - sight.ro.x) * sight.dx + (body.y - sight.ro.y) * sight.dy + (body.z - sight.ro.z) * sight.dz;
      }
      const toy =
        picture && !(body && bodyT < picture.t)
          ? pickOutside(world.escaped ?? [], picture.u, picture.v, cameraAspect())
          : null;
      if (!body && !toy) return;
      if (body && (!toy || bodyT < (picture?.t ?? Infinity))) {
        event.preventDefault();
        world.selected = body.id;
        body.grabbed = true;
        body.vx = body.vy = body.vz = 0;
        grab.current = {
          id: body.id,
          where: "room",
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
          u: 0,
          v: 0,
          vx: 0,
          vy: 0,
          vz: 0,
        };
        return;
      }
      if (!toy || !picture) return;
      event.preventDefault();
      toy.grabbed = true;
      toy.vx = toy.vy = toy.vz = 0;
      grab.current = {
        id: toy.i,
        where: "out",
        pointerId: event.pointerId,
        mode: "hold",
        from: performance.now(),
        moved: 0,
        startX: event.clientX,
        startY: event.clientY,
        lastX: toy.x,
        lastY: toy.y,
        lastZ: toy.z,
        lastT: performance.now(),
        u: picture.u,
        v: picture.v,
        vx: 0,
        vy: 0,
        vz: 0,
      };
    };
    const onMove = (event: PointerEvent) => {
      const state = grab.current;
      if (!state || event.pointerId !== state.pointerId) return;
      state.moved = Math.hypot(event.clientX - state.startX, event.clientY - state.startY);
      if (state.mode === "hold" && state.moved > 26) state.mode = "flick";
      if (state.mode !== "flick") return;
      const sight = ray(canvas, event.clientX, event.clientY, world);
      const now = performance.now();
      const span = Math.max(0.016, (now - state.lastT) / 1000);
      if (state.where === "out") {
        const picture = hitPicture(world, sight.ro.x, sight.ro.y, sight.ro.z, sight.dx, sight.dy, sight.dz);
        const toy = (world.escaped ?? []).find((item) => item.i === state.id);
        if (!picture || !toy) return;
        placeOutside(toy, picture.u, picture.v, cameraAspect());
        state.u = picture.u;
        state.v = picture.v;
        state.vx = (toy.x - state.lastX) / span;
        state.vy = (toy.y - state.lastY) / span;
        state.vz = (toy.z - state.lastZ) / span;
        state.lastX = toy.x;
        state.lastY = toy.y;
        state.lastZ = toy.z;
        state.lastT = now;
        return;
      }
      const body = bodyById(world, state.id);
      if (!body) return;
      if (state.mode === "flick") body.scale = 1;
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
      if (state.where === "out") {
        const toy = (world.escaped ?? []).find((item) => item.i === state.id);
        if (!toy) return;
        toy.grabbed = false;
        if (state.mode === "flick") {
          const speed = Math.hypot(state.vx, state.vy, state.vz);
          if (speed > 0.4) {
            const scale = Math.min(speed, 14) / speed;
            toy.vx = state.vx * scale;
            toy.vy = state.vy * scale;
            toy.vz = state.vz * scale;
          }
        }
        return;
      }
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
        return;
      }
      const k = Math.min(1, (performance.now() - state.from) / HOLD_MS);
      if (k <= 0.15 && state.moved < 14) menuRef.current?.(body.id, event.clientX, event.clientY);
      else if (k > 0.15) body.scale = 1;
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
      tilt.freeze = false;
      const hooked = window as unknown as { __fallroom?: typeof api };
      if (hooked.__fallroom === api) delete hooked.__fallroom;
    };
  }, [gl, world, menuRef]);

  const told = useRef(false);
  const frames = useRef(0);
  const fpsAt = useRef(performance.now());
  const rosterAt = useRef(0);
  const bg = useMemo(() => new THREE.Color(), []);
  useFrame((_, delta) => {
    const now = performance.now();
    bg.set(darkRef.current ? "#070708" : "#f7f4ee");
    scene.background = bg;
    const dt = Math.min(0.05, delta);
    world.room = roomFor(sizeRef.current.width, sizeRef.current.height);
    const holding = grab.current;
    if (holding && holding.mode === "hold" && holding.where === "room") {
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
    for (const hit of hits) audio.hit(hit.kind, hit.radius, hit.rel, { x: hit.x, y: hit.y, z: hit.z }, hit.key);
    if (holding?.mode === "flick" && holding.where === "room") {
      const body = bodyById(world, holding.id);
      if (body) place(body, holding.lastX, holding.lastY, holding.lastZ, world.room);
    }
    if (holding?.mode === "flick" && holding.where === "out") {
      const toy = (world.escaped ?? []).find((item) => item.i === holding.id);
      if (toy) placeOutside(toy, holding.u, holding.v, cameraAspect());
    }
    if (!told.current && world.landed) {
      told.current = true;
      landedRef.current();
    }
    frames.current += 1;
    if (now - fpsAt.current > 1000) {
      fpsRef.current((frames.current * 1000) / (now - fpsAt.current));
      frames.current = 0;
      fpsAt.current = now;
    }
    if (now - rosterAt.current > 400 && remote.publish) {
      rosterAt.current = now;
      remote.publish(
        world.bodies
          .filter((body) => !body.hidden && !body.shard)
          .map((body) => ({ id: body.id, kind: body.kind, color: body.color, radius: body.r })),
        world.selected,
      );
    }
    if (seen.current !== world.rev) {
      seen.current = world.rev;
      revRef.current(world.rev);
    }
  });
  return null;
}

function shadeShape() {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const y = -t * 0.34;
    const r = 0.036 + Math.pow(t, 1.25) * 0.19;
    pts.push(new THREE.Vector2(r, y));
  }
  return new THREE.LatheGeometry(pts, 32);
}

/** Clear glass pendant. It swings on the room's tilt and is the warm key light in the dark. */
function Pendant({ world, dark, software }: { world: World; dark: boolean; software: boolean }) {
  const swing = useRef<THREE.Group>(null);
  const cord = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Group>(null);
  const canopy = useRef<THREE.Mesh>(null);
  const spot = useRef<THREE.SpotLight>(null);
  const aim = useRef<THREE.Object3D>(null);
  const ang = useRef({ x: 0, y: -1, z: 0, vx: 0, vy: 0, vz: 0 });
  const down = useMemo(() => new THREE.Vector3(0, -1, 0), []);
  const hang = useMemo(() => new THREE.Vector3(), []);
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const { scene } = useThree();
  const shadeGeo = useMemo(() => shadeShape(), []);
  const filament = useMemo(() => new THREE.TorusGeometry(1, 0.11, 6, 18), []);
  useEffect(
    () => () => {
      shadeGeo.dispose();
      filament.dispose();
    },
    [shadeGeo, filament],
  );
  useFrame((_, delta) => {
    const dt = Math.min(0.033, delta);
    const room = world.room;
    const drop = Math.max(0.46, room.height * 0.3);
    const [gx, gy, gz] = gravityNow();
    const state = ang.current;
    stepPendant(state, gx, gy, gz, drop, dt);
    const bulb = Math.max(0.8, Math.min(room.halfW * 0.85, 1.15));
    const pivot = { x: 0, y: room.height - 0.012, z: Math.min(room.halfD * 0.16, 0.42) };
    const reach = bouncePendant(state, drop, pivot, {
      minX: -room.halfW,
      maxX: room.halfW,
      minY: 0.04,
      maxY: room.height - 0.02,
      minZ: -room.halfD,
      maxZ: room.halfD,
    }, 0.42 * bulb);
    if (spot.current && aim.current && spot.current.target !== aim.current) spot.current.target = aim.current;
    const root = swing.current;
    if (root) {
      root.position.set(pivot.x, pivot.y, pivot.z);
      root.quaternion.setFromUnitVectors(down, hang.set(state.x, state.y, state.z));
    }
    if (canopy.current) {
      canopy.current.position.set(0, room.height - 0.02, Math.min(room.halfD * 0.16, 0.42));
      const cap = Math.max(0.07, Math.min(room.halfW * 0.12, 0.14));
      canopy.current.scale.set(cap, 0.028, cap);
    }
    if (cord.current) {
      cord.current.scale.set(0.012, reach, 0.012);
      cord.current.position.set(0, -reach * 0.5, 0);
    }
    if (head.current) {
      head.current.position.set(0, -reach, 0);
      head.current.scale.setScalar(bulb);
    }
    scene.environmentIntensity = darkRef.current ? 0.38 : 1;
  });
  const glass = 0.42;
  return (
    <>
      <mesh ref={canopy} castShadow>
        <cylinderGeometry args={[1, 1, 1, 16]} />
        <meshStandardMaterial color="#c6a15a" roughness={0.38} metalness={0.72} />
      </mesh>
      <group ref={swing}>
        <mesh ref={cord} castShadow>
          <cylinderGeometry args={[1, 1, 1, 8]} />
          <meshStandardMaterial color="#2a241c" roughness={0.82} metalness={0} />
        </mesh>
        <group ref={head}>
          <mesh position={[0, -0.02, 0]} castShadow>
            <cylinderGeometry args={[0.042, 0.03, 0.055, 16]} />
            <meshStandardMaterial color="#d7b56a" roughness={0.34} metalness={0.78} />
          </mesh>
          <mesh geometry={shadeGeo} renderOrder={2}>
            <meshPhysicalMaterial
              color="#fff1dc"
              roughness={0.18}
              metalness={0}
              transmission={glass}
              thickness={0.04}
              ior={1.46}
              transparent
              opacity={0.94}
              emissive="#ffc48a"
              emissiveIntensity={dark ? 0.55 : 0.28}
              attenuationColor="#fff6ea"
              attenuationDistance={1.4}
              envMapIntensity={dark ? 0.35 : 0.6}
              clearcoat={0.12}
              clearcoatRoughness={0.12}
              depthWrite
            />
          </mesh>
          <mesh position={[0, -0.34, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.22, 0.007, 8, 28]} />
            <meshStandardMaterial color="#c6a15a" roughness={0.36} metalness={0.7} />
          </mesh>
          <mesh position={[0, -0.16, 0]} scale={[0.075, 0.11, 0.075]} renderOrder={3}>
            <sphereGeometry args={[1, 28, 20]} />
            <meshPhysicalMaterial
              color="#fff6ea"
              roughness={0.015}
              metalness={0}
              transmission={software ? 0 : 1}
              thickness={0.03}
              ior={1.47}
              transparent
              opacity={software ? 0.38 : 0.62}
              emissive="#ffd09a"
              emissiveIntensity={dark ? 2.4 : 0.7}
              attenuationColor="#ffd8b0"
              attenuationDistance={0.28}
              envMapIntensity={0.4}
              depthWrite={false}
            />
          </mesh>
          <mesh geometry={filament} position={[0, -0.15, 0]} scale={0.048} rotation={[0.5, 0.2, 0]}>
            <meshBasicMaterial color="#fff6dd" toneMapped={false} />
          </mesh>
          <mesh geometry={filament} position={[0, -0.175, 0]} scale={0.034} rotation={[1.15, 0.6, 0.35]}>
            <meshBasicMaterial color="#ffd7a4" toneMapped={false} />
          </mesh>
          <mesh position={[0, -0.16, 0]} scale={dark ? 0.2 : 0.13} renderOrder={4}>
            <sphereGeometry args={[1, 16, 12]} />
            <meshBasicMaterial
              color="#ffb15a"
              transparent
              opacity={dark ? 0.5 : 0.16}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <pointLight color="#ffb56a" intensity={dark ? 42 : 10} distance={8} decay={2} position={[0, -0.16, 0]} />
          <spotLight
            ref={spot}
            color="#ffc48a"
            intensity={dark ? 80 : 18}
            angle={0.66}
            penumbra={0.82}
            distance={9}
            decay={2}
            position={[0, -0.18, 0]}
          />
          <object3D ref={aim} position={[0, -2.4, 0]} />
        </group>
      </group>
    </>
  );
}

function lightToys(
  ctx: CanvasRenderingContext2D,
  bodies: { x: number; y: number; z: number; r: number; scale: number; color: string; kind: string }[],
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  if (w < 4 || h < 4 || !bodies.length) return;
  let frame: ImageData;
  try {
    frame = ctx.getImageData(0, 0, w, h);
  } catch {
    return;
  }
  const src = new Uint8ClampedArray(frame.data);
  const probe = probeImage(src, w, h);
  const aspect = w / h;
  for (const body of bodies) shadeToy(frame.data, src, w, h, aspect, probe, body, projectLens, liveRadius);
  ctx.putImageData(frame, 0, 0);
}

/** The door shows the real camera. Toys that have left the room are painted into that picture, where they land. */
function CameraPortal({ world }: { world: World }) {
  const view = useRef<THREE.Mesh>(null);
  const recess = useRef<THREE.Mesh>(null);
  const pictureOf = useRef<(() => HTMLVideoElement | null) | null>(null);
  const board = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return { canvas, tex, ctx: canvas.getContext("2d") };
  }, []);
  useEffect(() => {
    let dead = false;
    void import("@/fidget/survey").then((mod) => {
      if (!dead) pictureOf.current = mod.surveyPicture;
    });
    return () => {
      dead = true;
      board.tex.dispose();
    };
  }, [board]);

  useFrame(() => {
    const door = world.door;
    const room = world.room;
    const plane = view.current;
    const hole = recess.current;
    const material = plane?.material;
    if (!door || !room || !plane || !hole || !(material instanceof THREE.MeshBasicMaterial) || !board.ctx) return;
    const frame = portalFrame(world);
    const { cx, cy, width, height, z } = frame;
    plane.position.set(cx, cy, z);
    plane.scale.set(width, height, 1);
    hole.position.set(cx, cy, z + 0.012);
    hole.scale.set(Math.max(0.04, width - 0.02), Math.max(0.04, height - 0.02), 1);
    const shot = pictureOf.current?.() ?? null;
    const live = !!shot && shot.videoWidth > 2 && shot.videoHeight > 2;
    plane.visible = live;
    hole.visible = !live;
    if (!live || !shot) return;
    if (board.canvas.width !== shot.videoWidth || board.canvas.height !== shot.videoHeight) {
      board.canvas.width = shot.videoWidth;
      board.canvas.height = shot.videoHeight;
    }
    board.ctx.drawImage(shot, 0, 0, board.canvas.width, board.canvas.height);
    lightToys(board.ctx, world.escaped ?? []);
    board.tex.needsUpdate = true;
    if (material.map !== board.tex) {
      material.map = board.tex;
      material.needsUpdate = true;
    }
    const aspect = shot.videoWidth / shot.videoHeight;
    const frameAspect = width / Math.max(0.05, height);
    let cu = 1;
    let cv = 1;
    let ou = 0;
    let ov = 0;
    if (aspect > frameAspect + 0.001) {
      cu = frameAspect / aspect;
      ou = (1 - cu) * 0.5;
    } else if (aspect + 0.001 < frameAspect) {
      cv = aspect / frameAspect;
      ov = (1 - cv) * 0.5;
    }
    board.tex.offset.set(ou, ov);
    board.tex.repeat.set(cu, cv);
  });

  return (
    <>
      <mesh ref={recess} visible={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color="#241910" toneMapped={false} />
      </mesh>
      <mesh ref={view} visible={false} renderOrder={1}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial toneMapped={false} side={THREE.FrontSide} />
      </mesh>
    </>
  );
}

function SelectRing({ world }: { world: World }) {
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const node = mesh.current;
    if (!node) return;
    const body = world.bodies.find((item) => item.id === world.selected && !item.hidden && !item.spare);
    node.visible = !!body;
    if (!body) return;
    const radius = Math.max(0.06, body.r * body.scale);
    node.position.set(body.x, body.y, body.z);
    node.scale.setScalar(radius);
  });
  return (
    <mesh ref={mesh} visible={false} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[1.42, 0.055, 8, 28]} />
      <meshBasicMaterial color="#e4b15a" toneMapped={false} />
    </mesh>
  );
}

function PaintBleed({ world }: { world: World }) {
  const a = useRef<THREE.PointLight>(null);
  const b = useRef<THREE.PointLight>(null);
  const c = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const lights = [a.current, b.current, c.current];
    const bodies = world.bodies
      .filter((body) => !body.hidden && !body.spare && body.opacity > 0.2)
      .sort((p, q) => q.r * q.scale - p.r * p.scale)
      .slice(0, 3);
    for (let i = 0; i < lights.length; i++) {
      const light = lights[i];
      const body = bodies[i];
      if (!light) continue;
      if (!body) {
        light.intensity = 0;
        continue;
      }
      light.position.set(body.x, body.y + body.r * 0.2, body.z);
      light.color.set(body.color);
      light.intensity = 0.7 + Math.min(0.9, body.r * body.scale);
      light.distance = 3.6;
      light.decay = 2;
    }
  });
  return (
    <>
      <pointLight ref={a} intensity={0} />
      <pointLight ref={b} intensity={0} />
      <pointLight ref={c} intensity={0} />
    </>
  );
}

function Scene({
  world,
  dark,
  software,
  width,
  height,
  onLanded,
  onFps,
  menuRef,
}: {
  world: World;
  dark: boolean;
  software: boolean;
  width: number;
  height: number;
  onLanded: () => void;
  onFps: (fps: number) => void;
  menuRef: MutableRefObject<((id: number, x: number, y: number) => void) | undefined>;
}) {
  const [rev, setRev] = useState(world.rev);
  return (
    <>
      <color attach="background" args={[dark ? "#070708" : "#f7f4ee"]} />
      <ambientLight intensity={dark ? 0.14 : 0.62} />
      <hemisphereLight args={[dark ? "#4a4038" : "#fff4e4", dark ? "#08080c" : "#b7aea0", dark ? 0.1 : 0.38]} />
      <directionalLight
        position={[1.8, 6.4, 2.6]}
        intensity={dark ? 0.28 : 1.45}
        color={dark ? "#ffe2c2" : "#ffffff"}
        castShadow={!software}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={0.4}
        shadow-camera-far={24}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-bias={-0.001}
      />
      <Studio software={software} />
      <Rig world={world} />
      <RoomMesh world={world} dark={dark} />
      <PaintBleed world={world} />
      <Pendant world={world} dark={dark} software={software} />
      <FarWall world={world} dark={dark} />
      <Passage world={world} dark={dark} />
      <BackPassage world={world} dark={dark} />
      <Driver
        world={world}
        dark={dark}
        width={width}
        height={height}
        onLanded={onLanded}
        onFps={onFps}
        onRev={setRev}
        menuRef={menuRef}
      />
      <CameraPortal world={world} />
      {world.bodies.map((body) => (
        <Toy key={`${body.i}:${rev}:${body.kind}:${body.tag}:${body.shard ? 1 : 0}`} body={body} software={software} />
      ))}
      <Pool world={world} software={software} />
      <SelectRing world={world} />
    </>
  );
}

export function MeshStage({
  dark,
  width,
  height,
  onLanded,
  onFps,
  worldRef,
  menuRef,
}: {
  dark: boolean;
  width: number;
  height: number;
  onLanded: () => void;
  onFps: (fps: number) => void;
  worldRef: MutableRefObject<World | null>;
  menuRef: MutableRefObject<((id: number, x: number, y: number) => void) | undefined>;
}) {
  const software = useMemo(() => detectDevice().software, []);
  const count = worldRef.current?.bodies.filter((body) => !body.shard && !body.spare).length ?? 0;
  if (!worldRef.current || count < 40) worldRef.current = createWorld(width, height);
  const world = worldRef.current;
  useEffect(() => {
    releaseCrowd(world);
  }, [world]);
  return (
    <Canvas
      className="fallroom-canvas"
      dpr={software ? 0.5 : [1, 1.5]}
      shadows={!software}
      gl={{
        antialias: !software,
        alpha: false,
        powerPreference: "high-performance",
        stencil: false,
      }}
      camera={{ fov: 37, near: 0.05, far: 48, position: [0, 2, 8] }}
    >
      <Scene
        world={world}
        dark={dark}
        software={software}
        width={width}
        height={height}
        onLanded={onLanded}
        onFps={onFps}
        menuRef={menuRef}
      />
    </Canvas>
  );
}