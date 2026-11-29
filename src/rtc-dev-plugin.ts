import type { Plugin } from "vite";
import {
  createRoomState,
  handleRoomFetch,
  handleRoomPost,
  isRoomEmpty,
  MAX_BODY_BYTES,
  readJson,
  roomFromRequest,
  type RoomState,
} from "./lib/multiplayer/signaling.ts";

const rooms = new Map<string, RoomState>();

function roomState(name: string): RoomState {
  const existing = rooms.get(name);
  if (existing) return existing;
  const created = createRoomState();
  rooms.set(name, created);
  return created;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function handle(request: Request): Promise<Response> {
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
  const state = roomState(room);
  const response = request.method === "GET" ? await handleRoomFetch(state, request) : handleRoomPost(state, body);
  if (isRoomEmpty(state)) rooms.delete(room);
  return response;
}

type NodeReq = {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  host?: string;
  on(event: "data" | "end" | "error", listener: (...args: unknown[]) => void): void;
  destroy?: () => void;
};
type NodeRes = {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string): void;
  end(body?: Buffer | string): void;
};

function attach(middlewares: { use: (fn: (req: NodeReq, res: NodeRes, next: () => void) => void) => void }) {
  middlewares.use((req, res, next) => {
    const pathOnly = (req.url ?? "").split("?", 1)[0] ?? "";
    if (pathOnly !== "/api/rtc") {
      next();
      return;
    }
    void (async () => {
      try {
        const host = String(req.headers.host ?? "127.0.0.1");
        const chunks: Buffer[] = [];
        let total = 0;
        let tooLarge = false;
        if (req.method === "POST") {
          await new Promise<void>((resolve, reject) => {
            req.on("data", (...args: unknown[]) => {
              const chunk = args[0] as Buffer;
              total += chunk.length;
              if (total > MAX_BODY_BYTES) {
                tooLarge = true;
                return;
              }
              chunks.push(chunk);
            });
            req.on("end", () => resolve());
            req.on("error", (...args: unknown[]) => reject(args[0]));
          });
        }
        if (tooLarge) {
          res.statusCode = 413;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ error: "payload too large" }));
          return;
        }
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value === "string") headers.set(key, value);
          else if (Array.isArray(value)) value.forEach((item) => { if (item) headers.append(key, item); });
        }
        const request = new Request(`http://${host}${req.url}`, {
          method: req.method,
          headers,
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        });
        const response = await handle(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        console.error("[rtc] dev signaling failed:", error);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ error: "signaling failed" }));
        }
      }
    })();
  });
}

/** In-memory /api/rtc for `vite dev` and `vite preview` (same protocol as the Worker). */
export function rtcDevPlugin(): Plugin {
  return {
    name: "fallroom-rtc-dev",
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}
