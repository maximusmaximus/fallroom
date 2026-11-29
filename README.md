# Fallroom

A vertical 3D fidget. A balanced mix of spheres, beveled cubes, triangular pyramids and wedges, polyhedra, bent curved pipes, and faceted gem stones falls into a plaster room as wide as the view and twice as deep. Tilt your phone and the pile slides to the low side while the room gently sways in the opposite angle so the space feels tangible behind the glass. A door is set flush in the far wall, hinged on the left; after 30 seconds the whole far wall hinges open.

Switch to **Camera** to map the real room around you. Items fall at a calm, reduced cadence (25%) onto floors, tables, and shelves as you pan to expose new areas — bouncing gently from height without intersecting each other. Drag or flick any item in any direction to move it across or onto another surface.

Pop a glass, ice, or jelly piece by holding it (20% swell) and its exact volume pours into a sloshing liquid pool. Flicked impacts play each material's own voice.

On a desktop, the link button pairs a phone over WebRTC. The paired phone becomes a gyro + action pad: tilt moves the room, and you can preview any shape in 3D and explode, duplicate, glow, grow, shrink, toss, paint, float, weigh down, or freeze pieces.

## Setup

```sh
# Node 22.12+ (24 is fine)
npm ci
npm run dev          # http://localhost:5173  (in-memory /api/rtc for pairing)
npm run typecheck
npm run lint
npm test
npm run build
npm run preview      # also serves in-memory /api/rtc
npm run cf:dry-run   # build + wrangler deploy --dry-run; does not publish
```

## CI/CD

- **CI (`.github/workflows/ci.yml`)**: Runs on every PR and `main` push (`npm ci --ignore-scripts`, `typecheck`, `lint`, `npm test`, `cf:dry-run`, and `dist/` asset checks).
- **Deploy (`.github/workflows/deploy.yml`)**: Automatically deploys to **https://fall.spray.land** via `wrangler deploy` whenever `CI` passes on `main`, followed by a live smoke check on headers, HTML, and `/api/rtc`. Requires a scoped `CLOUDFLARE_API_TOKEN` secret in the GitHub `production` environment (set repo variable `WORKER_DEPLOY_ENABLED=false` to pause auto-deploys).

## Domain and hosting

The production host is the Cloudflare Worker `fallroom` at **https://fall.spray.land**, with `https://fallroom.maxinfeld-artshow.workers.dev` also enabled (`workers_dev` is true). The Worker serves the Vite static assets in SPA mode and handles `/api/rtc` first (`run_worker_first`) for WebRTC signaling via an in-memory per-room Durable Object (`RtcRoom`).

WebRTC uses public STUN only (`stun:stun.l.google.com:19302` and `stun:stun.cloudflare.com:3478`) after signaling on the same origin. There is no TURN server. Add `?log=1` to inspect HUD layout constraints (`alt-click` any button to filter).

Made in SF with <3 by [maxi.grok.me](https://maxi.grok.me).
