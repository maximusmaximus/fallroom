/** Shapes the room speaks in GSS. No mesh library. */

export const KINDS = [
  "milk",
  "brass",
  "bakelite",
  "neon",
  "celadon",
  "copper",
  "rubber",
  "chrome",
  "jade",
  "amber",
  "felt",
  "porcelain",
  "flare",
  "crystal",
  "diamond",
  "ice",
  "ripple",
  "hammer",
  "opal",
  "prism",
  "mercury",
  "aureole",
  "arc",
] as const;

export type Kind = (typeof KINDS)[number];

export type Piece = {
  tag: "sphere" | "cube" | "torus" | "cylinder" | "cone" | "capsule" | "prism" | "lathe" | "path";
  color: string;
  material: string;
  /** Baked GSS color. A gradient cannot be a live @property. */
  paint?: string;
};

/** Thin-film bands. Painted on the object, taken by metal() and glass() with no color of their own. */
export const SPECTRUM =
  "conic-gradient(#ff2a4a, #ff8a14, #ffe14a, #3dff86, #2ec8ff, #6a4dff, #ff3ad0, #ff2a4a)";

export const BANDS =
  "repeating-linear-gradient(72deg, #ff2040 0% 11%, #ff8a14 11% 22%, #ffe14a 22% 33%, #3dff86 33% 44%, #2ec8ff 44% 55%, #6a4dff 55% 66%, #ff3ad0 66% 77%, #ff2040 77% 100%)";

export const PIECE: Record<Kind, Piece> = {
  milk: { tag: "sphere", color: "#f4f7fb", material: "glass(#f4f7fb, 1.45, frosted 0.28)" },
  brass: { tag: "cylinder", color: "#c8922a", material: "metal(0.28)" },
  bakelite: { tag: "cube", color: "#2a241c", material: "matte()" },
  neon: { tag: "sphere", color: "#ff2bd6", material: "jelly(0.35)" },
  celadon: { tag: "cone", color: "#8fbfa8", material: "matte()" },
  copper: { tag: "cylinder", color: "#b85a32", material: "metal(0.34)" },
  rubber: { tag: "capsule", color: "#3d4250", material: "matte()" },
  chrome: { tag: "sphere", color: "#e8eef2", material: "chrome" },
  jade: { tag: "sphere", color: "#1f8a5b", material: "glass(#1f8a5b, 1.62, 0.05)" },
  amber: { tag: "sphere", color: "#e8922a", material: "glass(#e8922a, 1.54, 0.08)" },
  felt: { tag: "cube", color: "#6e4b3a", material: "matte()" },
  porcelain: { tag: "cylinder", color: "#f7f1e8", material: "glass(#f7f1e8, 1.48, frosted 0.22)" },
  flare: { tag: "torus", color: "#ffe7a3", material: "jelly(0.15)" },
  crystal: { tag: "sphere", color: "#e7f6ff", material: "glass(1.52, 0)" },
  diamond: { tag: "sphere", color: "#f5fbff", material: "glass(2.42, 0)" },
  ice: { tag: "sphere", color: "#d7f3ff", material: "ice" },
  ripple: { tag: "sphere", color: "#c8f4ff", material: "glass(1.42, wavy 0.72)" },
  hammer: { tag: "cube", color: "#eef3f8", material: "glass(1.5, hammered 0.58)" },
  opal: { tag: "sphere", color: "#7fd0ff", material: "metal(0.16)", paint: SPECTRUM },
  prism: { tag: "prism", color: "#b9c6ff", material: "glass(1.85, 0)", paint: SPECTRUM },
  mercury: { tag: "sphere", color: "#d5dde6", material: "chrome" },
  aureole: { tag: "lathe", color: "#f0d078", material: "gold" },
  arc: { tag: "path", color: "#ff7ad4", material: "metal(0.05)", paint: BANDS },
};

function star(radius: number) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = (i % 2 === 0 ? 1 : 0.42) * radius;
    pts.push(`${(Math.cos(a) * rad).toFixed(3)} ${(Math.sin(a) * rad).toFixed(3)}`);
  }
  return `d: polygon(${pts.join(", ")}); depth: ${(radius * 0.32).toFixed(3)};`;
}

function ring(radius: number) {
  const outer = radius;
  const inner = radius * 0.62;
  const h = radius * 0.16;
  const n = (v: number) => v.toFixed(3);
  return `d: polygon(${n(inner)} ${n(-h)}, ${n(outer)} ${n(-h)}, ${n(outer)} ${n(h)}, ${n(inner)} ${n(h)});`;
}

function arc(radius: number) {
  const a = radius.toFixed(3);
  const b = (radius * 0.45).toFixed(3);
  const w = Math.max(0.04, radius * 0.22).toFixed(3);
  return `d: path("M-${a} ${b} C-${a} -${a} ${a} -${a} ${a} ${b}"); stroke-width: ${w};`;
}

/** GSS size written to match the collision radius. */
export function sizeOf(kind: Kind, radius: number): string {
  const r = radius.toFixed(3);
  const h = (radius * 1.7).toFixed(3);
  switch (kind) {
    case "bakelite":
    case "felt":
    case "hammer":
      return `size: ${(radius * 1.55).toFixed(3)};`;
    case "brass":
    case "copper":
    case "porcelain":
      return `radius: ${(radius * 0.72).toFixed(3)}; height: ${h};`;
    case "celadon":
      return `radius: ${r}; height: ${h};`;
    case "rubber":
      return `radius: ${(radius * 0.45).toFixed(3)}; height: ${(radius * 1.2).toFixed(3)};`;
    case "flare":
      return `radius: ${(radius * 0.85).toFixed(3)}; thickness: ${(radius * 0.28).toFixed(3)};`;
    case "prism":
      return star(radius);
    case "aureole":
      return ring(radius);
    case "arc":
      return arc(radius);
    default:
      return `radius: ${r};`;
  }
}

export function isKind(value: unknown): value is Kind {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

/** A sphere of glass, ice, or jelly. Popping one in three.js pours this much liquid. */
export function isTranslucentBall(kind: Kind) {
  const piece = PIECE[kind];
  if (piece.tag !== "sphere") return false;
  const material = piece.material;
  return material === "ice" || material.startsWith("glass") || material.startsWith("jelly");
}

/** Glass and ice. The GSS room only stays inside the budget with a few of these. */
export function isHeavyGlass(kind: Kind) {
  const material = PIECE[kind].material;
  return material === "ice" || material.startsWith("glass");
}
