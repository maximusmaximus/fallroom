import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const url = process.argv[2] || "http://127.0.0.1:8080/";
mkdirSync("/workspace/screenshots", { recursive: true });

function scan(path) {
  const raw = execFileSync(
    "python3",
    [
      "-c",
      `
import json
from PIL import Image
im = Image.open(${JSON.stringify(path)}).convert("RGB")
w, h = im.size
door = None
blue = None
y = 0
while y < h:
    run = 0
    brun = 0
    x0 = None
    for x in range(int(w*0.35), int(w*0.65)):
        r,g,b = im.getpixel((x, y))
        if abs(r-36)<18 and abs(g-25)<18 and abs(b-16)<18:
            run += 1
            if x0 is None: x0 = x
        if abs(r-47)<28 and abs(g-111)<28 and abs(b-173)<36 and b > r + 40:
            brun += 1
    if run > 18:
        if door is None: door = {"y0": y, "y1": y, "x": x0 or w//2, "gap": 0}
        elif door.get("gap", 0) < 6: door["y1"] = y
    elif door is not None and door["y1"] > door["y0"] + 30:
        door["gap"] = door.get("gap", 0) + 1
        if door["gap"] > 6: break
    if brun > 18:
        if blue is None: blue = {"y0": y, "y1": y}
        else: blue["y1"] = y
    y += 1
opening = door or blue
frame = False
lamp = False
cord = False
if opening:
    cy = (opening["y0"] + opening["y1"]) // 2
    cx = w // 2
    for yy in range(max(0, opening["y0"]-28), opening["y0"]+2):
        for x in range(max(0, cx-70), min(w, cx+70)):
            r,g,b = im.getpixel((x, yy))
            if r > 110 and r > g + 35 and g > b + 15:
                frame = True
    for y in range(40, max(41, opening["y0"] - 10)):
        for x in range(cx-40, cx+70):
            r,g,b = im.getpixel((x, y))
            if r < 48 and g < 48 and b < 48:
                cord = True
            if r > 242 and g > 215 and b > 175 and r - b > 25:
                lamp = True
wall = im.getpixel((int(w*0.22), cy if opening else h//2))
center = im.getpixel((w//2, (opening["y0"]+opening["y1"])//2 if opening else h//2))
blue_color = None
if blue:
    cyb = (blue["y0"] + blue["y1"]) // 2
    acc = [0, 0, 0]
    n = 0
    for yy in range(blue["y0"] + 4, blue["y1"] - 4, 3):
        for xx in range(w // 2 - 8, w // 2 + 8, 2):
            p = im.getpixel((xx, yy))
            acc[0] += p[0]; acc[1] += p[1]; acc[2] += p[2]; n += 1
    if n:
        blue_color = [round(c / n) for c in acc]
print(json.dumps({"door": door, "blue": blue, "blueColor": blue_color, "frame": frame, "lamp": lamp, "cord": cord, "wall": wall, "center": center, "size": [w,h]}))
`,
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(raw);
}

const browser = await chromium.launch({ headless: true });
const problems = [];
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/favicon|Download the React DevTools|SameSite|grok_device_id|extensions\.js/i.test(text)) return;
    errors.push(text);
  });
  await page.addInitScript(() => localStorage.setItem("fallroom-engine", "three"));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForSelector("canvas", { timeout: 20000 });
  await page.waitForFunction(() => window.__fallroom && window.__fallroom.door && window.__fallroom.door(), null, { timeout: 20000 });
  await page.evaluate(() => window.__fallroom.tuck());
  await page.waitForTimeout(500);
  const shut = "/workspace/screenshots/smoke-door-lamp.png";
  await page.screenshot({ path: shut });
  const seen = scan(shut);
  if (!seen.door || seen.door.y1 - seen.door.y0 < 28) problems.push(`door opening is missing ${JSON.stringify(seen.door)}`);
  if (!seen.frame) problems.push("door frame is not visible against the wall");
  if (!seen.cord) problems.push("lamp cord is missing");
  if (!seen.lamp) problems.push("lamp shade is missing");
  const gap = Math.hypot(seen.center[0] - seen.wall[0], seen.center[1] - seen.wall[1], seen.center[2] - seen.wall[2]);
  if (gap < 40) problems.push(`door opening dissolves into the wall ${JSON.stringify({ center: seen.center, wall: seen.wall })}`);

  const live = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await live.addInitScript(() => {
    localStorage.setItem("fallroom-engine", "three");
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    const paint = () => {
      const palette = ["#2f6fad", "#3c78be", "#245e9c", "#4a86cc", "#1e568f", "#356aaa"];
      ctx.fillStyle = palette[Math.floor(performance.now() / 200) % palette.length];
      ctx.fillRect(0, 0, 320, 240);
      requestAnimationFrame(paint);
    };
    paint();
    const stream = canvas.captureStream(12);
    const media = navigator.mediaDevices || {};
    media.getUserMedia = async () => stream;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: media });
  });
  live.on("pageerror", (err) => errors.push(String(err)));
  await live.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await live.waitForSelector("canvas", { timeout: 20000 });
  await live.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.readyState >= 2 && video.videoWidth > 2;
  }, null, { timeout: 15000 }).catch(() => null);
  await live.waitForFunction(() => window.__fallroom && window.__fallroom.tuck, null, { timeout: 20000 });
  await live.evaluate(() => window.__fallroom.tuck());
  await live.waitForTimeout(600);
  const open = "/workspace/screenshots/smoke-door-camera.png";
  await live.screenshot({ path: open });
  const laterPath = "/workspace/screenshots/smoke-door-camera-later.png";
  await live.waitForTimeout(520);
  await live.screenshot({ path: laterPath });
  const cam = scan(open);
  const later = scan(laterPath);
  if (!cam.lamp || !cam.cord) problems.push(`lamp disappeared once the camera was on ${JSON.stringify({ lamp: cam.lamp, cord: cam.cord })}`);
  if (!cam.frame) problems.push("door frame disappeared once the camera was on");
  if (!cam.blue || cam.blue.y1 - cam.blue.y0 < 40) problems.push(`real camera is not showing in the door ${JSON.stringify({ blue: cam.blue, center: cam.center })}`);
  if (!cam.blueColor || !later.blueColor) problems.push("could not sample the live picture in the door");
  else {
    const drift = Math.hypot(cam.blueColor[0] - later.blueColor[0], cam.blueColor[1] - later.blueColor[1], cam.blueColor[2] - later.blueColor[2]);
    if (drift < 8) problems.push(`camera picture in the door is not updating ${JSON.stringify({ first: cam.blueColor, later: later.blueColor })}`);
  }
  const names = await live.locator("button").evaluateAll((els) => els.map((el) => (el.textContent || "").trim()));
  if (names.some((name) => name === "GSS")) problems.push(`GSS is still in the view: ${names.join(", ")}`);
  if (errors.length) problems.push(`page errors ${errors.slice(0, 4).join(" | ")}`);
  const report = { ok: problems.length === 0, seen, cam, later: later.blueColor, problems, errors: errors.slice(0, 4) };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
} finally {
  await browser.close();
}
