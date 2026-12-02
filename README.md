# HUNTER

A small browser prototype of a private-room, asymmetric pursuit game. It uses an authoritative Node server and a canvas client. Rooms and matches live in memory and disappear when the server stops.

## Run locally

Requires Node.js 20 or newer; no dependency install is needed.

```sh
node server/index.js
```

Open [http://localhost:3000](http://localhost:3000). Use a second browser window or device on the same network to join with the room code. To listen on another port, set `PORT` before starting the server.

Run the pure rules tests with:

```sh
node --test
```

## Play

- Create a room, share its six-character code, and wait for 2–5 players.
- Everyone readies up. The host can choose the Hunter or assign the role at random.
- Move with WASD or arrow keys. Hold Space near a relay to complete it, rescue a teammate, or extract. The Hunter holds F to tag within reach.
- Press Q to use an ability. Runners press E to switch between Burst and Decoy. The Hunter uses Focus.
- Runners need all three relays and one successful extraction. Captured players are released after 20 seconds or can be rescued.

## Prototype boundaries

This is a local playtest build, not a production deployment. It has no accounts, database, public matchmaking, free-form chat, audio, or persistence. Networking uses bounded JSON HTTP requests and 180 ms polling for simplicity instead of WebSockets. Players are not automatically reconnected after a network interruption, and rooms are not protected against deliberate denial-of-service. The game uses a fixed original placeholder arena and procedural visuals. Balance values and the 2D browser interpretation remain proposed defaults from the supplied brief.

The server accepts input intent and computes position, collisions, actions, interactions, cooldowns, and match results. Runner positions are sent only to the Runner themself and to a Hunter who has line of sight within view range; Hunter position is sent to a Runner only while visible. Focus sends a directional clue rather than a target coordinate. Decoys are Hunter-only.

