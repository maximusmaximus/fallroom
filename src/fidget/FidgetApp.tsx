import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { audio } from "@/fidget/audio";
import { Hud } from "@/fidget/Hud";
import { detectDevice, profile, stepTier, type Tier } from "@/fidget/quality";
import { KIND_LABEL, makeCode, normalizeCode, type Act } from "@/fidget/remote";
import { performAct, type World } from "@/fidget/sim";
import { menuPoint, ToyMenu } from "@/fidget/ToyMenu";
import { bindTilt, motionNeedsGesture, requestMotion } from "@/fidget/tilt";
import { usePairLink } from "@/fidget/use-link";
import { applyVisualLock, captureView, lockedSize, setPairLandscape, tryLockOrientation } from "@/fidget/viewlock";

const MeshStage = lazy(() => import("@/fidget/MeshStage").then((mod) => ({ default: mod.MeshStage })));
const WorldStage = lazy(() => import("@/fidget/WorldStage").then((mod) => ({ default: mod.WorldStage })));
const Pad = lazy(() => import("@/fidget/Pad").then((mod) => ({ default: mod.Pad })));

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* Private browsing / sandboxed storage */
  }
}

class ViewBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }

  render() {
    if (this.state.message) return <p className="fallroom-error">{this.state.message}</p>;
    return this.props.children;
  }
}

