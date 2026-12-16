# GILLA 3D — multiplayer server

This folder contains the dedicated WebSocket server used by the multiplayer panel in the game.

## Capacity and behavior
- One shared lobby, maximum **10 simultaneous players**.
- Player position, rotation, appearance, hand pose and map are relayed to other connected clients.
- Players on different maps are not rendered together.
- Health endpoint: `/health`.

## Deploy
Deploy this repository (or this folder) as a **Node.js web service** on a host that supports persistent WebSocket connections.

- Build command: `npm install`
- Start command: `npm start`
- Runtime: Node.js 20 or newer
- The host must provide HTTPS/WSS to browsers and support WebSocket upgrades.
- No database or API key is required for this prototype.

After deployment, copy the service's secure WebSocket address, for example `wss://your-service.example`. In GILLA 3D open **Общий сервер**, paste that address into **Адрес сервера (WSS)**, then tap **Подключиться**.

Do not use the GitHub Pages URL as the WebSocket server address: Pages hosts static files and does not run this Node server. Hosting availability and pricing depend on the provider; ask a parent/guardian before creating an account or entering payment details.

## Local test
`npm install` then `npm start`. The WebSocket endpoint is `ws://localhost:8080`.
