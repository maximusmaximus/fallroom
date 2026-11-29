import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "vite";

const root = process.cwd();

async function run() {
  const srv = await createServer({
    root,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "error",
  });

  try {
    const pieces = await srv.ssrLoadModule("/src/fidget/pieces.ts");
    const sim = await srv.ssrLoadModule("/src/fidget/sim.ts");
    const outside = await srv.ssrLoadModule("/src/fidget/outside.ts");
    const lens = await srv.ssrLoadModule("/src/fidget/lens.ts");
    const shapes = await srv.ssrLoadModule("/src/fidget/shapes.ts");
    const remote = await srv.ssrLoadModule("/src/fidget/remote.ts");
    const gss = await srv.ssrLoadModule("/src/fidget/gss.ts");
    const sig = await srv.ssrLoadModule("/src/lib/multiplayer/signaling.ts");

    // 1. Balanced shape catalog & 3D geometry/material integrity
    const world = sim.createWorld(1200, 800);
    const live = world.bodies.filter((b) => !b.shard && !b.spare);
    const counts = { sphere: 0, cube: 0, triangle: 0, polygon: 0, pipe: 0, gem: 0 };
    for (const b of live) counts[pieces.PIECE[b.kind].family] += 1;
    assert.deepEqual(counts, { sphere: 10, cube: 10, triangle: 10, polygon: 10, pipe: 4, gem: 6 });

    for (const kind of pieces.KINDS) {
      assert.ok(remote.KIND_LABEL[kind], `Missing KIND_LABEL for ${kind}`);
      const geo = shapes.sharedGeometry(kind, false, false);
      assert.ok((geo.getAttribute("position")?.count ?? 0) >= 12, `Empty geometry for ${kind}`);
      const mat = shapes.createShapeMaterial(kind, pieces.PIECE[kind].color, 0.2, false, false);
      mat.dispose();
    }

    // 2. Camera-view height-drop physics: bouncy landings + zero item-to-item intersection
    outside.reopenScene();
    outside.setCameraPicture(true);
    const surfs = outside.absorbMappedArea(
      [
        ...outside.shell(2.8),
        { id: "t1", kind: "table", x: 0.4, y: 0.35, z: -1.4, hx: 0.5, hy: 0.05, hz: 0.4, vx: 0, vy: 0, vz: 0 },
      ],
      { x: 0, y: -0.3, z: -0.95 },
      1000,
    );
    outside.setSurfaces(surfs);

    const dropItems = Array.from({ length: 8 }, (_, idx) => {
      const kind = pieces.KINDS[idx % pieces.KINDS.length];
      return {
        i: idx + 1,
        kind,
        tag: pieces.PIECE[kind].tag,
        color: pieces.PIECE[kind].color,
        r: 0.24,
        scale: 1,
        x: 0.4,
        y: 1.6 + idx * 0.26,
        z: -1.4,
        vx: 0,
        vy: -0.3,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        sx: 0,
        sy: 0,
        sz: 0,
        mass: 0.5,
        rest: 0.52,
        placed: 1,
        waiting: 0,
        grabbed: false,
      };
    });

    let sawBounce = false;
    let maxOverlap = 0;
    for (let f = 0; f < 160; f += 1) {
      outside.stepOutside(dropItems, surfs, 1 / 60);
      for (const it of dropItems) {
        if (it.vy > 0.35) sawBounce = true;
      }
      for (let a = 0; a < dropItems.length; a += 1) {
        for (let b = a + 1; b < dropItems.length; b += 1) {
          const A = dropItems[a];
          const B = dropItems[b];
          const minD = outside.liveRadius(A) + outside.liveRadius(B);
          const d = Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z);
          if (d < minD) maxOverlap = Math.max(maxOverlap, minD - d);
        }
      }
    }
    assert.equal(sawBounce, true, "Expected height-drop bounce");
    assert.ok(maxOverlap <= 0.001, `Expected zero item overlap, got ${maxOverlap}`);

    // 3. Camera panning preserves prior mapped tables and merges newly discovered surfaces
    const panned = outside.absorbMappedArea(
      [
        ...outside.shell(3.2),
        { id: "t2", kind: "table", x: 1.8, y: 0.45, z: -2.1, hx: 0.55, hy: 0.05, hz: 0.45, vx: 0, vy: 0, vz: 0 },
      ],
      { x: 0.65, y: -0.25, z: -0.71 },
      5000,
    );
    outside.setSurfaces(panned);
    const mappedTables = panned.filter((s) => s.kind === "table");
    assert.equal(mappedTables.length, 2, "Expected old and newly mapped tables to persist");
    assert.equal(outside.areaExposedAt(), 5000);

    // 4. 25% reduced camera drop cadence + drop into newly exposed area
    world.lastSpillAt = 0;
    assert.equal(sim.stepCameraDrops(world, 1.5, 5000), true);
    assert.equal(sim.stepCameraDrops(world, 1.5, 6000), false, "Should respect reduced cooldown");
    assert.equal(sim.stepCameraDrops(world, 1.5, 12000), true);
    assert.equal(world.escaped.length, 2);

    // 5. Multi-surface drag + 3D flick velocity
    const item = world.escaped[0];
    lens.placeOutside(item, 0.5, 0.5, 1.5, panned);
    const flick = lens.computeOutsideFlick(1.2, 0.5, -0.8, 1.4, 1.8);
    assert.ok(flick.speed > 2, "Expected 3D flick velocity");

    // 6. HUD GSS layout solver & element filtering
    const chrome = gss.solveChrome({
      width: 1280,
      height: 800,
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
      panel: true,
      log: true,
      motion: true,
    });
    assert.ok(chrome.info.left > chrome.mute.left);
    assert.ok(chrome.mute.left > chrome.theme.left);
    assert.ok(chrome.theme.left > chrome.pair.left);
    const filtered = gss.groupConstraints(chrome.constraints, "mute");
    assert.ok(filtered.length > 0 && filtered.every(([, rows]) => rows.every((r) => r.element === "mute")));

    // 7. WebRTC signaling protocol: poll, signal, leave, caps, body size
    const state = sig.createRoomState();
    const get1 = await sig.handleRoomFetch(state, new Request("https://fall.spray.land/api/rtc?room=fr-ABCD&peer=h1&name=host&since=0"));
    assert.equal(get1.status, 200);
    const postOk = sig.handleRoomPost(state, { op: "signal", room: "fr-ABCD", from: "h1", to: "p1", kind: "offer", payload: { sdp: "v=0" } });
    assert.equal(postOk.status, 200);
    const get2 = await sig.handleRoomFetch(state, new Request("https://fall.spray.land/api/rtc?room=fr-ABCD&peer=p1&name=pad&since=0"));
    const poll2 = await get2.json();
    assert.equal(poll2.peers.length, 2);
    assert.equal(poll2.signals.length, 1);

    for (let k = 0; k < 300; k += 1) {
      sig.handleRoomPost(state, { op: "signal", room: "fr-ABCD", from: "h1", to: "p1", kind: "ice", payload: { c: k } });
    }
    assert.equal(state.signals.length, sig.MAX_SIGNALS);

    const oversized = await sig.readJson(
      new Request("https://fall.spray.land/api/rtc", {
        method: "POST",
        body: JSON.stringify({ pad: "x".repeat(sig.MAX_BODY_BYTES + 100) }),
      }),
    );
    assert.equal(oversized.ok, false);
    assert.equal(oversized.response.status, 413);

    sig.handleRoomPost(state, { op: "leave", room: "fr-ABCD", peer: "h1" });
    sig.handleRoomPost(state, { op: "leave", room: "fr-ABCD", peer: "p1" });
    assert.equal(sig.isRoomEmpty(state), true);

    // 8. Security header & config invariants
    const headers = fs.readFileSync(path.join(root, "public", "_headers"), "utf8");
    assert.match(headers, /script-src 'self';/);
    assert.match(headers, /accelerometer=\(self\)/);
    assert.match(headers, /gyroscope=\(self\)/);
    assert.match(headers, /camera=\(self\)/);
    assert.doesNotMatch(headers, /fonts\.googleapis\.com|fonts\.gstatic\.com/);

    const wrangler = fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8");
    assert.match(wrangler, /"name":\s*"fallroom"/);
    assert.match(wrangler, /"pattern":\s*"fall\.spray\.land"/);
    assert.match(wrangler, /"class_name":\s*"RtcRoom"/);

    console.log("All 8 fallroom verification suites passed.");
  } finally {
    await srv.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
