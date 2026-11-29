import { mount } from "gss-lang";
import {
  ArrowUp,
  Bomb,
  CloudRain,
  CopyPlus,
  Expand,
  Feather,
  Magnet,
  Minus,
  Palette,
  Pause,
  Plus,
  Snowflake,
  Sun,
  Weight,
  Wind,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { KINDS, PIECE, sizeOf, type Kind } from "@/fidget/pieces";
import {
  ACTS,
  KIND_LABEL,
  SCENES,
  remoteSnapshot,
  subscribeRemote,
  type Act,
  type SceneAct,
} from "@/fidget/remote";
import { motionNeedsGesture, requestMotion } from "@/fidget/tilt";
import { usePairLink } from "@/fidget/use-link";

const SCENE_META: Record<SceneAct, { label: string; Icon: typeof Wind }> = {
  stir: { label: "Stir", Icon: Wind },
  burst: { label: "Burst", Icon: CloudRain },
  still: { label: "Still", Icon: Pause },
  gather: { label: "Gather", Icon: Magnet },
  scatter: { label: "Scatter", Icon: Expand },
};

const ACT_META: Record<Act, { label: string; Icon: typeof Bomb }> = {
  explode: { label: "Explode", Icon: Bomb },
  duplicate: { label: "Duplicate", Icon: CopyPlus },
  glow: { label: "Glow", Icon: Sun },
  grow: { label: "Grow", Icon: Plus },
  shrink: { label: "Shrink", Icon: Minus },
  toss: { label: "Toss", Icon: ArrowUp },
  paint: { label: "Paint", Icon: Palette },
  float: { label: "Float", Icon: Feather },
  heavy: { label: "Heavy", Icon: Weight },
  freeze: { label: "Freeze", Icon: Snowflake },
};

function ShapePreview({ kind }: { kind: Kind }) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    host.replaceChildren(canvas);
    const piece = PIECE[kind];
    const source = `@scene { ${piece.tag}#shape; }
#shape {
  translate: 0 0.7 0;
  ${sizeOf(kind, 0.42)}
  color: ${piece.paint ?? piece.color};
  material: ${piece.material};
}
scene {
  floor: none;
  background: #f4efe6;
  ambient: 0.55 #f6f1e8;
  light: 30deg 58deg #fff8ee 1.3;
  shadows: none;
  camera-distance: 4.2;
  camera-target: 0 0.7 0;
  camera-angle: 24deg 16deg;
}`;
    let view: { destroy(): void } | null = null;
    try {
      view = mount(canvas, source, { controls: false });
    } catch {
      view = null;
    }
    return () => {
      view?.destroy();
      canvas.remove();
    };
  }, [kind]);
  return <div ref={hostRef} style={{ width: "100%", height: "100%" }} />;
}

