import {
  createRoomState,
  handleRoomFetch,
  readJson,
  roomFromRequest,
  type RoomState,
  type PeerRecord,
  type SignalRecord,
} from "../src/lib/multiplayer/signaling";

export interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  RTC: DurableObjectNamespace;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

type StoredRoom = {
  peers: PeerRecord[];
  signals: SignalRecord[];
  nextId: number;
};

function serialize(state: RoomState): StoredRoom {
  return { peers: [...state.peers.values()], signals: state.signals, nextId: state.nextId };
}

function deserialize(saved: StoredRoom): RoomState {
  return {
    peers: new Map(saved.peers.map((peer) => [peer.id, peer])),
    signals: saved.signals,
    nextId: saved.nextId,
  };
}

export class RtcRoom {
  private readonly ctx: DurableObjectState;
  private readonly state: RoomState;
  private readonly ready: Promise<void>;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    this.state = createRoomState();
    this.ready = ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<StoredRoom>("room");
      if (!saved) return;
      const loaded = deserialize(saved);
      this.state.peers = loaded.peers;
      this.state.signals = loaded.signals;
      this.state.nextId = loaded.nextId;
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const response = await handleRoomFetch(this.state, request);
    await this.ctx.storage.put("room", serialize(this.state));
    return response;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/rtc") {
      let body: unknown;
      if (request.method === "POST") {
        const parsed = await readJson(request);
        if (!parsed.ok) return parsed.response;
        body = parsed.body;
      } else if (request.method !== "GET") {
        return json({ error: "method not allowed" }, 405);
      }
      const room = roomFromRequest(request, body);
      if (!room) return json({ error: "invalid request" }, 400);
      const stub = env.RTC.get(env.RTC.idFromName(room));
      if (request.method === "GET") return stub.fetch(request);
      return stub.fetch(
        new Request(request.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    }
    return env.ASSETS.fetch(request);
  },
};
