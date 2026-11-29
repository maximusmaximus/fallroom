import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { audio } from "@/fidget/audio";
import { probeImage, shadeToy } from "@/fidget/cameralight";
import { computeOutsideFlick, pickOutside, placeOutside, projectLens } from "@/fidget/lens";
import { bouncePendant, stepPendant } from "@/fidget/lamp";
import { DIST, HOLD_MS, PITCH, place } from "@/fidget/look";
import { detectDevice } from "@/fidget/quality";
import { remote } from "@/fidget/remote";
import { createShapeMaterial, sharedGeometry } from "@/fidget/shapes";
import {
  bodyById,
  cameraAspect,
  createWorld,
  explodeBody,
  gravityNow,
  gssWorld,
  hitPicture,
  pick,
  portalFrame,
  roomFor,
  step,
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
  du: number;
  dv: number;
  vx: number;
  vy: number;
  vz: number;
};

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

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  });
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
    const target = pmrem.fromScene(room, 0.03);
    scene.environment = target.texture;
    return () => {
      if (scene.environment === target.texture) scene.environment = null;
      target.dispose();
      disposeObjectTree(room);
      room.clear();
      pmrem.dispose();
    };
  }, [gl, scene, software]);
  return null;
}

/**
 * Spatial parallax camera rig: gently sways and tilts the room in the opposite angle of
 * the phone's orientation so the plaster room feels like a real 3D space behind the glass.
 */
function Rig({ world }: { world: World }) {
  const { camera } = useThree();
  const sway = useRef({ roll: 0, pitch: 0 });
  const targetVec = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const cam = camera as THREE.PerspectiveCamera;
    const dt = Math.min(0.05, delta);
    const [gx, , gz] = gravityNow();
    const targetRoll = THREE.MathUtils.clamp(gx, -0.95, 0.95);
    const targetPitch = THREE.MathUtils.clamp(gz, -0.85, 0.85);
    const blend = 1 - Math.exp(-5.8 * dt);
    sway.current.roll += (targetRoll - sway.current.roll) * blend;
    sway.current.pitch += (targetPitch - sway.current.pitch) * blend;

    const r = sway.current.roll;
    const p = sway.current.pitch;
    const y = world.room.height * 0.46;

    // Shift camera opposite the phone tilt & counter-roll its up vector so the room angles oppositely
    const pitchAngle = PITCH - p * 0.16;
    const lateral = Math.max(-world.room.halfW * 0.62, Math.min(world.room.halfW * 0.62, -r * 1.15));
    const zDist = DIST * Math.cos(pitchAngle);
    cam.position.set(lateral, y + DIST * Math.sin(pitchAngle), zDist);

    const counterRoll = r * 0.11;
    cam.up.set(Math.sin(counterRoll), Math.cos(counterRoll), 0);
    targetVec.set(r * 0.18, y - p * 0.14, 0);
    cam.lookAt(targetVec);

    if (Math.abs(cam.fov - 37) > 0.01 || Math.abs(cam.near - 0.05) > 0.001 || Math.abs(cam.far - 48) > 0.01) {
      cam.fov = 37;
      cam.near = 0.05;
      cam.far = 48;
      cam.updateProjectionMatrix();
    }
  });
  return null;
}

function RoomMesh({ world, tex }: { world: World; tex: THREE.Texture }) {
  const floor = useRef<THREE.Mesh>(null);
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  const ceiling = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const w = world.room.halfW * 2;
    const d = world.room.halfD * 2 + 0.6;
    const h = world.room.height;
    const halfW = world.room.halfW;
    floor.current?.scale.set(w + 0.12, 0.08, d);
    floor.current?.position.set(0, -0.04, 0.2);
    ceiling.current?.scale.set(w + 0.12, 0.08, d);
    ceiling.current?.position.set(0, h + 0.04, 0.2);
    left.current?.scale.set(0.06, h + 0.16, d);
    left.current?.position.set(-halfW - 0.03, h / 2, 0.2);
    right.current?.scale.set(0.06, h + 0.16, d);
    right.current?.position.set(halfW + 0.03, h / 2, 0.2);
  });
  return (
    <>
      <mesh ref={floor} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} floor />
      </mesh>
      <mesh ref={ceiling} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <WallPaint map={tex} />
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
      knuckle.position.set(0, door.height * spots[i]!, 0.02);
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

