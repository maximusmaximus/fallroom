import { tilt } from "@/fidget/tilt";

const HOLD_MS = 850;

export const gesture = {
  id: -1,
  from: 0,
  active: false,
  popped: false,
  releaseScale: 1,
  releasedAt: 0,
  returning: false,
};

export const focus = {
  ids: [] as number[],
  selected: -1,
  impulse: null as null | { id: number; x: number; y: number; z: number },
};

export function holdMs() {
  return HOLD_MS;
}

export function beginHold(id: number) {
  gesture.id = id;
  gesture.from = performance.now();
  gesture.active = true;
  gesture.popped = false;
  gesture.returning = false;
  tilt.freeze = true;
}

export function endHold() {
  tilt.freeze = false;
  if (!gesture.active || gesture.popped) return;
  const t = Math.min(1, (performance.now() - gesture.from) / HOLD_MS);
  const k = t * t * (3 - 2 * t);
  gesture.active = false;
  gesture.releaseScale = 1 + 0.2 * k;
  gesture.releasedAt = performance.now();
  gesture.returning = true;
}

/** Pointer moved enough to throw instead of pop. Keeps the grab id. */
export function cancelHold() {
  gesture.active = false;
  gesture.returning = false;
  gesture.popped = false;
}

export function finishGesture() {
  gesture.active = false;
  gesture.returning = false;
  gesture.popped = false;
  gesture.id = -1;
  tilt.freeze = false;
}

export function markPopped() {
  gesture.active = false;
  gesture.popped = true;
  gesture.returning = false;
  gesture.id = -1;
  tilt.freeze = false;
}

export function setRoster(ids: number[]) {
  focus.ids = ids;
  if (focus.selected !== -1 && !ids.includes(focus.selected)) focus.selected = -1;
}

export function selectToy(id: number) {
  focus.selected = id;
}

export function cycleFocus(dir: 1 | -1) {
  const ids = focus.ids;
  const n = ids.length;
  if (!n) return;
  let i = ids.indexOf(focus.selected);
  if (i < 0) i = dir > 0 ? n : -1;
  focus.selected = ids[(i + dir + n) % n];
}

export function queueFlick(id: number, x: number, y: number, z: number) {
  focus.impulse = { id, x, y, z };
}

export function selectedId() {
  return focus.selected;
}
