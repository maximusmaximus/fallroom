import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

mkdirSync("/workspace/screenshots", { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (err) => errors.push(err.message));
await page.addInitScript(() => {
  localStorage.setItem("fallroom-engine", "three");
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");
  const paint = () => {
    ctx.fillStyle = "#6f8f6a";
    ctx.fillRect(0, 0, 320, 240);
    ctx.fillStyle = "#8a7358";
    ctx.fillRect(0, 150, 320, 90);
    requestAnimationFrame(paint);
  };
  paint();
  const media = navigator.mediaDevices || {};
  media.getUserMedia = async () => canvas.captureStream(12);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: media });
});

try {
  await page.goto("http://127.0.0.1:8080/", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForFunction(() => window.__fallroom && window.__fallroom.through, null, { timeout: 40000 });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.readyState >= 2 && video.videoWidth > 2;
  }, null, { timeout: 15000 });
  await page.evaluate(() => window.__fallroom.tuck());
  await page.waitForTimeout(300);
  const kind = await page.evaluate(() => window.__fallroom.through());
  if (!kind) throw new Error("nothing left the room");
  await page.waitForFunction(() => window.__fallroom.out().length > 0, null, { timeout: 4000 });
  const marked = await page.evaluate(() => window.__fallroom.mark());
  await page.waitForTimeout(500);
  const shot = "/workspace/screenshots/door-toy.png";
  await page.screenshot({ path: shot });
  const out = await page.evaluate(() => window.__fallroom.out()[0]);
  const { execFileSync } = await import("node:child_process");
  const scan = execFileSync("python3", ["-c", `
from PIL import Image
im = Image.open(${JSON.stringify(shot)}).convert("RGB")
w,h = im.size
hits = door = 0
xs = []
ys = []
for y in range(h):
    for x in range(w):
        r,g,b = im.getpixel((x,y))
        if r > 200 and b > 150 and g < 120 and r > g + 80:
            hits += 1
            xs.append(x); ys.append(y)
            if 70 < x < 320 and 360 < y < 700: door += 1
box = None if not xs else [min(xs), min(ys), max(xs), max(ys)]
print(hits, door, box)
`], { encoding: "utf8" });
  const [hits, doorHits] = scan.trim().split(" ").map((part, i) => (i < 2 ? Number(part) : part));
  const problems = [];
  if (marked !== "#ff2bd6") problems.push("could not mark the escaped toy");
  if (!(hits >= 12)) problems.push(`escaped toy is not in the picture ${scan.trim()}`);
  if (!(doorHits >= 8)) problems.push(`escaped toy is not visible through the door ${scan.trim()}`);
  const report = { ok: problems.length === 0 && errors.length === 0, kind, hits, doorHits, out, problems, errors: errors.slice(0, 4) };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
} finally {
  await browser.close();
}
