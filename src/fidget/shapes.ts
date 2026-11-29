import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { PIECE, type Kind } from "@/fidget/pieces";

type Finish =
  | { family: "matte"; rough: number }
  | { family: "metal"; rough: number; tint: string | null }
  | { family: "glass"; ior: number; rough: number; tint: string | null }
  | { family: "gem"; ior: number }
  | { family: "jelly"; rough: number };

function finishOf(material: string): Finish {
  if (material === "ice") return { family: "glass", ior: 1.31, rough: 0.16, tint: "#cfeaff" };
  if (material === "chrome") return { family: "metal", rough: 0.05, tint: "#f2f6f8" };
  if (material === "gold") return { family: "metal", rough: 0.2, tint: "#d8b24c" };
  if (material.startsWith("gem")) {
    const ior = Number(material.match(/[\d.]+/)?.[0] ?? 1.8);
    return { family: "gem", ior };
  }
  if (material.startsWith("jelly")) {
    const density = Number(material.match(/[\d.]+/)?.[0] ?? 0.3);
    return { family: "jelly", rough: 0.08 + density * 0.15 };
  }
  if (material.startsWith("metal")) {
    const rough = Number(material.match(/[\d.]+/)?.[0] ?? 0.28);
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
  return { family: "matte", rough: 0.84 };
}

function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = parts.map((part) => {
    const g = part.index ? part.toNonIndexed() : part.clone();
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    return g;
  });
  let totalVerts = 0;
  for (const g of nonIndexed) totalVerts += g.getAttribute("position").count;
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      const k = (offset + i) * 3;
      pos[k] = p.getX(i);
      pos[k + 1] = p.getY(i);
      pos[k + 2] = p.getZ(i);
      nrm[k] = n.getX(i);
      nrm[k + 1] = n.getY(i);
      nrm[k + 2] = n.getZ(i);
    }
    offset += p.count;
    g.dispose();
  }
  for (const part of parts) part.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  out.computeBoundingSphere();
  return out;
}

function faceted(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? 1.06 : 0.45;
    const x = Math.cos(a) * rad;
    const y = -Math.sin(a) * rad;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const depth = 0.34;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.03,
    bevelThickness: 0.03,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  return faceted(geo);
}

/** Smooth 3D bent pipe with rounded end caps and subtle flared collars. */
function bentPipeGeometry(points: THREE.Vector3[], radius: number, tubularSegments: number, radialSegments: number) {
  const curve = new THREE.CatmullRomCurve3(points);
  const tube = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const start = curve.getPoint(0);
  const end = curve.getPoint(1);
  const capA = new THREE.SphereGeometry(radius * 1.01, radialSegments, Math.max(6, radialSegments >> 1));
  capA.translate(start.x, start.y, start.z);
  const capB = new THREE.SphereGeometry(radius * 1.01, radialSegments, Math.max(6, radialSegments >> 1));
  capB.translate(end.x, end.y, end.z);
  return mergeGeometries([tube, capA, capB]);
}

/** Faceted brilliant-cut gem: flat octagonal crown table, beveled crown, sharp girdle, pointed pavilion. */
function brilliantGemGeometry(sides = 8): THREE.BufferGeometry {
  const verts: number[] = [];
  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const tableY = 0.56;
  const tableR = 0.56;
  const girdleY = 0.16;
  const girdleR = 1.04;
  const culet: [number, number, number] = [0, -0.96, 0];
  const centerTop: [number, number, number] = [0, tableY, 0];

  const topRing: [number, number, number][] = [];
  const midRing: [number, number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 0.5) / sides) * Math.PI * 2;
    topRing.push([Math.cos(a0) * tableR, tableY, Math.sin(a0) * tableR]);
    midRing.push([Math.cos(a1) * girdleR, girdleY, Math.sin(a1) * girdleR]);
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const t0 = topRing[i]!;
    const t1 = topRing[next]!;
    const m0 = midRing[i]!;
    const mPrev = midRing[(i - 1 + sides) % sides]!;
    // Crown table
    pushTri(centerTop, t1, t0);
    // Star + bezel crown facets
    pushTri(t0, t1, m0);
    pushTri(t0, m0, mPrev);
    // Pointed pavilion facets
    pushTri(mPrev, m0, culet);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Double-terminated hexagonal crystal gem stone (emerald / amethyst cut). */