export function Pad({ code, onLeave }: { code: string; onLeave: () => void }) {
  const { phase, failed, send } = usePairLink("pad", code);
  const snap = useSyncExternalStore(subscribeRemote, remoteSnapshot, remoteSnapshot);
  const [kind, setKind] = useState<Kind | null>(null);
  const [pickedId, setPickedId] = useState(-1);
  const [motionAsk, setMotionAsk] = useState(false);
  const angles = useRef({ roll: 0, pitch: 0, x: 0, y: -1, z: 0, vector: false, dirty: false });
  const bead = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches && motionNeedsGesture()) setMotionAsk(true);
  }, []);

  useEffect(() => {
    let motionAt = 0;
    const setVec = (x: number, y: number, z: number) => {
      const len = Math.hypot(x, y, z) || 1;
      angles.current.x = x / len;
      angles.current.y = y / len;
      angles.current.z = z / len;
      angles.current.vector = true;
      angles.current.roll = Math.max(-Math.PI, Math.min(Math.PI, Math.asin(Math.max(-1, Math.min(1, angles.current.x)))));
      angles.current.pitch = Math.max(-Math.PI, Math.min(Math.PI, Math.asin(Math.max(-1, Math.min(1, angles.current.z)))));
      angles.current.dirty = true;
      if (bead.current) {
        bead.current.style.transform = `translate(${angles.current.x * 46}px, ${-angles.current.y * 36}px)`;
      }
    };
    const onMotion = (event: DeviceMotionEvent) => {
      const g = event.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null || g.z == null) return;
      const len = Math.hypot(g.x, g.y, g.z);
      if (len < 4 || len > 24) return;
      motionAt = performance.now();
      setVec(-g.x, -g.y, -g.z);
    };
    const onDevice = (event: DeviceOrientationEvent) => {
      if (performance.now() - motionAt < 400) return;
      if (event.beta == null || event.gamma == null) return;
      const beta = (event.beta * Math.PI) / 180;
      const gamma = (event.gamma * Math.PI) / 180;
      setVec(Math.sin(gamma), -Math.cos(gamma) * Math.sin(beta), -Math.cos(gamma) * Math.cos(beta));
    };
    window.addEventListener("devicemotion", onMotion);
    window.addEventListener("deviceorientation", onDevice);
    return () => {
      window.removeEventListener("devicemotion", onMotion);
      window.removeEventListener("deviceorientation", onDevice);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 50 || !angles.current.dirty) return;
      last = now;
      angles.current.dirty = false;
      send({
        t: "gyro",
        roll: angles.current.roll,
        pitch: angles.current.pitch,
        x: angles.current.x,
        y: angles.current.y,
        z: angles.current.z,
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [send]);

  const allowTilt = () => {
    void requestMotion().then((ok) => {
      if (ok) setMotionAsk(false);
    });
  };

  const pickKind = (next: Kind) => {
    setKind(next);
    setPickedId(-1);
    send({ t: "select", kind: next, id: -1 });
  };

  const pickLive = (id: number, next: Kind) => {
    setKind(next);
    setPickedId(id);
    send({ t: "select", kind: next, id });
  };

  const act = (op: Act) => {
    if (!kind) return;
    send({ t: "act", op, kind, id: pickedId });
  };

  const status =
    phase === "down"
      ? "The link line is down. Leave and try the code again."
      : failed
        ? "This phone cannot reach the desktop directly. Same Wi-Fi, then pair again."
        : phase === "live"
          ? "Linked. Tilt moves the pieces. This screen stays the controls."
          : "Looking for that desktop. The code has to match the room.";

  return (
    <div className="pad-wrap">
      <div className="pad">
        <header className="pad-head">
          <p className="pad-kicker">Fallroom</p>
          <h1>{phase === "live" ? "Phone controls" : "Linking"}</h1>
          <p>{status}</p>
        </header>

        <div className="pad-level" aria-hidden="true">
          <span ref={bead} />
        </div>

        {motionAsk ? (
          <button type="button" className="pad-allow" onClick={allowTilt}>
            Allow tilt
          </button>
        ) : null}

        <section>
          <h2>The room</h2>
          <div className="pad-grid">
            {SCENES.map((op) => {
              const meta = SCENE_META[op];
              return (
                <button key={op} type="button" onClick={() => send({ t: "scene", op })}>
                  <meta.Icon size={18} />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </section>

        {kind ? (
          <section className="pad-stage">
            <div className="pad-canvas">
              <ShapePreview kind={kind} />
            </div>
            <h2>{KIND_LABEL[kind]}</h2>
            <div className="pad-grid">
              {ACTS.map((op) => {
                const meta = ACT_META[op];
                return (
                  <button key={op} type="button" onClick={() => act(op)}>
                    <meta.Icon size={18} />
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <section>
          <h2>{kind ? "Change shape" : "Shapes"}</h2>
          <div className="pad-shapes">
            {KINDS.map((item) => (
              <button key={item} type="button" aria-pressed={kind === item} onClick={() => pickKind(item)}>
                <i data-shape={item} style={{ background: PIECE[item].color }} />
                {KIND_LABEL[item]}
              </button>
            ))}
          </div>
        </section>

        {snap.roster.length > 0 ? (
          <section>
            <h2>Already in the room</h2>
            <div className="pad-live">
              {snap.roster.map((toy) => (
                <button
                  key={toy.id}
                  type="button"
                  aria-pressed={pickedId === toy.id}
                  onClick={() => pickLive(toy.id, toy.kind)}
                >
                  <i style={{ background: toy.color }} />
                  {KIND_LABEL[toy.kind]}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <footer className="pad-foot">
          <p className="fallroom-credit">
            made in SF with {"<3"} by{" "}
            <a href="https://maxi.grok.me" target="_blank" rel="noreferrer">
              maxi.grok.me
            </a>{" "}
            and with{" "}
            <a href="https://www.gss-lang.dev/" target="_blank" rel="noreferrer">
              GSS
            </a>
          </p>
          <button type="button" className="pad-leave" onClick={onLeave}>
            Leave
          </button>
        </footer>
      </div>
    </div>
  );
}
