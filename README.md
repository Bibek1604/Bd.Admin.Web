# BeemaDiary admin app

The web app where administrators manage insurance companies, agents, bulk
client imports, notifications, access requests and site branding.

React + TypeScript + Vite. Talks to the BeemaDiary API (`backend/backend`).

## Prerequisites

- Node.js 24 (`nvm use` reads `.nvmrc`)
- The API running locally (see the backend README), by default on port 3001

## Set up and run

```bash
npm ci
cp .env.example .env     # required: set VITE_API_BASE_URL (the app refuses to start without it)
npm run dev              # http://localhost:5173
```

## Checks (CI runs these before every deploy)

```bash
npm run lint
npm test
npm run build            # type check + production build into dist/
```

## Settings

See [.env.example](.env.example). `VITE_*` values are built into the
JavaScript bundle, so **never put a secret in them**.

`npm run dev -- --mode qa` uses `.env.qa`, which points at the QA backend on port 3101.

## Deploying

Push to `development` deploys to the test server; merge to `main` deploys to
production (`.github/workflows/`). The new build is uploaded next to the old
one and switched in one step; the previous build is kept as `dist-old` for a
manual rollback.
