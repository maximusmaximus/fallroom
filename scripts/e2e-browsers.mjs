import { chromium, firefox } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const url = process.argv[2] || "http://127.0.0.1:8080/";
mkdirSync("/workspace/screenshots", { recursive: true });

function pixels(buf, label) {
  const path = `/tmp/${label}.png`;
  writeFileSync(path, buf);
  const out = spawnSync("python3", ["-c", `
from PIL import Image
import sys
im = Image.open(sys.argv[1]).convert("RGB")
colors = im.getcolors(500000) or []
colors.sort(reverse=True)
uniq = len(colors)
top = colors[0][0] / max(1, im.size[0] * im.size[1])
print(f"{uniq} {top:.3f} {im.size[0]} {im.size[1]}")
`, path], { encoding: "utf8" });
  if (out.status !== 0) throw new Error(out.stderr || "pixel read failed");
  const [uniq, top, w, h] = out.stdout.trim().split(/\s+/).map(Number);
  return { uniq, top, w, h };
}

async function run(kind, browserType) {
  const browser = await browserType.launch({
    headless: kind !== "firefox",
    firefoxUserPrefs: {
      "webgl.force-enabled": true,
      "webgl.disabled": false,
      "webgl.enable-webgl2": true,
      "layers.acceleration.force-enabled": true,
    },
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (err) => errors.push(`page: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/favicon|Download the React DevTools|SameSite|grok_device_id|extensions\.js/i.test(text)) return;
    errors.push(`console: ${text}`);
  });
  const failed = [];
  page.on("requestfailed", (req) => {
    const fail = req.failure()?.errorText ?? "";
    if (/ERR_ABORTED|NS_BINDING_ABORTED/i.test(fail)) return;
    failed.push(`${req.url()} ${fail}`);
  });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForSelector("canvas", { state: "attached", timeout: 20000 });
  await page.waitForFunction(() => window.__qa && window.__qa.total() > 0, null, { timeout: 40000 });
  const early = pixels(await page.screenshot(), `${kind}-early`);
  await page.waitForTimeout(4500);
  const shot = `/workspace/screenshots/e2e-${kind}.png`;
  const settledBuf = await page.screenshot({ path: shot });
  const settled = pixels(settledBuf, `${kind}-settled`);
  const before = await page.evaluate(() => ({
    solids: window.__qa.solids(),
    total: window.__qa.total(),
    canvas: (() => {
      const c = document.querySelector("canvas");
      return { w: c.clientWidth, h: c.clientHeight, bw: c.width, bh: c.height };
    })(),
  }));
  await page.getByRole("button", { name: "Mute" }).click();
  await page.getByRole("button", { name: "About Fallroom" }).click();
  const dialog = await page.locator("[aria-label='Fallroom']").isVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  const dialogGone = !(await page.locator("[aria-label='Fallroom']").isVisible());
  await page.getByRole("button", { name: "Black background" }).click();
  await page.getByRole("button", { name: "Unmute" }).click();
  const audio = await page.evaluate(async () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    let rate = 0;
    let refused = false;
    try {
      const ctx = new Ctx({ sampleRate: 96000 });
      rate = ctx.sampleRate;
      await ctx.close();
    } catch {
      refused = true;
      try {
        const ctx = new Ctx();
        rate = ctx.sampleRate;
        await ctx.close();
      } catch {
        rate = 0;
      }
    }
    return { rate, refused };
  });
  await page.evaluate(() => window.__qa.explodeAll());
  await page.waitForFunction(() => window.__qa.solids() > 0, null, { timeout: 8000 });
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => ({
    solids: window.__qa.solids(),
    total: window.__qa.total(),
    canvas: (() => {
      const c = document.querySelector("canvas");
      return { w: c.clientWidth, h: c.clientHeight, bw: c.width, bh: c.height };
    })(),
  }));
  await page.locator("canvas").click({ position: { x: 200, y: 500 } });
  await page.waitForTimeout(400);
  const full = await page.evaluate(async () => {
    const root = document.documentElement;
    let result = "none";
    try {
      if (root.requestFullscreen) {
        await root.requestFullscreen();
        result = "standard";
      }
    } catch (err) {
      result = String(err && err.name || err);
    }
    const c = document.querySelector("canvas");
    return {
      result,
      full: Boolean(document.fullscreenElement),
      w: c.clientWidth,
      h: c.clientHeight,
      bw: c.width,
      bh: c.height,
    };
  });
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const mobileErrors = [];
  mobile.on("pageerror", (err) => mobileErrors.push(err.message));
  await mobile.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await mobile.waitForSelector("canvas", { state: "attached", timeout: 20000 });
  await mobile.waitForFunction(() => window.__qa && window.__qa.total() > 0, null, { timeout: 40000 });
  await mobile.waitForTimeout(1200);
  const mobileShot = await mobile.screenshot({ path: `/workspace/screenshots/e2e-${kind}-mobile.png` });
  const mobilePx = pixels(mobileShot, `${kind}-mobile`);
  const mobileSize = await mobile.evaluate(() => {
    const c = document.querySelector("canvas");
    return { w: c.clientWidth, h: c.clientHeight, bw: c.width, bh: c.height };
  });
  await browser.close();
  const problems = [];
  if (errors.length) problems.push(`errors ${errors.slice(0, 4).join(" | ")}`);
  if (failed.length) problems.push(`failed ${failed.slice(0, 3).join(" | ")}`);
  if (mobileErrors.length) problems.push(`mobile ${mobileErrors.slice(0, 3).join(" | ")}`);
  if (before.canvas.w < 100 || before.canvas.h < 100 || before.canvas.bw < 100) problems.push("canvas collapsed");
  if (settled.uniq < 30) problems.push(`flat picture uniq=${settled.uniq}`);
  if (early.uniq < 8) problems.push("early frame empty");
  if (!dialog || !dialogGone) problems.push(`info dialog open=${dialog} dismissed=${dialogGone}`);
  if (before.solids < 1) problems.push("no solids before explode");
  if (after.solids < 1) problems.push("no new batch after exploding all");
  if (after.canvas.w < 100 || after.canvas.h < 100) problems.push("canvas gone after explode");
  if (full.w < 100 || full.h < 100 || full.bw < 100) problems.push(`canvas gone after fullscreen ${JSON.stringify(full)}`);
  if (audio.rate < 8000) problems.push("audio context refused");
  if (mobileSize.w < 100 || mobileSize.h < 100) problems.push("mobile canvas collapsed");
  if (mobilePx.uniq < 20) problems.push(`mobile flat uniq=${mobilePx.uniq}`);
  return { kind, ok: problems.length === 0, problems, before, after, settled, early, full, audio, mobileSize, mobilePx };
}

const report = [];
for (const [kind, type] of [["chromium", chromium], ["firefox", firefox]]) {
  try {
    report.push(await run(kind, type));
  } catch (err) {
    report.push({ kind, ok: false, problems: [String(err && err.stack || err).split("\n").slice(0, 6).join(" | ")] });
  }
}
console.log(JSON.stringify(report, null, 2));
if (report.some((row) => !row.ok)) process.exit(1);
