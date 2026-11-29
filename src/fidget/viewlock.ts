/** Phone stays portrait until a room is paired. A linked viewport locks horizontal. */

export type LockedView = {
  portrait: boolean;
};

let desktop: LockedView | null = null;
let pairedLandscape = false;

function phone(): boolean {
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height, 1);
  return window.matchMedia("(pointer: coarse)").matches && short / long < 0.72;
}

/** A live pair forces landscape so tilt moves the pile and not the page. */
export function setPairLandscape(on: boolean) {
  pairedLandscape = on;
  if (!on) desktop = null;
}

export function captureView(): LockedView {
  if (pairedLandscape) {
    document.documentElement.dataset.lock = "landscape";
    return { portrait: false };
  }
  if (phone()) {
    document.documentElement.dataset.lock = "portrait";
    return { portrait: true };
  }
  if (!desktop) {
    desktop = { portrait: window.innerHeight >= window.innerWidth };
  }
  document.documentElement.dataset.lock = desktop.portrait ? "portrait" : "landscape";
  return desktop;
}

export function lockedPortrait(): boolean {
  return captureView().portrait;
}

export function lockedSize(): { w: number; h: number } {
  const view = captureView();
  const w = window.innerWidth;
  const h = window.innerHeight;
  const portraitWindow = h >= w;
  if (view.portrait === portraitWindow) return { w, h };
  return view.portrait
    ? { w: Math.min(w, h), h: Math.max(w, h) }
    : { w: Math.max(w, h), h: Math.min(w, h) };
}

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
};

function fullscreenElement(): Element | null {
  const doc = document as FullscreenDoc;
  return document.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || null;
}

export async function tryLockOrientation(portrait: boolean) {
  const name = portrait ? "portrait-primary" : "landscape-primary";
  const root = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
    mozRequestFullScreen?: () => Promise<void> | void;
  };
  if (!fullscreenElement()) {
    const ask =
      root.requestFullscreen?.bind(root) ??
      root.webkitRequestFullscreen?.bind(root) ??
      root.mozRequestFullScreen?.bind(root);
    if (ask) {
      try {
        await ask();
      } catch {
        /* The browser only allows this from a tap. */
      }
    }
  }
  const orientation = screen.orientation as (ScreenOrientation & { lock?: (orientation: string) => Promise<void> }) | undefined;
  if (typeof orientation?.lock !== "function") return;
  try {
    await orientation.lock(name);
  } catch {
    /* Lock is refused until fullscreen is actually showing. */
  }
}

/** Fill the screen. Never rotate — a tilt must not turn the browser view. */
export function applyVisualLock(root: HTMLElement) {
  const view = captureView();
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w < 2 || h < 2) return;
  root.style.position = "fixed";
  root.style.margin = "0";
  root.style.overflow = "hidden";
  root.style.transformOrigin = "center center";
  document.documentElement.style.overflow = "hidden";
  document.body.style.overflow = "hidden";
  const doc = document as FullscreenDoc;
  const fullscreen = fullscreenElement() != null || doc.webkitFullscreenElement != null;
  if (fullscreen || view.portrait === h >= w) {
    root.style.inset = "0";
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.top = "0";
    root.style.left = "0";
    root.style.right = "0";
    root.style.bottom = "0";
    root.style.transform = "none";
    return;
  }
  const stageW = view.portrait ? Math.min(w, h) : Math.max(w, h);
  const stageH = view.portrait ? Math.max(w, h) : Math.min(w, h);
  const scale = Math.min(w / stageW, h / stageH);
  if (!Number.isFinite(scale) || scale < 0.05) return;
  root.style.right = "auto";
  root.style.bottom = "auto";
  root.style.width = `${stageW}px`;
  root.style.height = `${stageH}px`;
  root.style.top = "50%";
  root.style.left = "50%";
  root.style.transform = `translate(-50%, -50%) scale(${scale})`;
}
