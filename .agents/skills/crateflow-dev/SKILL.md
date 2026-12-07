---
name: crateflow-dev
description: >-
  Develops, configures, debugs, and validates the CrateFlow local-first Spotify
  library analyzer, multi-condition intersection filter, and custom queue player.
  Use this skill whenever implementing features, fixing bugs, scaffolding missing
  source files, configuring Spotify OAuth PKCE or Last.fm integrations, or running
  builds and checks in the CrateFlow workspace.
---

# CrateFlow Development Skill

CrateFlow (`zh-Hant`) is a **pure-frontend, Local-First** React 19 + TypeScript + Vite 8 application for Spotify dynamic library analysis, multi-criteria intersection filtering, and custom queue continuous playback.

## 1. Pre-Flight Workspace Check

Before starting feature work, building, or debugging startup errors, run the workspace diagnostic script:

- Run [check-env.sh](./scripts/check-env.sh):
  `bash .agents/skills/crateflow-dev/scripts/check-env.sh`

### Handling Missing `src/` Source Tree
`index.html` mounts `/src/main.tsx`. If `src/main.tsx` is missing (e.g., an incomplete export from Google AI Studio):
1. Alert the user if they intended to sync existing code from AI Studio (`https://ai.studio/apps/19fe427c-d87d-48a1-abf6-9d4a907c2c9a`).
2. Only scaffold `src/` from scratch when the user explicitly asks to initialize or rebuild the frontend implementation.

## 2. Core Guardrails & Conventions

Follow these project-specific rules on every change (see [architecture.md](./references/architecture.md) for detailed specs):

1. **Local-First & Zero Client Secret**:
   - Spotify authentication MUST use **OAuth 2.0 Authorization Code with PKCE** in the browser. Never introduce a Spotify `client_secret` or require a custom backend auth server.
   - Read `import.meta.env.VITE_SPOTIFY_CLIENT_ID` as the default Client ID, and always support runtime override via a user-editable Settings UI stored in `localStorage`.
   - `import.meta.env.VITE_LASTFM_API_KEY` is optional for supplementary track tags; features must degrade gracefully without errors when unset.
2. **Path Alias & Protected Build Config**:
   - `@/*` maps to the **repository root** (`./*`), NOT `./src/*` (e.g. `@/src/components/...`).
   - In `vite.config.ts`, **do not remove** the `copy-unbundled-src-assets` plugin (which copies `src/assets` to `dist/src/assets`) or the `DISABLE_HMR` server watch configuration.
3. **UI, Locale & Styling**:
   - Primary UI copy is **Traditional Chinese (`zh-Hant`)**.
   - Use **Tailwind CSS v4** (`@import "tailwindcss";` via `@tailwindcss/vite`), `lucide-react` icons, and `motion` (`motion/react`) for transitions.
   - Preserve the dark-first aesthetic defined in `index.html`: dark surface `#0B0E11`, light surface `#F6F7F9`, emerald primary accent (`emerald-500`), `Plus Jakarta Sans` + `Noto Sans TC` for UI text, and `JetBrains Mono` for BPM, durations, counts, and technical badges.

## 3. Standard Development & Verification Workflow

1. **Install dependencies** (if `node_modules/` is absent):
   `npm install`
2. **Type-check** after code edits:
   `npm run lint` (runs `tsc --noEmit`)
3. **Production build verification**:
   `npm run build`
4. **Dev server** (runs on `0.0.0.0:3000`):
   `npm run dev`
