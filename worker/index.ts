import {
  createRoomState,
  handleRoomFetch,
  readJson,
  roomFromRequest,
  type RoomState,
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

/**
 * Ephemeral in-memory WebRTC rendezvous per pairing room.
 * Peer/signal TTLs are 30–60s so keeping state in DO memory avoids writing
 * SQLite on every poll and leaves zero stale storage behind after disconnect.
 */
export class RtcRoom {
  private readonly state: RoomState = createRoomState();

  constructor(_ctx: DurableObjectState) {
    void _ctx;
  }

  async fetch(request: Request): Promise<Response> {
    return handleRoomFetch(this.state, request);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/rtc") {
      let body: unknown;
      let raw = "";
      if (request.method === "POST") {
        const parsed = await readJson(request);
        if (!parsed.ok) return parsed.response;
        body = parsed.body;
        raw = parsed.raw;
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
          body: raw,
        }),
      );
    }
    return env.ASSETS.fetch(request);
  },
};