function BackBoards({ world, tex }: { world: World; tex: THREE.Texture }) {
  const backL = useRef<THREE.Mesh>(null);
  const backR = useRef<THREE.Mesh>(null);
  const backT = useRef<THREE.Mesh>(null);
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
function FarWall({ world, tex }: { world: World; tex: THREE.Texture }) {
  const pivot = useRef<THREE.Group>(null);
  useFrame(() => {
    const root = pivot.current;
    if (!root) return;
    root.position.set(0, 0, -world.room.halfD - 0.03);
    root.rotation.x = -(world.back?.angle ?? 0);
  });
  return (
    <group ref={pivot}>
      <BackBoards world={world} tex={tex} />
      <Door world={world} />
      <HugeHinge world={world} />
    </group>
  );
}

/** Liquid pool shares scene.environment from Studio (no duplicate PMREMGenerator). */
function Pool({ world, software }: { world: World; software: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const blob = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshPhysicalMaterial>(null);
  const blobMat = useRef<THREE.MeshPhysicalMaterial>(null);
  const geo = useMemo(() => new THREE.BufferGeometry(), []);
  useEffect(() => () => geo.dispose(), [geo]);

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
      mat.current.envMapIntensity = software ? 1.45 : 2.4;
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
        blobMat.current.envMapIntensity = software ? 1.45 : 2.4;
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
          envMapIntensity={software ? 1.45 : 2.4}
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
          envMapIntensity={software ? 1.45 : 2.4}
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
  // Unit-radius geometry cached globally in shapes.ts (do not dispose per instance)
  const geom = useMemo(() => sharedGeometry(body.kind, body.shard, software), [body.kind, body.shard, software]);
  const made = useMemo(
    () => createShapeMaterial(body.kind, body.color, body.r, body.shard, software),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [body.kind, body.shard, software],
  );
  useEffect(() => () => made.dispose(), [made]);

  useFrame(() => {
    const node = group.current;
    if (!node) return;
    const hidden = body.hidden || body.spare;
    node.visible = !hidden;
    if (hidden) return;
    node.position.set(body.x, body.y, body.z);
    node.scale.setScalar(body.r * Math.max(0.001, body.scale));
    const w = gssWorld(body.rx, body.ry, body.rz);
    basis.set(w[0]!, w[1]!, w[2]!, 0, w[3]!, w[4]!, w[5]!, 0, w[6]!, w[7]!, w[8]!, 0, 0, 0, 0, 1);
    node.quaternion.setFromRotationMatrix(basis);
    const live = mat.current;
    if (!live) return;
    const spectral = !body.shard && !!body.ink;
    if (!spectral && "color" in live && live.color instanceof THREE.Color) live.color.set(body.color);
    if ("emissive" in live && live.emissive instanceof THREE.Color && (body.kind === "neon" || body.glow > 0.05)) {
      live.emissive.set(body.color);
      if ("emissiveIntensity" in live) {
        live.emissiveIntensity = body.kind === "neon" ? 0.28 + body.glow * 0.55 : body.glow * 0.45;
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

const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _fwd = new THREE.Vector3();

function cameraRay(canvas: HTMLCanvasElement, clientX: number, clientY: number, cam: THREE.Camera) {
  const rect = canvas.getBoundingClientRect();
  _ndc.set(((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1, -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1);
  _raycaster.setFromCamera(_ndc, cam);
  cam.getWorldDirection(_fwd);
  return {
    ro: { x: _raycaster.ray.origin.x, y: _raycaster.ray.origin.y, z: _raycaster.ray.origin.z },
    dx: _raycaster.ray.direction.x,
    dy: _raycaster.ray.direction.y,
    dz: _raycaster.ray.direction.z,
    forward: { x: _fwd.x, y: _fwd.y, z: _fwd.z },
  };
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
  const { gl, scene, camera } = useThree();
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
    const debug = import.meta.env.DEV || new URLSearchParams(window.location.search).has("debug");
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
          if (item.hidden || item.shard || item.spare) return false;
          const material = item.material;
          return material === "ice" || (item.tag === "sphere" && (material.startsWith("glass") || material.startsWith("jelly")));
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
          })),
      out: () =>
        (world.escaped ?? []).map((body) => ({
          x: +body.x.toFixed(2),
          y: +body.y.toFixed(2),
          z: +body.z.toFixed(2),
          r: +body.r.toFixed(3),
          kind: body.kind,
        })),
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
    if (debug) (window as unknown as { __fallroom?: typeof api }).__fallroom = api;

    const onDown = (event: PointerEvent) => {
      if (grab.current) return;
      audio.unlock();
      const sight = cameraRay(canvas, event.clientX, event.clientY, camera);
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
          du: 0,
          dv: 0,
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
      if (state.mode === "hold" && state.moved > 22) state.mode = "flick";
      if (state.mode !== "flick") return;
      const sight = cameraRay(canvas, event.clientX, event.clientY, camera);
      const now = performance.now();
      const span = Math.max(0.016, (now - state.lastT) / 1000);
      if (state.where === "out") {
        const picture = hitPicture(world, sight.ro.x, sight.ro.y, sight.ro.z, sight.dx, sight.dy, sight.dz);
        const toy = (world.escaped ?? []).find((item) => item.i === state.id);
        if (!picture || !toy) return;
        const du = (picture.u - state.u) / span;
        const dv = (picture.v - state.v) / span;
        placeOutside(toy, picture.u, picture.v, cameraAspect(), currentSurfaces());
        state.u = picture.u;
        state.v = picture.v;
        state.du = du;
        state.dv = dv;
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
      body.scale = 1;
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
          const flick = computeOutsideFlick(state.vx, state.vy, state.vz, state.du, state.dv);
          if (flick.speed > 0.35) {
            toy.vx = flick.vx;
            toy.vy = flick.vy;
            toy.vz = flick.vz;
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
      if (debug) {
        const hooked = window as unknown as { __fallroom?: typeof api };
        if (hooked.__fallroom === api) delete hooked.__fallroom;
      }
    };
  }, [camera, gl, world, menuRef]);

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
      if (toy) placeOutside(toy, holding.u, holding.v, cameraAspect(), currentSurfaces());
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
    const reach = bouncePendant(
      state,
      drop,
      pivot,
      {
        minX: -room.halfW,
        maxX: room.halfW,
        minY: 0.04,
        maxY: room.height - 0.02,
        minZ: -room.halfD,
        maxZ: room.halfD,
      },
      0.42 * bulb,
    );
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

/**
 * Door portal showing the live camera when active. Uses a direct VideoTexture when no escaped
 * toys need CPU compositing, and downsamples/throttles to 320px @ ~18fps when compositing escaped toys.
 */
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
    return {
      canvas,
      tex,
      ctx: canvas.getContext("2d", { willReadFrequently: true }),
      videoTex: null as THREE.VideoTexture | null,
      videoEl: null as HTMLVideoElement | null,
      srcBuf: null as Uint8ClampedArray | null,
      paintedAt: 0,
    };
  }, []);

  useEffect(() => {
    let dead = false;
    void import("@/fidget/survey").then((mod) => {
      if (!dead) pictureOf.current = mod.surveyPicture;
    });
    return () => {
      dead = true;
      board.tex.dispose();
      board.videoTex?.dispose();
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

    const escaped = world.escaped ?? [];
    if (escaped.length === 0) {
      // Zero-CPU fast path: bind VideoTexture directly
      if (board.videoEl !== shot) {
        board.videoTex?.dispose();
        const vt = new THREE.VideoTexture(shot);
        vt.colorSpace = THREE.SRGBColorSpace;
        vt.minFilter = THREE.LinearFilter;
        vt.magFilter = THREE.LinearFilter;
        vt.generateMipmaps = false;
        board.videoTex = vt;
        board.videoEl = shot;
      }
      const vt = board.videoTex!;
      vt.offset.set(ou, ov);
      vt.repeat.set(cu, cv);
      if (material.map !== vt) {
        material.map = vt;
        material.needsUpdate = true;
      }
      return;
    }

    const now = performance.now();
    if (now - board.paintedAt >= 55) {
      board.paintedAt = now;
      const maxDim = 320;
      const cw = aspect >= 1 ? maxDim : Math.max(64, Math.round(maxDim * aspect));
      const ch = aspect >= 1 ? Math.max(64, Math.round(maxDim / aspect)) : maxDim;
      if (board.canvas.width !== cw || board.canvas.height !== ch) {
        board.canvas.width = cw;
        board.canvas.height = ch;
      }
      board.ctx.drawImage(shot, 0, 0, cw, ch);
      try {
        const img = board.ctx.getImageData(0, 0, cw, ch);
        if (!board.srcBuf || board.srcBuf.length !== img.data.length) {
          board.srcBuf = new Uint8ClampedArray(img.data.length);
        }
        board.srcBuf.set(img.data);
        const probe = probeImage(board.srcBuf, cw, ch);
        for (const body of escaped) shadeToy(img.data, board.srcBuf, cw, ch, cw / ch, probe, body, projectLens, liveRadius);
        board.ctx.putImageData(img, 0, 0);
        board.tex.needsUpdate = true;
      } catch {
        // Ignore cross-origin/tainted frames if any
      }
    }
    board.tex.offset.set(ou, ov);
    board.tex.repeat.set(cu, cv);
    if (material.map !== board.tex) {
      material.map = board.tex;
      material.needsUpdate = true;
    }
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

/** Zero-allocation O(N) top-3 largest visible body color bleed lights. */
function PaintBleed({ world }: { world: World }) {
  const a = useRef<THREE.PointLight>(null);
  const b = useRef<THREE.PointLight>(null);
  const c = useRef<THREE.PointLight>(null);
  useFrame(() => {
    let b0: Body | null = null;
    let b1: Body | null = null;
    let b2: Body | null = null;
    let s0 = -1;
    let s1 = -1;
    let s2 = -1;
    for (const body of world.bodies) {
      if (body.hidden || body.spare || body.opacity <= 0.2) continue;
      const score = body.r * body.scale;
      if (score > s0) {
        b2 = b1;
        s2 = s1;
        b1 = b0;
        s1 = s0;
        b0 = body;
        s0 = score;
      } else if (score > s1) {
        b2 = b1;
        s2 = s1;
        b1 = body;
        s1 = score;
      } else if (score > s2) {
        b2 = body;
        s2 = score;
      }
    }
    const pairs: [THREE.PointLight | null, Body | null][] = [
      [a.current, b0],
      [b.current, b1],
      [c.current, b2],
    ];
    for (const [light, body] of pairs) {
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
  // Single shared wall texture for RoomMesh + BackBoards
  const wallTex = useMemo(() => wallTexture(dark), [dark]);
  useEffect(() => () => wallTex.dispose(), [wallTex]);
  const [, setRev] = useState(world.rev);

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
      <RoomMesh world={world} tex={wallTex} />
      <PaintBleed world={world} />
      <Pendant world={world} dark={dark} software={software} />
      <FarWall world={world} tex={wallTex} />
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
        <Toy key={`${body.i}:${body.kind}:${body.shard ? 1 : 0}`} body={body} software={software} />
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
