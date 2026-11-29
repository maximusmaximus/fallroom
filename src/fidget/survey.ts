import * as THREE from "three";
import { askCamera, bindGlance, cameraRequest, glance } from "@/fidget/glance";
import { EYE, LIVE_FOV, armSceneGate, lockedSurfaces, reopenScene, sceneLocked, setCameraPicture, setSurfaces, type Surf } from "@/fidget/outside";
import { readSurfaces, type Look } from "@/fidget/probe";
import { absorb, resetModel } from "@/fidget/reconstruct";
import { tilt } from "@/fidget/tilt";

const video = document.createElement("video");
const scratch = document.createElement("canvas");

video.muted = true;
video.playsInline = true;
video.autoplay = true;
video.setAttribute("playsinline", "");
video.style.cssText =
  "position:fixed;left:0;top:0;width:160px;height:120px;opacity:0.02;pointer-events:none;z-index:0;object-fit:cover";

let started = false;
let raf = 0;
let sampleAt = 0;
let source: "camera" | "off" = "off";
let stream: MediaStream | null = null;
let unbind = () => {};
const listeners = new Set<() => void>();

export function surveyPicture(): HTMLVideoElement | null {
  const live = video.readyState >= 2 && video.videoWidth > 2;
  return live ? video : null;
}

export function surveySource() {
  return source;
}

export function surveyStream() {
  return stream;
}

export function onSurvey(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn();
}

function surveyLook(): Look {
  const euler = new THREE.Euler();
  const q = new THREE.Quaternion();
  if (glance.active) {
    euler.set(glance.beta, glance.alpha, -glance.gamma, "YXZ");
    q.setFromEuler(euler);
    q.multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -glance.orient));
  } else if (!glance.active && source === "camera") {
    euler.set(-0.62 + tilt.smoothPitch * 0.28, 0, -tilt.smoothRoll * 0.32, "YXZ");
    q.setFromEuler(euler);
  } else {
    euler.set(-0.62, 0, 0, "YXZ");
    q.setFromEuler(euler);
  }
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const r = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  return {
    cx: EYE.x,
    cy: EYE.y,
    cz: EYE.z,
    fx: f.x,
    fy: f.y,
    fz: f.z,
    ux: u.x,
    uy: u.y,
    uz: u.z,
    rx: r.x,
    ry: r.y,
    rz: r.z,
    fov: LIVE_FOV,
  };
}

function attach(next: MediaStream | null) {
  if (!started || !next) return;
  stream = next;
  video.srcObject = next;
  void video.play().catch(() => {});
  emit();
}

function requestLens() {
  askCamera();
  void cameraRequest()?.then(attach);
}

function sample(el: HTMLVideoElement | HTMLCanvasElement, aspect: number) {
  const sw = el instanceof HTMLVideoElement ? el.videoWidth : el.width;
  const sh = el instanceof HTMLVideoElement ? el.videoHeight : el.height;
  if (sw < 3 || sh < 3) return null;
  const long = 192;
  const dw = aspect >= 1 ? long : Math.max(48, Math.round(long * aspect));
  const dh = aspect >= 1 ? Math.max(48, Math.round(long / aspect)) : long;
  scratch.width = dw;
  scratch.height = dh;
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const sr = sw / sh;
  let sx = 0;
  let sy = 0;
  let cw = sw;
  let ch = sh;
  if (sr > aspect + 0.01) {
    cw = sh * aspect;
    sx = (sw - cw) * 0.5;
  } else if (sr + 0.01 < aspect) {
    ch = sw / aspect;
    sy = (sh - ch) * 0.5;
  }
  ctx.drawImage(el, sx, sy, cw, ch, 0, 0, dw, dh);
  return ctx.getImageData(0, 0, dw, dh);
}

function merge(base: Surf[], extra: Surf[]) {
  const out = base.slice();
  for (const surf of extra) {
    const twin = out.some(
      (other) =>
        other.kind === "table" &&
        Math.hypot(other.x - surf.x, other.z - surf.z) < 0.3 &&
        Math.abs(other.y + other.hy - (surf.y + surf.hy)) < 0.12,
    );
    if (!twin) out.push(surf);
  }
  return out;
}

function tick(now: number) {
  if (!document.hidden && now - sampleAt > 110) {
    sampleAt = now;
    const live = video.readyState >= 2 && video.videoWidth > 2;
    if (!live) {
      if (source === "camera") {
        source = "off";
        setCameraPicture(false);
        emit();
      }
    } else {
      if (source !== "camera") {
        source = "camera";
        setCameraPicture(true);
        resetModel();
        if (sceneLocked()) reopenScene();
        emit();
      }
      const aspect = Math.max(2, window.innerWidth) / Math.max(2, window.innerHeight);
      const shot = sample(video, aspect);
      if (shot) {
        const look = surveyLook();
        const base = readSurfaces(shot.data, shot.width, shot.height, look, now);
        const extra = absorb(shot.data, shot.width, shot.height, look, now);
        setSurfaces(lockedSurfaces(merge(base, extra), { x: look.fx, y: look.fy, z: look.fz }));
      }
    }
  }
  raf = requestAnimationFrame(tick);
}

/** Ask again from a user gesture when the first request never started. */
export function refreshSurvey() {
  if (!started || source === "camera") return;
  requestLens();
}

/** Start reading the room before any toy leaves the door. */
export function startSurvey() {
  if (started) return stopSurvey;
  started = true;
  if (!video.isConnected) document.body.appendChild(video);
  armSceneGate(true);
  unbind = bindGlance(window);
  requestLens();
  const retry = () => {
    if (source === "camera") return;
    requestLens();
  };
  window.addEventListener("pointerdown", retry, { once: true });
  raf = requestAnimationFrame(tick);
  return stopSurvey;
}

function stopSurvey() {
  if (!started) return;
  started = false;
  cancelAnimationFrame(raf);
  unbind();
  unbind = () => {};
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  source = "off";
  resetModel();
  armSceneGate(false);
}
