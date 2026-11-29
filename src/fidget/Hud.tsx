import { useEffect, useMemo, useState } from "react";
import { Gamepad2, Hand, Info, Keyboard, Link2, Moon, MousePointer2, MoveHorizontal, Smartphone, Sun, Volume2, VolumeX } from "lucide-react";
import { groupConstraints, solveChrome, type Insets } from "@/fidget/gss";
import type { Tier } from "@/fidget/quality";
import type { LinkPhase } from "@/fidget/use-link";
import { normalizeCode } from "@/fidget/remote";

type Props = {
  muted: boolean;
  onToggleMute: () => void;
  motion: boolean;
  onMotion: () => void;
  tier: Tier;
  sampleRate: number;
  voices: number;
  host: boolean;
  linkPhase: LinkPhase;
  linkFailed: boolean;
  pairCode: string;
  dark: boolean;
  onToggleDark: () => void;
  onStartPair: () => void;
  onEndPair: () => void;
  onJoin: (code: string) => void;
};

function readInsets(el: Element): Insets {
  const cs = getComputedStyle(el);
  const num = (name: string) => {
    const n = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(n) ? n : 0;
  };
  return {
    top: num("--safe-top"),
    right: num("--safe-right"),
    bottom: num("--safe-bottom"),
    left: num("--safe-left"),
  };
}

