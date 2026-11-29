import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const url = process.argv[2] || "http://127.0.0.1:8080/";
mkdirSync("/workspace/screenshots", { recursive: true });

function nearestSupport(body, surfs) {
  const rad = body.r * (body.scale || 1) * 0.5;
  const tops = [rad];
  for (const surf of surfs) {
    if (surf.kind === "floor" || surf.kind === "table" || surf.kind === "box") tops.push(surf.top + rad);
  }
  let best = Infinity;
  for (const top of tops) best = Math.min(best, Math.abs(body.y - top));
  return best;
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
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
  const deny = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  const install = () => {
    const media = navigator.mediaDevices;
    if (media) {
      media.getUserMedia = deny;
      return;
    }
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: deny } });
  };
  install();
});

try {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForSelector("canvas", { state: "attached", timeout: 20000 });
  await page.waitForFunction(
    () => window.__fallroom && typeof window.__fallroom.through === "function" && typeof window.__fallroom.locked === "function",
    null,
    { timeout: 40000 },
  );
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => ({
    locked: window.__fallroom.locked(),
    status: window.__fallroom.status(),
    surfs: window.__fallroom.surfs(),
  }));
  const spilled = await page.evaluate(async () => {
    let kind = "";
    for (let i = 0; i < 8 && !kind; i++) kind = window.__fallroom.through() || "";
    return kind;
  });
  if (!spilled) throw new Error("could not send a toy through the door");
  await page.getByRole("button", { name: /Camera\s+[1-9]/ }).waitFor({ timeout: 6000 });
  await page.getByRole("button", { name: /Camera/ }).click();
  await page.waitForFunction(() => window.__fallroom && typeof window.__fallroom.out === "function", null, { timeout: 20000 });
  await page.waitForTimeout(400);

  const problems = [];
  if (!before.status?.gate) problems.push("mapping was not running at startup");
  if (before.locked) problems.push("a simulated room locked the camera before a real picture");
  const view = await page.evaluate(() => ({
    locked: window.__fallroom.locked(),
    note: document.querySelector(".fallroom-live-note")?.textContent ?? "",
    out: window.__fallroom.out(),
    canvases: document.querySelectorAll(".fallroom-live canvas").length,
  }));
  if (/stand-in|sliding box|low cabinet/i.test(view.note)) problems.push(`camera view still describes a fake room: ${view.note}`);
  if (!/real room|real floor/i.test(view.note)) problems.push(`camera note is not the real-room copy: ${view.note}`);
  const waiting = view.out.filter((body) => body.waiting);
  if (!waiting.length) problems.push(`toy entered a camera scene that was never really seen ${JSON.stringify(view.out)}`);
  if (view.locked) problems.push("camera locked without a real picture");

  const shot = "/workspace/screenshots/camera-real.png";
  await page.screenshot({ path: shot });
  const report = {
    ok: problems.length === 0 && errors.length === 0,
    spilled,
    before,
    view,
    problems,
    errors: errors.slice(0, 6),
    shot,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
} finally {
  await browser.close();
}
