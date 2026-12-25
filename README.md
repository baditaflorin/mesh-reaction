# mesh-reaction

[![pages](https://img.shields.io/badge/live-baditaflorin.github.io%2Fmesh-reaction-2ecc71)](https://baditaflorin.github.io/mesh-reaction/)
[![version](https://img.shields.io/badge/version-0.1.0-blue)](https://github.com/baditaflorin/mesh-reaction/blob/main/package.json)
[![license](https://img.shields.io/badge/license-MIT-green)](./LICENSE)

> Group reflex game — phones flip at a synced moment, fastest tap wins

**Live → https://baditaflorin.github.io/mesh-reaction/**

**Source → https://github.com/baditaflorin/mesh-reaction**

**Tip the dev (buy a coffee) → https://www.paypal.com/paypalme/florinbadita**

---

![screenshot](docs/screenshot.png)

> Two peers, side-by-side, in the same room. Drop a `tests/demo/scenario.mjs`
> exporting `default async (a, b) => …` and run `npm run demo` to regenerate
> `docs/preview.png` plus `docs/demo-a.webm` / `docs/demo-b.webm` clips.

![preview](docs/preview.png)

## What it is

A **rootless-computing** peer-to-peer browser app. No backend of its own beyond the self-hosted WebRTC stack listed below. State lives in a Yjs mesh shared by everyone in the same room.

Read the principles → **https://baditaflorin.github.io/rootless-computing/principles.html**

## How to play

A co-located group reflex contest — like an F1 start light for the whole room. No app store, no accounts. One person opens the link, everyone else scans the room QR (⚙ → invite) or opens the same link on their own phone.

1. **Arm the round.** Anyone taps **Arm round**. Every phone switches to a big red **"Wait for green…"** panel and a hidden timer starts — a random 2–6 second hold. No screen shows how long it still takes.
2. **Hold your nerve.** Tap during the red and it's a **FALSE START** for you: you're locked out of scoring this round (shown at the bottom of the board).
3. **GO!** At the synced moment every phone flips **green** and shows **TAP!** at the same instant, give or take a frame of its screen — the moment is agreed via a mesh-median clock, not any one device's wall clock, so nobody gets an unfair head start.
4. **Fastest reflex wins.** Your reaction time runs from the moment the green was on **your** screen to the moment your finger touched it. It lands on a live leaderboard, fastest first. The round winner gets confetti; everyone feels the green flip via a haptic buzz (where supported).

Your **best-ever** time is remembered across rounds. Hit **New round** to go again — anyone can re-arm, it's cooperative like passing one stopwatch around the table.

The reaction time is measured on each phone's own clock, from its own green frame, so a phone with a wrong clock or a slow connection does not change the ranking. A phone that meets the green more than a second late (it came in the middle of a round, or was locked) waits for the next round.

## Quickstart

Open the live URL on two devices in the same room (set in ⚙ settings, or scan the room QR). Everything else is in-app.

For local hacking:

```bash
git clone https://github.com/baditaflorin/mesh-common
git clone https://github.com/baditaflorin/mesh-reaction
cd mesh-reaction
npm install
npm run dev
```

`mesh-common` must sit as a **sibling** directory because `package.json` references it via `file:../mesh-common`.

## Self-hosted infrastructure

| Repo                                              | Endpoint                               | Purpose                     |
| ------------------------------------------------- | -------------------------------------- | --------------------------- |
| https://github.com/baditaflorin/signaling-server  | `wss://turn.0docker.com/ws`            | y-webrtc signaling fan-out  |
| https://github.com/baditaflorin/turn-token-server | `https://turn.0docker.com/credentials` | HMAC TURN creds, 1-hour TTL |
| https://github.com/baditaflorin/coturn-hetzner    | `turn:turn.0docker.com:3479`           | TURN relay                  |

## Settings overrides

The settings drawer lets the user override signaling and TURN endpoints. localStorage keys:

- `mesh-reaction:signalingUrl`
- `mesh-reaction:turnTokenUrl`
- `mesh-reaction:iceServers`
- `mesh-reaction:room`

If endpoints are blank or unreachable, the app falls back to STUN-only.

## Version + commit on every screen

The bottom-right footer on every screen of the live app shows:

- `source` → this repo
- `tip ♥` → PayPal
- `vX.Y.Z · <short-sha>` — version from `package.json` plus the build-time git commit

## Build & deploy

GitHub Pages serves the committed `docs/` directory on the `main` branch. There is no GitHub Actions build workflow; local Husky-style hooks gate formatting / typecheck / smoke build before each push.

```bash
npm run smoke                                    # build + sanity-check docs/
bash ../mesh-common/scripts/screenshot-app.sh    # regenerate docs/screenshot.png
```

## Privacy

<!-- mesh:privacy-section:start -->

Everything you publish to a room is visible to every peer in that room. Your local device's name, key, and choices stay local. Cryptographic signatures prove **who** wrote each entry; they do **not** prevent peers from reading or copying entries. The room URL is the access control — share it deliberately.

See `docs/privacy.md` for the full threat model — capabilities used, what other peers in the mesh see, what the self-hosted infra sees, what stays local.

<!-- mesh:privacy-section:end -->

## License

MIT — see `LICENSE`.
