import {
  ArrowUp,
  Bomb,
  CopyPlus,
  Feather,
  Minus,
  Palette,
  Plus,
  Snowflake,
  Sun,
  Weight,
} from "lucide-react";
import { ACTS, type Act } from "@/fidget/remote";

const ACT_META: Record<Act, { label: string; Icon: typeof Bomb }> = {
  explode: { label: "Explode", Icon: Bomb },
  grow: { label: "Grow", Icon: Plus },
  shrink: { label: "Shrink", Icon: Minus },
  duplicate: { label: "Duplicate", Icon: CopyPlus },
  glow: { label: "Glow", Icon: Sun },
  toss: { label: "Toss", Icon: ArrowUp },
  paint: { label: "Paint", Icon: Palette },
  float: { label: "Float", Icon: Feather },
  heavy: { label: "Heavy", Icon: Weight },
  freeze: { label: "Freeze", Icon: Snowflake },
};

export function ToyMenu({
  x,
  y,
  title,
  onAct,
  onClose,
}: {
  x: number;
  y: number;
  title: string;
  onAct: (op: Act) => void;
  onClose: () => void;
}) {
  const width = 220;
  const left = Math.max(8, Math.min(x, (typeof window === "undefined" ? 800 : window.innerWidth) - width - 8));
  const top = Math.max(8, y);
  return (
    <>
      <button type="button" className="fallroom-scrim" aria-label="Dismiss actions" onClick={onClose} />
      <div className="toy-menu" role="menu" aria-label={title} style={{ left, top }}>
        <p>{title}</p>
        {ACTS.map((op) => {
          const meta = ACT_META[op];
          return (
            <button key={op} type="button" role="menuitem" onClick={() => onAct(op)}>
              <meta.Icon size={16} />
              {meta.label}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function menuPoint(clientX: number, clientY: number) {
  const root = document.querySelector(".fallroom-root");
  const rect = root?.getBoundingClientRect();
  const scaleX = rect && rect.width > 0 && root ? root.clientWidth / rect.width : 1;
  const scaleY = rect && rect.height > 0 && root ? root.clientHeight / rect.height : 1;
  return {
    x: (clientX - (rect?.left ?? 0)) * scaleX,
    y: (clientY - (rect?.top ?? 0)) * scaleY,
  };
}
