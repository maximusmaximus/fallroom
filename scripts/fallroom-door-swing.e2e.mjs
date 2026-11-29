import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

mkdirSync("/workspace/screenshots", { recursive: true });

function scan(file) {
  const out = execFileSync(
    "python3",
    [
      "-c",
      `
from PIL import Image
im = Image.open(${JSON.stringify(file)}).convert("RGB")
w,h = im.size
# doorway sits in the middle of the phone view
x0,x1,y0,y1 = int(w*0.28), int(w*0.72), int(h*0.42), int(h*0.68)
green = wood = pink = 0
for y in range(y0, y1):
    for x in range(x0, x1):
        r,g,b = im.getpixel((x,y))
        if g > 90 and g > r + 15 and g > b:
            green += 1
        if r > 70 and r > g + 20 and r > b and b < 90:
            wood += 1
        if r > 180 and b > 120 and g < 130 and r > g + 40:
            pink += 1
print(green, wood, pink, w, h)
`,
    ],
    { encoding: "utf8" },
  );
  const [green, wood, pink] = out.trim().split(" ").map(Number);
  return { green, wood, pink, raw: out.trim() };
}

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
  await page.waitForFunction(() => window.__fallroom && window.__fallroom.lean, null, { timeout: 40000 });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.readyState >= 2 && video.videoWidth > 2;
  }, null, { timeout: 15000 });
  await page.evaluate(() => window.__fallroom.tuck());
  await page.evaluate(() => window.__fallroom.lean(0));
  await page.waitForTimeout(900);
  const shutShot = "/workspace/screenshots/door-shut.png";
  await page.screenshot({ path: shutShot });
  const shutDoor = await page.evaluate(() => window.__fallroom.door());
  const shut = scan(shutShot);
  await page.evaluate(() => window.__fallroom.through());
  await page.waitForFunction(() => window.__fallroom.out().length > 0, null, { timeout: 4000 });
  await page.evaluate(() => {
    window.__fallroom.mark();
    window.__fallroom.lean(0.9);
  });
  await page.waitForTimeout(1400);
  const openShot = "/workspace/screenshots/door-open.png";
  await page.screenshot({ path: openShot });
  const openDoor = await page.evaluate(() => window.__fallroom.door());
  const open = scan(openShot);
  const problems = [];
  if (errors.length) problems.push(errors[0]);
  if (Math.abs(shutDoor.angle) > 0.25) problems.push("door did not settle shut " + shutDoor.angle);
  if (shut.green > shut.wood) problems.push("shut door is not blocking the camera " + shut.raw);
  if (Math.abs(openDoor.angle) < 0.6) problems.push("door did not swing " + openDoor.angle);
  if (open.green < 40) problems.push("open door does not reveal the camera " + open.raw);
  const report = {
    ok: problems.length === 0,
    shut: { angle: shutDoor.angle, ...shut },
    open: { angle: openDoor.angle, ...open, escaped: await page.evaluate(() => window.__fallroom.out().length) },
    problems,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
} finally {
  await browser.close();
}