function crystalGemGeometry(sides = 6): THREE.BufferGeometry {
  const verts: number[] = [];
  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const topTip: [number, number, number] = [0, 1.12, 0];
  const botTip: [number, number, number] = [0, -1.12, 0];
  const shY = 0.54;
  const r = 0.74;
  const upper: [number, number, number][] = [];
  const lower: [number, number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    upper.push([Math.cos(a) * r, shY, Math.sin(a) * r]);
    lower.push([Math.cos(a) * r, -shY, Math.sin(a) * r]);
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const u0 = upper[i]!;
    const u1 = upper[next]!;
    const l0 = lower[i]!;
    const l1 = lower[next]!;
    pushTri(topTip, u1, u0);
    pushTri(u0, u1, l1);
    pushTri(u0, l1, l0);
    pushTri(l0, l1, botTip);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const unitCache = new Map<string, THREE.BufferGeometry>();

/** Shared unit-radius geometry cached per (kind, shard, software). Scale mesh by `radius * scale`. */
export function sharedGeometry(kind: Kind, shard: boolean, software: boolean): THREE.BufferGeometry {
  const key = shard ? `shard:${software ? 1 : 0}` : `${kind}:${software ? 1 : 0}`;
  const hit = unitCache.get(key);
  if (hit) return hit;

  const seg = software ? 12 : 26;
  let geo: THREE.BufferGeometry;
  if (shard) {
    geo = faceted(new THREE.OctahedronGeometry(1, 0));
  } else {
    const tag = PIECE[kind].tag;
    switch (tag) {
      case "sphere":
        geo = new THREE.SphereGeometry(1, seg, seg);
        break;
      case "cube":
        geo = new RoundedBoxGeometry(1.48, 1.48, 1.48, software ? 2 : 3, 0.14);
        break;
      case "tetra":
        geo = faceted(new THREE.TetrahedronGeometry(1.18, 0));
        break;
      case "pyramid":
        geo = faceted(new THREE.ConeGeometry(1.06, 1.56, 4));
        break;
      case "wedge": {
        const g = new THREE.CylinderGeometry(0.96, 0.96, 1.38, 3);
        g.rotateZ(Math.PI / 2);
        geo = faceted(g);
        break;
      }
      case "cone":
        geo = new THREE.ConeGeometry(0.95, 1.68, seg);
        break;
      case "octa":
        geo = faceted(new THREE.OctahedronGeometry(1.08, 0));
        break;
      case "dodeca":
        geo = faceted(new THREE.DodecahedronGeometry(1.04, 0));
        break;
      case "icosa":
        geo = faceted(new THREE.IcosahedronGeometry(1.04, 0));
        break;
      case "prism":
        geo = starGeometry();
        break;
      case "elbow":
        geo = bentPipeGeometry(
          [
            new THREE.Vector3(-0.76, -0.58, 0),
            new THREE.Vector3(-0.24, -0.44, 0.08),
            new THREE.Vector3(0.24, -0.04, 0.06),
            new THREE.Vector3(0.56, 0.76, 0),
          ],
          0.25,
          software ? 14 : 26,
          software ? 8 : 14,
        );
        break;
      case "scurve":
        geo = bentPipeGeometry(
          [
            new THREE.Vector3(-0.84, -0.42, -0.16),
            new THREE.Vector3(-0.28, 0.34, 0.16),
            new THREE.Vector3(0.28, -0.34, -0.16),
            new THREE.Vector3(0.84, 0.42, 0.16),
          ],
          0.21,
          software ? 16 : 30,
          software ? 8 : 14,
        );
        break;
      case "arch":
        geo = bentPipeGeometry(
          [
            new THREE.Vector3(-0.72, -0.6, 0),
            new THREE.Vector3(-0.7, 0.24, 0),
            new THREE.Vector3(0, 0.76, 0),
            new THREE.Vector3(0.7, 0.24, 0),
            new THREE.Vector3(0.72, -0.6, 0),
          ],
          0.22,
          software ? 16 : 30,
          software ? 8 : 14,
        );
        break;
      case "gem":
        geo = brilliantGemGeometry(8);
        break;
      case "crystal":
        geo = crystalGemGeometry(6);
        break;
    }
  }
  unitCache.set(key, geo);
  return geo;
}

export function createShapeMaterial(
  kind: Kind,
  colorHex: string,
  radius: number,
  shard: boolean,
  software: boolean,
): THREE.Material {
  const piece = PIECE[kind];
  const spectral = !shard && Boolean(piece.iridescent);
  const finish = finishOf(shard ? "matte()" : piece.material);
  const color = new THREE.Color(colorHex);

  if (shard) {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.24,
      metalness: 0,
      transparent: true,
      opacity: 0.28,
      transmission: software ? 0 : 0.52,
      thickness: Math.max(0.03, radius),
      depthWrite: false,
      flatShading: true,
    });
  }
  if (finish.family === "gem") {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.04,
      metalness: 0.04,
      transmission: software ? 0 : 0.78,
      thickness: Math.max(0.12, radius * 1.9),
      ior: finish.ior,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      iridescence: spectral ? 0.9 : 0.35,
      iridescenceIOR: Math.min(2.2, finish.ior),
      emissive: color.clone(),
      emissiveIntensity: kind === "diamond" ? 0.08 : 0.14,
      attenuationColor: color,
      attenuationDistance: Math.max(0.18, radius * 1.8),
      envMapIntensity: 1.85,
      specularIntensity: 1.4,
      flatShading: true,
      transparent: software,
      opacity: software ? 0.85 : 1,
    });
  }
  if (finish.family === "glass") {
    const shown = spectral ? new THREE.Color("#f4f7ff") : color;
    return new THREE.MeshPhysicalMaterial({
      color: shown,
      roughness: Math.max(0.02, finish.rough),
      metalness: 0,
      transmission: software ? 0 : 0.72,
      thickness: Math.max(0.05, radius * 1.4),
      ior: finish.ior,
      transparent: software || spectral,
      opacity: software ? 0.74 : 1,
      depthWrite: true,
      iridescence: spectral ? 1 : 0,
      iridescenceIOR: 1.45,
      attenuationColor: shown,
      attenuationDistance: Math.max(0.15, radius * 2.2),
      envMapIntensity: 1.2,
    });
  }
  if (finish.family === "jelly") {
    return new THREE.MeshPhysicalMaterial({
      color,
      emissive: color.clone(),
      emissiveIntensity: 0.28,
      roughness: finish.rough,
      metalness: 0,
      transmission: software ? 0 : 0.9,
      thickness: Math.max(0.04, radius),
      ior: 1.22,
      transparent: true,
      opacity: software ? 0.74 : 0.9,
      depthWrite: true,
    });
  }
  if (finish.family === "metal") {
    const tint = finish.tint ? new THREE.Color(finish.tint) : color;
    return new THREE.MeshPhysicalMaterial({
      color: spectral ? new THREE.Color("#ffffff") : tint,
      roughness: finish.rough,
      metalness: 1,
      clearcoat: finish.rough < 0.2 ? 0.45 : 0.15,
      clearcoatRoughness: finish.rough,
      iridescence: spectral ? 0.9 : 0,
      iridescenceIOR: 1.7,
      envMapIntensity: 1.35,
    });
  }
  return new THREE.MeshStandardMaterial({
    color,
    roughness: finish.rough,
    metalness: 0.04,
  });
}
