# Minutely app

The client for Minutely: one Expo (React Native) codebase that runs as an installable web app (PWA)
and on Android and iOS. It lets a user upload a recording, paste a transcript or share a meeting
link, then follow processing live and work with the resulting summary, decisions and action items.

The full system documentation (architecture, data model, worker pipeline, security, testing) is the
[root README](../README.md). This file covers working on the app itself.

## Requirements

- Node.js and npm (Expo SDK 58's CLI asks for Node.js ≥ 22.13; on 20.x it prints a warning).
- A running Supabase stack with the project's migrations (`npx supabase start` in the repository root).
- The pipeline worker and Whisper service, if you want new meetings to be processed (see the root README).

## Setup

```bash
npm install
cp .env.example .env   # set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
```

Values come from `npx supabase status` in the repository root. Only the public anon key belongs
here; the service-role key is used by the worker and must never be put in the app.

## Scripts

| Command | What it does |
|---|---|
| `npm run web` | Development server for the browser (http://localhost:8081) |
| `npm run android` / `npm run ios` | Development server, opening Android / iOS |
| `npm run typecheck` | TypeScript, strict |
| `npm run lint` | ESLint (Expo config) |
| `npm run build:web` | Production web build into `dist/`, then the PWA step (`scripts/pwa.mjs`) |
| `npm run serve:web` | Preview `dist/` at http://localhost:8090, with deep links routed to `index.html` |

## Project structure

```
src/
  app/                    Expo Router routes (each file is a screen)
    _layout.tsx           root stack and auth gate (Stack.Protected)
    sign-in.tsx           sign in / create account
    (app)/(tabs)/         Meetings, New, Actions, Account (bottom tabs; sidebar from 900 px wide)
    (app)/meeting/[id]    meeting detail: Actions | Summary | Transcript
    (app)/names.tsx       name list: people who come up often and how they get misspelled
  components/             screen building blocks and the design system (ui.tsx)
  lib/                    data access (api.ts), Supabase client, auth, hooks, PWA helpers, formatting
public/                   web-only files copied into the build: HTML template, manifest, PWA icons
scripts/                  PWA build step, service-worker template, local preview server
assets/images/            app icon, adaptive icon layers, splash mark, favicon
```

All data access goes through `src/lib/api.ts` with the signed-in user's session; Row Level
Security in the database limits every query to that user's own records.

## Progressive web app

`npm run build:web` produces an installable PWA:

- `public/manifest.json`: name, colours, standalone display, icons (192, 512 and a maskable 512)
  and shortcuts to *New meeting* and *Action items*.
- `scripts/pwa.mjs`: checks the manifest and icons, writes `dist/sw.js` from `scripts/sw.js` with
  the list of app-shell files and a content-hash build id, and registers it in `dist/index.html`.
- `scripts/sw.js`: precaches the app shell so the installed app starts offline; page loads are
  network-first with the cached shell as fallback; requests to Supabase are never cached.

Service workers need HTTPS or `localhost`. The development server (`npm run web`) never registers
one, so cached code cannot get in the way while developing. When hosting `dist/`, configure the
host to answer unknown paths with `index.html` (single-page app rewrite).

## Recording playback

Meetings added from a link show the original recording on the meeting page
(`src/components/RecordingPlayer.web.tsx`; `recordingEmbed()` in `src/lib/links.ts` picks the player).
Fathom and Google Drive use their own embeddable players in an iframe, loaded when the user presses
play. Dropbox and direct file links play in the browser's `<video>`/`<audio>` element. On Android and
iOS (`RecordingPlayer.tsx`) the poster opens the recording in the browser instead.

## Name list

*Account → Name list* (`src/app/(app)/names.tsx`) keeps the people who come up in the user's
meetings, each with optional "also heard as" spellings (e.g. Soo Wei, heard as "Sui"). The rows live
in the `known_names` table; the worker reads them when it processes a meeting, primes Whisper with
the names and corrects the transcript, speaker labels and action-item owners (see the root README,
§9.5). Names are also suggested first when typing attendees. The transcript tab links here
("Name spelled wrong?"); after changing the list, *Regenerate* re-applies it to an existing meeting.

## Design

- Indigo brand palette in `tailwind.config.js` (`brand-600` is `#4f46e5`), styled with NativeWind.
- `components/ui.tsx` holds the shared primitives (Button, Card, Chip, Segmented, Field, Logo, …).
- `ScreenHeader` aligns titles and actions with the centred content column; `Sidebar` replaces the
  bottom tab bar on wide screens.
