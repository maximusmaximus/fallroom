# Fallroom

A vertical fidget. Different objects, from 1/100 to 10× a reference size, fall from the top of the browser into a plaster room as wide as the view and twice as deep from the opening. Tilt the phone and the pile slides to the low side, tumbling over itself. A door is set flush in the far wall, hinged on the left. Tip the view and it swings in or out; toys that pass out through it drop into the camera view, onto a rough wireframe of the room in front of the phone, where a hand or a box can push them. The space beyond the door is dark when the room is light and light when the room is dark. Shapes saturate while they are moving in the air. On a desktop viewport, hold a toy: it swells by 20%, then pops. The blast throws smaller pieces, and a flick is the only thing that makes a hit sound.

Each material has its own voice. Impacts play together. Faster machines get more toys, softer shadows, bloom, HRTF, and a higher-rate mix.

On a desktop, the link button pairs a phone. The room stays on the desktop, and the view you opened stays locked — a vertical viewport stays vertical when the phone or the window turns. The paired phone shows only buttons. Its gyroscope moves the pile. Pick a shape to see it, then explode, duplicate, glow, grow, shrink, toss, paint, float, weigh it down, or freeze it. Stir, burst, still, gather, and scatter act on the whole room.

## Setup

```sh
# Node 22.12+ (24 is fine)
npm ci
npm run dev          # http://localhost:5173  (in-memory /api/rtc for pairing)
npm run typecheck
npm run lint
npm run build
npm run preview      # also serves in-memory /api/rtc
npm run cf:dry-run   # build + wrangler deploy --dry-run; does not publish
```

## Domain and hosting

The production host is the Cloudflare Worker `fallroom` at **https://fall.spray.land**, with `https://fallroom.maxinfeld-artshow.workers.dev` also enabled (`workers_dev` is true). The Worker serves the Vite static assets in SPA mode and handles `/api/rtc` first (`run_worker_first`) for WebRTC signaling. Each pairing room is a Durable Object (`RtcRoom`), so rendezvous state is shared without a database or third-party signaling service.

WebRTC uses public STUN only (`stun:stun.l.google.com:19302` and `stun:stun.cloudflare.com:3478`) after signaling on the same origin. There is no TURN server. Those STUN URLs are not listed in `public/_headers` `connect-src` because `stun:` is not a valid CSP source — browsers reject it and log an error. Signaling stays on `'self'`. Chromium does not apply `connect-src` to ICE/STUN traffic.

## GSS and three.js

A switch on the room toggles the picture. three.js opens first (the choice is remembered in `localStorage` as `fallroom-engine`). GSS is a [GSS](https://www.gss-lang.dev/) shader (`gss-lang`): selectors, materials and the floor gradient are written in GSS. Glass (`glass`, `ice`, wavy and hammered frost), mirrors (`chrome`, `gold`, `metal`) and spectral paints (`conic-gradient`, `repeating-linear-gradient`) are materials in that shader. Each toy's position, spin, scale and flat color is an `@property` the page sets while a small solver drops and piles them. A spectral paint is baked, because a gradient cannot be a live color. Shatter pieces are already in that shader, so a pop does not rebuild it. They stay solid there: a transparent surface makes the raymarch too heavy to draw.

three.js draws the full pile, five times the glass set, with a wider mix of sizes and shapes, plus the door and the passage behind it. Shatter pieces there are transparent. Popping a glass, ice, or jelly ball drops that sphere's exact volume as liquid in its color. It falls, then the free surface sloshes with the tilt — half again as viscous as water, so it lags and settles instead of whipping — and the same volume sits deeper on the low side and can climb a wall. The surface is a mirror, and every toy in it or dragging through it dents the syrup and throws a ripple. Later pops mix into it. GSS stays one tap away. Camera opens the outside view (doorway, reconstruct, survey, glance, and probe). Add `?log=1` to see the chrome constraints. The language site is [gss-lang.dev](https://www.gss-lang.dev/); the package is `gss-lang` on npm. Its GitHub repository is not public yet.

Made in SF with <3 by [maxi.grok.me](https://maxi.grok.me).
