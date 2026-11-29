/** Balanced shape catalog for Fallroom: spheres, cubes, triangles, polygons, bent pipes, and faceted gems. */

export type ShapeFamily = "sphere" | "cube" | "triangle" | "polygon" | "pipe" | "gem";

export const KINDS = [
  // Spheres (4)
  "milk",
  "neon",
  "chrome",
  "amber",
  // Cubes (4)
  "bakelite",
  "felt",
  "hammer",
  "ice",
  // Triangle-shaped (4)
  "tetra",
  "pyramid",
  "wedge",
  "celadon",
  // Other polygons (4)
  "octa",
  "dodeca",
  "icosa",
  "prism",
  // Bent curved pipes (3)
  "elbow",
  "scurve",
  "arch",
  // Gem-looking stones (4)
  "diamond",
  "emerald",
  "ruby",
  "amethyst",
] as const;

export type Kind = (typeof KINDS)[number];

export type PieceTag =
  | "sphere"
  | "cube"
  | "tetra"
  | "pyramid"
  | "wedge"
  | "cone"
  | "octa"
  | "dodeca"
  | "icosa"
  | "prism"
  | "elbow"
  | "scurve"
  | "arch"
  | "gem"
  | "crystal";

export type Piece = {
  family: ShapeFamily;
  tag: PieceTag;
  color: string;
  material: string;
  /** Spectral iridescence flag for metallic / prismatic finishes. */
  iridescent?: boolean;
  /** Material bounciness baseline (higher for elastic spheres, moderate for stone/metal, softer for felt). */
  restitution: number;
};

export const PIECE: Record<Kind, Piece> = {
  // Spheres
  milk: { family: "sphere", tag: "sphere", color: "#f4f7fb", material: "glass(#f4f7fb, 1.45, frosted 0.24)", restitution: 0.5 },
  neon: { family: "sphere", tag: "sphere", color: "#ff2bd6", material: "jelly(0.32)", restitution: 0.6 },
  chrome: { family: "sphere", tag: "sphere", color: "#e8eef2", material: "chrome", restitution: 0.52 },
  amber: { family: "sphere", tag: "sphere", color: "#e8922a", material: "glass(#e8922a, 1.54, 0.06)", restitution: 0.52 },

  // Cubes
  bakelite: { family: "cube", tag: "cube", color: "#2d261e", material: "matte()", restitution: 0.44 },
  felt: { family: "cube", tag: "cube", color: "#8c5a44", material: "matte()", restitution: 0.36 },
  hammer: { family: "cube", tag: "cube", color: "#eef3f8", material: "glass(1.5, hammered 0.45)", restitution: 0.48 },
  ice: { family: "cube", tag: "cube", color: "#d7f3ff", material: "ice", restitution: 0.48 },

  // Triangle-shaped
  tetra: { family: "triangle", tag: "tetra", color: "#d96a48", material: "matte()", restitution: 0.46 },
  pyramid: { family: "triangle", tag: "pyramid", color: "#cfa042", material: "gold", restitution: 0.48 },
  wedge: { family: "triangle", tag: "wedge", color: "#f2ece2", material: "glass(#f2ece2, 1.48, frosted 0.22)", restitution: 0.46 },
  celadon: { family: "triangle", tag: "cone", color: "#87bba4", material: "matte()", restitution: 0.46 },

  // Other polygons
  octa: { family: "polygon", tag: "octa", color: "#c2623a", material: "metal(0.28)", restitution: 0.5 },
  dodeca: { family: "polygon", tag: "dodeca", color: "#3d4454", material: "matte()", restitution: 0.56 },
  icosa: { family: "polygon", tag: "icosa", color: "#249062", material: "glass(#249062, 1.6, 0.08)", restitution: 0.5 },
  prism: { family: "polygon", tag: "prism", color: "#b9c6ff", material: "glass(1.85, 0)", iridescent: true, restitution: 0.48 },

  // Bent curved pipes
  elbow: { family: "pipe", tag: "elbow", color: "#d6a446", material: "metal(0.22)", restitution: 0.5 },
  scurve: { family: "pipe", tag: "scurve", color: "#c46c42", material: "metal(0.26)", restitution: 0.5 },
  arch: { family: "pipe", tag: "arch", color: "#dfe7f2", material: "chrome", iridescent: true, restitution: 0.52 },

  // Gem-looking stones
  diamond: { family: "gem", tag: "gem", color: "#f4fbff", material: "gem(2.42)", iridescent: true, restitution: 0.54 },
  emerald: { family: "gem", tag: "crystal", color: "#14a86b", material: "gem(1.58)", restitution: 0.52 },
  ruby: { family: "gem", tag: "gem", color: "#df1f4c", material: "gem(1.77)", restitution: 0.54 },
  amethyst: { family: "gem", tag: "crystal", color: "#9352ec", material: "gem(1.55)", restitution: 0.52 },
};

export const FAMILY_KINDS: Record<ShapeFamily, Kind[]> = {
  sphere: KINDS.filter((kind) => PIECE[kind].family === "sphere"),
  cube: KINDS.filter((kind) => PIECE[kind].family === "cube"),
  triangle: KINDS.filter((kind) => PIECE[kind].family === "triangle"),
  polygon: KINDS.filter((kind) => PIECE[kind].family === "polygon"),
  pipe: KINDS.filter((kind) => PIECE[kind].family === "pipe"),
  gem: KINDS.filter((kind) => PIECE[kind].family === "gem"),
};

export function isKind(value: unknown): value is Kind {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

/** Translucent glass, ice, or jelly items pour liquid of their exact volume when popped. */
export function isTranslucentBall(kind: Kind) {
  const piece = PIECE[kind];
  const material = piece.material;
  return (
    piece.tag === "sphere" &&
    (material === "ice" || material.startsWith("glass") || material.startsWith("jelly"))
  ) || kind === "ice";
}
