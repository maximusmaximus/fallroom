/**
 * Same-origin WebRTC signaling protocol used by /api/rtc.
 * Storage is injected so Vite preview can use an in-memory map and the
 * Worker can use a Durable Object (one instance per room name).
 */
export type SignalKind = "offer" | "answer" | "ice";

export type PeerRow = { id: string; name: string };
export type SignalRow = { id: number; from: string; kind: SignalKind; payload: unknown };
export type RtcPollResponse = { peers: PeerRow[]; signals: SignalRow[] };

export const PEER_TTL_MS = 30_000;
export const SIGNAL_TTL_MS = 60_000;
export const MAX_PEERS = 16;
export const MAX_SIGNALS = 256;
export const MAX_BODY_BYTES = 48_000;
export const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const KINDS = new Set<SignalKind>(["offer", "answer", "ice"]);

export type PeerRecord = { id: string; name: string; lastSeen: number };
export type SignalRecord = {
  id: number;
  from: string;
  to: string;
  kind: SignalKind;
  payload: unknown;
  createdAt: number;
};

export type RoomState = {
  peers: Map<string, PeerRecord>;
  signals: SignalRecord[];
  nextId: number;
};

export function createRoomState(): RoomState {
  return { peers: new Map(), signals: [], nextId: 1 };
}

export function pruneRoom(state: RoomState, now = Date.now()) {
  for (const [id, peer] of state.peers) {
    if (now - peer.lastSeen > PEER_TTL_MS) state.peers.delete(id);
  }
  state.signals = state.signals.filter((row) => now - row.createdAt <= SIGNAL_TTL_MS);
  if (state.signals.length > MAX_SIGNALS) {
    state.signals.splice(0, state.signals.length - MAX_SIGNALS);
  }
}

export function isRoomEmpty(state: RoomState): boolean {
  return state.peers.size === 0 && state.signals.length === 0;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function parseId(value: unknown): string | null {
  return typeof value === "string" && ID_RE.test(value) ? value : null;
}

export async function handleRoomFetch(state: RoomState, request: Request): Promise<Response> {
  try {
    if (request.method === "GET") return handleGet(state, new URL(request.url));
    if (request.method === "POST") {
      const parsed = await readJson(request);
      if (!parsed.ok) return parsed.response;
      return handleRoomPost(state, parsed.body);
    }
    return json({ error: "method not allowed" }, 405);
  } catch (error) {
    console.error("[rtc] signaling error:", error);
    return json({ error: "signaling failed" }, 500);
  }
}

function handleGet(state: RoomState, url: URL): Response {
  const room = parseId(url.searchParams.get("room"));
  const peer = parseId(url.searchParams.get("peer"));
  const name = (url.searchParams.get("name") ?? "").slice(0, 64);
  const sinceRaw = url.searchParams.get("since") ?? "0";
  const since = Number.parseInt(sinceRaw, 10);
  if (!room || !peer || !Number.isFinite(since) || since < 0) return json({ error: "invalid query" }, 400);

  const now = Date.now();
  pruneRoom(state, now);
  if (!state.peers.has(peer) && state.peers.size >= MAX_PEERS) {
    return json({ error: "room full" }, 429);
  }
  state.peers.set(peer, { id: peer, name, lastSeen: now });
  const signals = state.signals
    .filter((row) => row.to === peer && row.id > since)
    .slice(0, 200)
    .map((row) => ({ id: row.id, from: row.from, kind: row.kind, payload: row.payload }));
  const peers = [...state.peers.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, MAX_PEERS)
    .map((row) => ({ id: row.id, name: row.name }));
  const body: RtcPollResponse = { peers, signals };
  return json(body);
}

export function handleRoomPost(state: RoomState, body: unknown): Response {
  if (!body || typeof body !== "object") return json({ error: "invalid request" }, 400);
  const msg = body as Record<string, unknown>;
  const now = Date.now();
  pruneRoom(state, now);
  if (msg.op === "signal") {
    const room = parseId(msg.room);
    const from = parseId(msg.from);
    const to = parseId(msg.to);
    const kind = typeof msg.kind === "string" && KINDS.has(msg.kind as SignalKind) ? (msg.kind as SignalKind) : null;
    if (!room || !from || !to || !kind || msg.payload === undefined) return json({ error: "invalid request" }, 400);
    let encoded: string;
    try {
      encoded = JSON.stringify(msg.payload);
    } catch {
      return json({ error: "invalid request" }, 400);
    }
    if (encoded.length > 32_768) return json({ error: "payload too large" }, 400);
    const id = state.nextId++;
    state.signals.push({ id, from, to, kind, payload: msg.payload, createdAt: now });
    if (state.signals.length > MAX_SIGNALS) {
      state.signals.splice(0, state.signals.length - MAX_SIGNALS);
    }
    return json({ ok: true });
  }
  if (msg.op === "leave") {
    const room = parseId(msg.room);
    const peer = parseId(msg.peer);
    if (!room || !peer) return json({ error: "invalid request" }, 400);
    state.peers.delete(peer);
    state.signals = state.signals.filter((row) => row.from !== peer && row.to !== peer);
    return json({ ok: true });
  }
  return json({ error: "invalid request" }, 400);
}

export async function readJson(request: Request): Promise<{ ok: true; body: unknown; raw: string } | { ok: false; response: Response }> {
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return { ok: false, response: json({ error: "payload too large" }, 413) };
    }
    return { ok: true, body: JSON.parse(raw) as unknown, raw };
  } catch {
    return { ok: false, response: json({ error: "invalid JSON" }, 400) };
  }
}

export function roomFromRequest(request: Request, body?: unknown): string | null {
  if (request.method === "GET") {
    return parseId(new URL(request.url).searchParams.get("room"));
  }
  if (body && typeof body === "object" && body !== null && "room" in body) {
    return parseId((body as { room?: unknown }).room);
  }
  return null;
}
