import type { Body, Room } from "@/fidget/sim";

/** One GSS scene. Pose and color are @property. No opacity: a transparent surface compiles a six-layer march that drops the glass scene. Shatter pieces are compiled in from the start, so a pop only moves them. */

function prop(name: string, syntax: string, initial: string) {
  return `@property ${name} { syntax: "${syntax}"; inherits: false; initial-value: ${initial}; }`;
}

function num(name: string, value: number) {
  const n = Number.isFinite(value) ? value : 0;
  return prop(name, "<number>", String(+n.toFixed(4)));
}

function angle(name: string, radians: number) {
  const deg = ((radians * 180) / Math.PI).toFixed(2);
  return prop(name, "<angle>", `${deg}deg`);
}

function color(name: string, hex: string) {
  return prop(name, "<color>", hex);
}

/** No live or literal opacity. A transparent surface turns on a six-layer march that drops the glass scene. Shards are small matte solids instead. */
export function fadeLiteral(_body: Body): string | null {
  return null;
}

/** Structural identity only. Hiding, parking, or moving a body must not change this. */
export function sheetKey(bodies: Body[]): string {
  let key = "";
  for (const body of bodies) {
    if (!listed(body)) continue;
    key += `${body.i}:${body.tag}:${body.material}:${body.size}:${body.shard ? "s" : ""}:${body.ink ?? ""}|`;
  }
  return key;
}

/** Spares join the shader when they are dropped or duplicated. Shards are always in it. The extra pile stays out. */
export function listed(body: Body) {
  if (body.crowd) return false;
  return body.shard || !body.spare;
}

export function buildSheet(room: Room, bodies: Body[], dpr = 1): string {
  const shown = bodies.filter(listed);
  const lines: string[] = [];
  lines.push(num("--hw", room.halfW));
  lines.push(num("--hh", room.height));
  lines.push(num("--hd", room.halfD));
  lines.push(num("--sun", 1.15));
  lines.push(color("--fa", "#f7f4ee"));
  lines.push(color("--fb", "#b7aea0"));
  lines.push(color("--wa", "#f3efe8"));
  lines.push(color("--wb", "#cfc6b8"));

  const tags: string[] = ["cube#wall-left", "cube#wall-right", "cube#wall-back"];
  for (const body of shown) {
    lines.push(num(`--x${body.i}`, body.x));
    lines.push(num(`--y${body.i}`, body.y));
    lines.push(num(`--z${body.i}`, body.z));
    lines.push(num(`--s${body.i}`, body.scale));
    lines.push(angle(`--rx${body.i}`, body.rx));
    lines.push(angle(`--ry${body.i}`, body.ry));
    lines.push(angle(`--rz${body.i}`, body.rz));
    if (!body.ink) lines.push(color(`--c${body.i}`, body.color));
    tags.push(`${body.tag}#p${body.i}`);
  }

  lines.push(`@scene { ${tags.join("; ")}; }`);

  lines.push(`
#wall-left, #wall-right {
  size: 0.05 var(--hh) calc(var(--hd) * 2);
  translate: var(--hw) calc(var(--hh) * 0.5) 0;
  color: var(--wa);
  material: matte();
}
#wall-right { translate: calc(var(--hw) * -1) calc(var(--hh) * 0.5) 0; }
#wall-back {
  size: calc(var(--hw) * 2) var(--hh) 0.05;
  translate: 0 calc(var(--hh) * 0.5) calc(var(--hd) * -1);
  color: var(--wb);
  material: matte();
}
`);

  for (const body of shown) {
    const i = body.i;
    const fade = fadeLiteral(body);
    const tilt = body.kind === "flare" && !body.shard ? `calc(78deg + var(--rx${i}))` : `var(--rx${i})`;
    lines.push(`#p${i} {
  translate: var(--x${i}) var(--y${i}) var(--z${i});
  rotate-x: ${tilt};
  rotate-y: var(--ry${i});
  rotate-z: var(--rz${i});
  scale: var(--s${i});
  ${fade ? `opacity: ${fade};` : ""}
  color: ${body.ink ?? `var(--c${i})`};
  material: ${body.material};
  ${body.size}
}`);
  }

  lines.push(`
scene {
  floor: linear-gradient(var(--fa), var(--fb));
  background: linear-gradient(var(--fa), var(--fb));
  shadows: none;
  ambient: 0.48 #f4efe6;
  light: 28deg 64deg #fff6e8 var(--sun);
  camera-target: 0 calc(var(--hh) * 0.46) 0;
  camera-distance: 8;
  camera-angle: 0deg 10deg;
  dpr: ${dpr};
}
`);
  return lines.join("\n");
}
