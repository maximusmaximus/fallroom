import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const url = process.argv[2] || "http://127.0.0.1:8080/";
mkdirSync("/workspace/screenshots", { recursive: true });

function nearest(body, surfs) {
  const rad = Math.max(0.02, body.r * Math.max(0.2, body.scale) * 0.5);
  let best = Infinity;
  for (const surf of surfs) {
    if (surf.kind !== "floor" && surf.kind !== "table" && surf.kind !== "box") continue;
    best = Math.min(best, Math.abs(body.y - (surf.top + rad)));
  }
  return best;
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (err) => errors.push(err.message));
page.on("console", (msg) => {
  if (msg.type() !== "error") return;
  const text = msg.text();
  if (/favicon|Download the React DevTools|SameSite|grok_device_id|extensions\.js/i.test(text)) return;
  errors.push(text);
});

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
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForFunction(() => window.__fallroom && typeof window.__fallroom.through === "function", null, { timeout: 40000 });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.readyState >= 2 && video.videoWidth > 2;
  }, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const spilled = await page.evaluate(() => {
    let kind = "";
    for (let i = 0; i < 6 && !kind; i++) kind = window.__fallroom.through() || "";
    return kind;
  });
  if (!spilled) throw new Error("could not send a toy out of the room");
  await page.waitForTimeout(250);
  const early = await page.evaluate(() => window.__fallroom.out());
  await page.waitForTimeout(700);
  const mid = await page.evaluate(() => ({ out: window.__fallroom.out(), surfs: window.__fallroom.surfs() }));
  await page.screenshot({ path: "/workspace/screenshots/spill-door.png" });
  await page.getByRole("button", { name: /Camera/ }).click();
  await page.waitForFunction(() => window.__fallroom && typeof window.__fallroom.out === "function", null, { timeout: 20000 });
  await page.waitForTimeout(900);
  const late = await page.evaluate(() => ({ out: window.__fallroom.out(), surfs: window.__fallroom.surfs() }));
  await page.waitForTimeout(450);
  const after = await page.evaluate(() => ({ out: window.__fallroom.out(), surfs: window.__fallroom.surfs() }));
  await page.screenshot({ path: "/workspace/screenshots/spill-camera.png" });

  const problems = [];
  const toy = (list) => list?.[0];
  if (!toy(early) || !toy(mid.out) || !toy(late.out) || !toy(after.out)) problems.push("escaped toy missing from the camera list");
  if (toy(mid.out)?.waiting) problems.push(`toy is frozen before the camera view ${JSON.stringify(toy(mid.out))}`);
  if (toy(late.out)?.waiting) problems.push(`toy is frozen in the camera view ${JSON.stringify(toy(late.out))}`);
  const moved = toy(early) && toy(after.out) && Math.abs(toy(early).y - toy(after.out).y) > 0.04;
  const rested = toy(after.out) && nearest(toy(after.out), after.surfs) < 0.2 && Math.abs(toy(after.out).vy) < 0.8;
  const stillMoving = toy(late.out) && toy(after.out) && Math.abs(toy(late.out).y - toy(after.out).y) > 0.02;
  if (!moved && !rested && !stillMoving) {
    problems.push(`toy is not falling or resting in the camera view ${JSON.stringify({ early: toy(early), late: toy(late.out), after: toy(after.out), surfs: after.surfs })}`);
  }
  const names = await page.locator("button").evaluateAll((els) => els.map((el) => (el.textContent || "").trim()));
  if (names.some((name) => name === "GSS")) problems.push("GSS is still in the view");
  const report = { ok: problems.length === 0 && errors.length === 0, spilled, early: toy(early), mid: toy(mid.out), late: toy(late.out), after: toy(after.out), problems, errors: errors.slice(0, 6) };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
} finally {
  await browser.close();
}
