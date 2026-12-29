# iZ-Universe-28 — Antigravity Multi-Cloud Planetary Ecosystem & 3D Flight

Interactive Three.js 3D Antigravity game and multi-cloud planetary infrastructure orchestration platform built with React, Express, Vite, Firebase/Firestore, and a hardened Gemini AI backend.

## Features

- **3D Antigravity Flight & Multi-Cloud Orchestration**:
  - Interactive Three.js planetary flight experience (`antigravity_game.html` & React dashboard) with Firebase/Firestore leaderboards (`firestore.rules`).
- **Hardened Gemini Backend (`server.ts`)**:
  - Per-IP and global rate limiting, input validation, strict payload caps, optional `API_AUTH_TOKEN` / `ALLOWED_ORIGINS` guards, and `/health` plus `/api/health`.
- **Observability, ML & IaC**:
  - OpenTelemetry tracing (`src/telemetry/otel.ts`), TensorFlow/LiteRT scoring (`src/ml/tensorflowEngine.ts`), Web Journeys runner (`journeys/`), and Terraform Cloud Run IaC (`terraform/`).

## Prerequisites

- Node.js 22+
- A Gemini API key (`GEMINI_API_KEY`) for AI endpoints
- A Firebase web API key (`VITE_FIREBASE_API_KEY` or a real `apiKey` in `firebase-applet-config.json`) for leaderboard, medals sync, and Google Drive. The rest of the UI still loads if Firebase is unconfigured.

## Getting Started

```bash
cp .env.example .env
# Set GEMINI_API_KEY in .env (optionally API_AUTH_TOKEN and ALLOWED_ORIGINS)
npm install
npm run dev
```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start development server (`tsx server.ts`) |
| `npm start` | Start server (`node server.ts`) |
| `npm run preview` | Preview the production frontend (`vite preview`) |
| `npm run clean` | Remove build output (`rm -rf dist`) |
| `npm run lint` | Run TypeScript typecheck (`tsc --noEmit`) |
| `npm test` | Run the unit tests (`tsx --test tests/unit.test.ts`) |
| `npm run build` | Build production frontend bundle (`vite build`) |
| `npm run journeys` | Run automated web journeys & verification suite |

> **Lockfile blocker (2026-12-29):** the tracked `bun.lock` is out of sync
> with `package.json` — it still records the older ranges for
> `@google/genai`, `express`, `@types/express`, and `esbuild` — so
> `bun install --frozen-lockfile` would fail today, and there is no
> `package-lock.json`, which is why CI still runs an unpinned
> `npm install`. To finish pinning: run `bun install` in a trusted local
> checkout, commit the regenerated `bun.lock`, then switch CI (and the
> Getting Started step above) to `bun install --frozen-lockfile`. No
> lockfile was regenerated for this note because that requires running
> the package manager against this repo's dependency tree.

## Security

See [SECURITY.md](SECURITY.md) and [security_spec.md](security_spec.md) for security policies and Firestore rules details.

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Izzuddin Stonewall Slaton.