export function Hud({
  muted,
  onToggleMute,
  motion,
  onMotion,
  tier,
  sampleRate,
  voices,
  host,
  linkPhase,
  linkFailed,
  pairCode,
  dark,
  onToggleDark,
  onStartPair,
  onEndPair,
  onJoin,
}: Props) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<"pair" | "control" | null>(null);
  const [draft, setDraft] = useState("");
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [insets, setInsets] = useState<Insets>({ top: 0, right: 0, bottom: 0, left: 0 });
  const [logOn, setLogOn] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    const measure = () => {
      const node = document.querySelector(".fallroom-root");
      setSize({
        w: node?.clientWidth || window.innerWidth,
        h: node?.clientHeight || window.innerHeight,
      });
      if (node) setInsets(readInsets(node));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    const sync = () => setLogOn(new URLSearchParams(window.location.search).get("log") === "1");
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    if (!logOn) return;
    const onClick = (event: MouseEvent) => {
      if (!event.altKey) return;
      const node = (event.target as Element | null)?.closest?.("[data-gss]");
      setFocus(node?.getAttribute("data-gss") ?? null);
    };
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, [logOn]);

  useEffect(() => {
    if (!open && !sheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      setSheet(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, sheet]);

  const chrome = useMemo(
    () =>
      solveChrome({
        width: size.w,
        height: size.h,
        insets,
        panel: open,
        log: logOn,
        motion,
      }),
    [size, insets, open, logOn, motion],
  );

  const groups = useMemo(() => groupConstraints(chrome.constraints, focus), [chrome.constraints, focus]);
  const box = (b: { left: number; top: number; width: number; height: number }) => ({
    left: b.left,
    top: b.top,
    width: b.width,
    height: b.height,
  });

  return (
    <>
      <button
        type="button"
        className="fallroom-btn"
        data-gss="mute"
        style={box(chrome.mute)}
        aria-pressed={muted}
        aria-label={muted ? "Unmute" : "Mute"}
        onClick={onToggleMute}
      >
        {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>
      <button
        type="button"
        className="fallroom-btn"
        data-gss="theme"
        style={box(chrome.theme)}
        aria-pressed={dark}
        aria-label={dark ? "White background" : "Black background"}
        onClick={onToggleDark}
      >
        {dark ? <Sun size={20} /> : <Moon size={20} />}
      </button>
      <button
        type="button"
        className={linkPhase === "live" ? "fallroom-btn fallroom-btn-live" : "fallroom-btn"}
        data-gss="pair"
        style={box(chrome.pair)}
        aria-expanded={sheet !== null}
        aria-label={host ? "Pair a viewport" : "Pair a viewport"}
        onClick={() => {
          setOpen(false);
          onStartPair();
          setSheet((current) => (current ? null : "pair"));
        }}
      >
        {host ? <Link2 size={20} /> : <Gamepad2 size={20} />}
      </button>
      <button
        type="button"
        className="fallroom-btn"
        data-gss="info"
        style={box(chrome.info)}
        aria-expanded={open}
        aria-label="About Fallroom"
        onClick={() => {
          setSheet(null);
          setOpen((value) => !value);
        }}
      >
        <Info size={20} />
      </button>
      {chrome.motion ? (
        <button
          type="button"
          className="fallroom-btn"
          data-gss="motion"
          style={box(chrome.motion)}
          aria-label="Use device motion"
          onClick={onMotion}
        >
          <Smartphone size={20} />
        </button>
      ) : null}
      {open || sheet ? (
        <button
          type="button"
          className="fallroom-scrim"
          aria-label="Dismiss"
          onClick={() => {
            setOpen(false);
            setSheet(null);
          }}
        />
      ) : null}
      {sheet === "pair" ? (
        <div className="fallroom-sheet" role="dialog" aria-modal="true" aria-label="Pair a viewport">
          <h2>Pair a viewport</h2>
          <p>
            This screen is the room. The other viewport becomes the controls. Once they connect, this view locks horizontal and the buttons on a desktop go away.
          </p>
          <p className="fallroom-code">{pairCode || "····"}</p>
          <p>
            {linkPhase === "live"
              ? "Linked. The other screen tilts the pile. Tap a piece there for grow, shrink, or explode."
              : linkFailed
                ? "The other browser cannot reach this one directly. Same Wi-Fi, then end the link and pair again."
                : "On the other screen, open Fallroom, tap the link, and enter this code."}
          </p>
          <form
            className="fallroom-join"
            onSubmit={(event) => {
              event.preventDefault();
              const next = normalizeCode(draft);
              if (next.length === 4) onJoin(next);
            }}
          >
            <p>Or pair this screen to another room. The toys here hide and only the controls stay.</p>
            <input
              className="fallroom-code-input"
              value={draft}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={4}
              aria-label="Code from the other viewport"
              placeholder="CODE"
              onChange={(event) => setDraft(normalizeCode(event.target.value))}
            />
            <button type="submit" className="primary" disabled={normalizeCode(draft).length < 4}>
              Pair to that room
            </button>
          </form>
          <div className="fallroom-sheet-actions">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(pairCode);
              }}
            >
              Copy code
            </button>
            <button type="button" onClick={onEndPair}>
              End link
            </button>
          </div>
        </div>
      ) : null}
      {chrome.panel ? (
        <div
          className="fallroom-panel"
          data-gss="panel"
          role="dialog"
          aria-modal="true"
          aria-label="Fallroom"
          style={{ left: chrome.panel.left, top: chrome.panel.top, width: chrome.panel.width }}
        >
          <ul className="fallroom-legend">
            <li>
              <span className="fallroom-legend-icons">
                <MousePointer2 size={18} />
                <Smartphone size={18} />
              </span>
              Tilt
            </li>
            <li>
              <Hand size={20} />
              Hold
            </li>
            <li>
              <Keyboard size={20} />
              Tab
            </li>
            <li>
              <MoveHorizontal size={20} />
              Flick
            </li>
          </ul>
          <p className="fallroom-note">
            three.js opens first. Pop a glass or jelly ball and its volume falls in as liquid. The surface sloshes with the tilt and settles level, deeper on the low side. GSS is the glass shader of the smaller set.
          </p>
          <p className="fallroom-credit">
            made in SF with {"<3"} by <a href="https://maxi.grok.me" target="_blank" rel="noreferrer">
                maxi.grok.me
              </a>{" "}
              and with{" "}
              <a
                href="https://www.gss-lang.dev/"
                target="_blank"
                rel="noreferrer"
                title="GSS — GPU Style Sheets"
              >
                GSS
              </a>
          </p>
        </div>
      ) : null}
      {chrome.log ? (
        <div className="fallroom-log" data-gss="log" style={box(chrome.log)}>
          <h2>
            GSS log · {groups.length} {groups.length === 1 ? "group" : "groups"}
            {focus ? ` · ${focus}` : ""}
          </h2>
          <p>
            tier {tier} · {voices} voices · {sampleRate} Hz · alt-click an element
          </p>
          <p>
            <a href="https://www.gss-lang.dev/" target="_blank" rel="noreferrer">
              gss-lang.dev
            </a>
          </p>
          {groups.map(([property, rows]) => (
            <section key={property}>
              <p>
                {property} ({rows.length})
              </p>
              {rows.map((row) => (
                <p key={row.id}>
                  {row.expr} = {row.value}
                </p>
              ))}
            </section>
          ))}
        </div>
      ) : null}
    </>
  );
}