export function FidgetApp() {
  const device = useMemo(() => detectDevice(), []);
  const ceiling: Tier = device.software ? "low" : "ultra";
  const [tier, setTier] = useState<Tier>(device.tier);
  const lock = captureView();
  const [vp, setVp] = useState(() => lockedSize());
  const [muted, setMuted] = useState(() => readStorage("fallroom-muted") === "1");
  const [dark, setDark] = useState(() => readStorage("fallroom-dark") === "1");
  const [motion, setMotion] = useState(false);
  const [rate, setRate] = useState(profile(device.tier).sampleRate);
  const [host] = useState(() => !window.matchMedia("(pointer: coarse)").matches && window.innerWidth >= 900);
  const initialPad = useMemo(() => normalizeCode(new URLSearchParams(window.location.search).get("pad") ?? ""), []);
  const [mode, setMode] = useState<"room" | "pad">(initialPad.length === 4 ? "pad" : "room");
  const [live, setLive] = useState(false);
  const [out, setOut] = useState(0);
  const worldRef = useRef<World | null>(null);
  const menuRef = useRef<(id: number, x: number, y: number) => void>(undefined);
  const surveyStopRef = useRef<(() => void) | null>(null);
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null);
  const [pairCode, setPairCode] = useState(initialPad);
  const linkRole = mode === "pad" ? null : pairCode.length === 4 ? "host" : null;
  const link = usePairLink(linkRole, pairCode);
  const linked = mode === "pad" || link.phase === "live";
  const deskQuiet = host && mode === "room" && link.phase === "live";

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const root = document.querySelector(".fallroom-root");
    if (root instanceof HTMLElement) root.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  useEffect(() => {
    audio.configure(tier);
    setRate(audio.ctx?.sampleRate ?? profile(tier).sampleRate);
  }, [tier]);

  useEffect(() => {
    return () => {
      surveyStopRef.current?.();
      surveyStopRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches && motionNeedsGesture()) setMotion(true);
    if (readStorage("fallroom-muted") === "1") {
      audio.setMuted(true);
    }
    const unbind = bindTilt(window);
    const unlock = () => {
      audio.unlock();
      setRate(audio.sampleRate());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") audio.unlock();
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", onVisible);
    const rootOf = () => document.querySelector(".fallroom-root");
    const measure = () => {
      const root = rootOf();
      if (!(root instanceof HTMLElement)) return false;
      applyVisualLock(root);
      const cw = root.clientWidth;
      const ch = root.clientHeight;
      if (cw < 2 || ch < 2) return false;
      const size = lockedSize();
      if (captureView().portrait && cw > ch) setVp(size);
      else setVp({ w: cw, h: ch });
      return true;
    };
    const onResize = () => {
      measure();
    };
    measure();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    screen.orientation?.addEventListener("change", onResize);
    const onFull = () => {
      requestAnimationFrame(() => measure());
    };
    document.addEventListener("fullscreenchange", onFull);
    document.addEventListener("webkitfullscreenchange", onFull);
    return () => {
      unbind();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      screen.orientation?.removeEventListener("change", onResize);
      document.removeEventListener("fullscreenchange", onFull);
      document.removeEventListener("webkitfullscreenchange", onFull);
      document.body.style.cursor = "";
    };
  }, []);

  useEffect(() => {
    setPairLandscape(linked);
    const root = document.querySelector(".fallroom-root");
    if (root instanceof HTMLElement) applyVisualLock(root);
    if (linked) {
      void tryLockOrientation(false).finally(() => {
        const node = document.querySelector(".fallroom-root");
        if (node instanceof HTMLElement) applyVisualLock(node);
        setVp(lockedSize());
      });
    }
    setMenu(null);
  }, [linked]);

  const openMenu = useCallback((id: number, x: number, y: number) => {
    setMenu({ id, ...menuPoint(x, y) });
  }, []);
  menuRef.current = openMenu;

  const onLanded = useCallback(() => {
    const root = document.querySelector(".fallroom-root");
    if (root instanceof HTMLElement) applyVisualLock(root);
  }, []);

  const onFps = useCallback(
    (fps: number) => {
      setTier((current) => {
        if (fps < 36) return stepTier(current, -1, ceiling);
        if (fps > 57) return stepTier(current, 1, ceiling);
        return current;
      });
      const n = worldRef.current?.escaped?.length ?? 0;
      setOut((current) => (current === n ? current : n));
    },
    [ceiling],
  );

  const toggleMute = () => {
    audio.unlock();
    setMuted((current) => {
      const next = !current;
      audio.setMuted(next);
      writeStorage("fallroom-muted", next ? "1" : "0");
      setRate(audio.sampleRate());
      return next;
    });
  };

  const enableMotion = () => {
    audio.unlock();
    void requestMotion().then((ok) => {
      if (ok) setMotion(false);
    });
  };

  const joinPad = (code: string) => {
    const next = normalizeCode(code);
    if (next.length < 4) return;
    const url = new URL(window.location.href);
    url.searchParams.set("pad", next);
    window.history.replaceState({}, "", url);
    setPairCode(next);
    setMode("pad");
  };

  const leavePad = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("pad");
    window.history.replaceState({}, "", url);
    setPairCode("");
    setMode("room");
  };

  /** Start camera survey on explicit user tap (never cold-prompt on initial page load). */
  const chooseLive = () => {
    audio.unlock();
    void requestMotion();
    if (!live) {
      void import("@/fidget/survey").then((mod) => {
        if (!surveyStopRef.current) {
          surveyStopRef.current = mod.startSurvey();
        } else {
          mod.refreshSurvey();
        }
      });
    }
    setLive((current) => !current);
  };

  const runMenu = (op: Act) => {
    const world = worldRef.current;
    if (world && menu) performAct(world, op, menu.id);
    setMenu(null);
  };

  const menuTitle = () => {
    const body = worldRef.current?.bodies.find((item) => item.id === menu?.id);
    return body ? KIND_LABEL[body.kind] : "This piece";
  };

  if (mode === "pad") {
    return (
      <Suspense fallback={<div className="fallroom-boot" />}>
        <Pad code={pairCode} onLeave={leavePad} />
      </Suspense>
    );
  }

  return (
    <>
      <ViewBoundary key={live ? "live" : "room"}>
        {live ? (
          <Suspense fallback={<div className="fallroom-boot" />}>
            <WorldStage width={vp.w} height={vp.h} onFps={onFps} worldRef={worldRef} />
          </Suspense>
        ) : (
          <Suspense fallback={<div className="fallroom-boot" />}>
            <MeshStage
              dark={dark}
              width={vp.w}
              height={vp.h}
              onLanded={onLanded}
              onFps={onFps}
              worldRef={worldRef}
              menuRef={menuRef}
            />
          </Suspense>
        )}
      </ViewBoundary>
      {deskQuiet ? (
        <button type="button" className="fallroom-endlink" onClick={() => setPairCode("")}>
          End link
        </button>
      ) : (
        <>
          <div className="engine-switch" role="group" aria-label="View">
            <button
              type="button"
              aria-pressed={!live}
              onClick={() => {
                setLive(false);
              }}
            >
              Room
            </button>
            <button type="button" aria-pressed={live} onClick={chooseLive}>
              Camera{out > 0 ? ` ${out}` : ""}
            </button>
          </div>
          <Hud
            muted={muted}
            onToggleMute={toggleMute}
            motion={motion}
            onMotion={enableMotion}
            tier={tier}
            sampleRate={rate}
            voices={profile(tier).voices}
            host={host}
            linkPhase={link.phase}
            linkFailed={link.failed}
            pairCode={pairCode}
            dark={dark}
            onToggleDark={() => {
              setDark((current) => {
                const next = !current;
                writeStorage("fallroom-dark", next ? "1" : "0");
                return next;
              });
            }}
            onStartPair={() => {
              setPairCode((current) => (current.length === 4 ? current : makeCode()));
            }}
            onEndPair={() => setPairCode("")}
            onJoin={joinPad}
          />
        </>
      )}
      {menu ? <ToyMenu x={menu.x} y={menu.y} title={menuTitle()} onAct={runMenu} onClose={() => setMenu(null)} /> : null}
      <span className="gss-dpr" data-lock={lock.portrait ? "portrait" : "landscape"} />
    </>
  );
}
