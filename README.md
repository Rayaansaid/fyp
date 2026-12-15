# Minutely: AI-Powered Meeting Summarisation with Action Item Extraction

Minutely turns a meeting recording, a pasted transcript or a meeting link into structured minutes: an overview, key points, decisions, topics, and a tracked list of **action items** with owners, due dates and the quote each one came from.

This repository holds the full source code of the Final Year Project (FYP) **"AI-Powered Meeting Summarisation System with Action Item Extraction from Audio Transcripts"** (BSc (Hons) Software Engineering, Asia Pacific University of Technology and Innovation, 2026; SDG 9, Industry, Innovation and Infrastructure). The Part 1 Investigative Report (IR) is included as [`Investigative_Report_RayaanSyed.pdf`](Investigative_Report_RayaanSyed.pdf).

> **Note for anyone (human or AI) writing the final FYP report from this README.**
> This document describes what is **actually implemented** in the code, with file references, so it can serve as source material for the design, implementation and testing chapters. Section references like "IR §2.1.4" point to the Investigative Report PDF. Everything stated here was checked against the code.

---

## Contents

1. [What the system does](#1-what-the-system-does)
2. [How the implementation answers the IR](#2-how-the-implementation-answers-the-ir)
3. [Architecture](#3-architecture)
4. [Technology stack](#4-technology-stack)
5. [Repository layout](#5-repository-layout)
6. [Data model](#6-data-model)
7. [Processing pipeline and job queue](#7-processing-pipeline-and-job-queue)
8. [Speech-to-text service (self-hosted Whisper)](#8-speech-to-text-service-self-hosted-whisper)
9. [Attendee name resolution](#9-attendee-name-resolution)
10. [Action-item-driven summarisation (LLM)](#10-action-item-driven-summarisation-llm)
11. [Transcript parsing](#11-transcript-parsing)
12. [Meeting links (Fathom, Google Drive, Dropbox, direct files)](#12-meeting-links-fathom-google-drive-dropbox-direct-files)
13. [Client application (Expo / React Native)](#13-client-application-expo--react-native)
14. [Security and privacy](#14-security-and-privacy)
15. [Reliability and error handling](#15-reliability-and-error-handling)
16. [Testing](#16-testing)
17. [Status against the IR objectives](#17-status-against-the-ir-objectives)
18. [Design decisions and deviations from the IR](#18-design-decisions-and-deviations-from-the-ir)
19. [Limitations and known gaps](#19-limitations-and-known-gaps)
20. [Future work](#20-future-work)
21. [Running the system locally](#21-running-the-system-locally)
22. [Configuration reference](#22-configuration-reference)
23. [Suggested mapping to final report chapters](#23-suggested-mapping-to-final-report-chapters)

---

## 1. What the system does

### 1.1 Problem (from the IR)

Meeting records are usually incomplete: manual notes are inconsistent, raw transcripts still need hours of reading, and existing AI notetakers (Fathom, Gemini in Meet, NotesBot, Otter.ai, Fireflies.ai; IR §2.2) only work when a bot or built-in feature attended the live call. In the IR survey (n = 35), 60% of respondents forgot agreed action items at least sometimes, and 38.9% of people who already used an AI notetaker still did (IR §3.3).

### 1.2 What Minutely provides

| Capability | Where |
|---|---|
| Sign up / sign in with email and password | `app/src/app/sign-in.tsx` |
| Create a meeting from an **uploaded recording** (MP3, M4A, WAV, OGG, WebM, MP4, up to 500 MB) | `app/src/app/(app)/(tabs)/new.tsx` |
| Create a meeting from a **pasted transcript** or an imported `.txt` / `.vtt` / `.srt` file | same |
| Create a meeting from a **link**: Fathom public share links, Google Drive, Dropbox, or any direct audio/video URL | same; `worker/src/links.ts` |
| Self-hosted speech-to-text with Whisper (audio never goes to a third-party transcription API) | `whisper/app.py` |
| **Attendee name resolution**: misheard names ("Ryan") are corrected to the attendee list ("Rayaan Syed") across transcript, speakers and action-item owners | `worker/src/names.ts` |
| **Chapters**: each summary splits the meeting into time-stamped chapters; tapping one plays the embedded recording from that moment (direct video/audio links) or opens the transcript there, and Fathom meetings get a button that opens Fathom at that time (§10.3) | `worker/src/summarise.ts` (`anchorChapters`), `app/src/components/MeetingSections.tsx` |
| **Name list**: each user keeps a list of people who come up often, with the wrong spellings the transcript produces for them ("Sui" → "Soo Wei"); it is applied to every meeting, even when those people are not attendees (§9.5) | `app/src/app/(app)/names.tsx`, `supabase/migrations/20261216000000_known_names.sql` |
| **Action-item-driven summarisation** with DeepSeek (map-reduce over topic sections) | `worker/src/summarise.ts` |
| Structured output: overview, key points, decisions (with supporting quotes), topics, action items (description, owner, due, quote) | `supabase/migrations/20261212000000_init.sql` |
| A "Getting your meeting ready" screen while a meeting is processed, with a plain-language progress line (*Starting processing…* → *Almost done…*) that follows the worker live via Supabase Realtime (polling fallback) and switches to the result by itself | `app/src/lib/progress.ts`, `app/src/components/ProcessingScreen.tsx`, `app/src/lib/hooks.ts` |
| Cross-meeting **Action items** board: tick done, filter Open/Done/All, filter by owner, reassign owner, see source quote | `app/src/app/(app)/(tabs)/actions.tsx` |
| **Search** across titles, attendees, transcripts, summaries and action items (PostgreSQL full-text search) | `search_meetings()` in the init migration |
| Transcript view with timestamps, speaker list and manual "Who is this?" speaker assignment | `app/src/components/MeetingSections.tsx` |
| Edit title/attendees, re-run summary, retry failed jobs, re-transcribe / re-fetch, delete meeting (cascades to all data and the recording) | `app/src/app/(app)/meeting/[id].tsx` |
| Account page with statistics, the name list entry and sign out | `app/src/app/(app)/(tabs)/account.tsx` |
| Runs on web, Android and iOS from one codebase (Expo) | `app/` |

---

## 2. How the implementation answers the IR

| IR finding / requirement | Implementation response |
|---|---|
| Objective 1: speech-to-text pipeline (IR §1.4) | Self-hosted faster-whisper service (`whisper/`), called by the worker; primed with attendee names. |
| Objective 2: summarisation module producing key points, decisions, action items (IR §1.4) | Two-stage map-reduce LLM pipeline with JSON schema validation (`worker/src/summarise.ts`). |
| Objective 3: interface to upload audio / paste transcripts, view summaries, manage records (IR §1.4) | Expo Router app with Meetings, New, Actions, Account tabs and a meeting detail screen. |
| Action items must be first-class, not bolted on (IR §2.1.4, Golia & Kalita) | Action items are extracted **per topic section** in the map stage, consolidated in the reduce stage, stored in their own table with owner/due/quote/done, and shown as the **default tab** of a meeting and as a cross-meeting board. |
| Survey Q8: action item extraction ranked #1 (mean rank 1.54) | Same as above; plus open-item counter on the home screen. |
| Survey Q8: low cost ranked #2 (mean 2.29); "make it free" | Self-hosted Whisper (zero marginal cost per hour of audio) + DeepSeek Flash pricing; an offline `mock` LLM mode needs no API key at all. |
| Survey Q8: searchable record ranked #3 (mean 3.00) | `search_meetings()` RPC: full-text (`to_tsvector('english', …)`, GIN index on transcripts) plus `ILIKE` on titles, attendees and action items. |
| Survey Q8: speaker-attributed summaries ranked #4 (mean 3.46) | Speaker labels kept in segments; mapped to attendees automatically or by hand; owners attributed. |
| Survey open comment: *"Please make sure it detects names properly"*; IR §4.2 | A three-layer name-resolution system (§9) using Jaro-Winkler + Double Metaphone, with a visible "Names corrected automatically" banner, plus a per-user name list with "heard as" spellings for names no similarity measure can recover (§9.5). |
| Gap in similar systems: none accept a recording/transcript captured after the fact as a first-class workflow (IR §2.2.7) | Upload, paste and link are the **only** entry points; no live bot. No cap on the number of past meetings processed. |
| Privacy concern (IR §2.1.5) | Audio is transcribed locally; only transcript text goes to the LLM; private storage bucket; Row Level Security on every table. |
| Risk: DeepSeek pricing/availability change (IR §3.1.4, §4.2) | LLM client speaks the generic OpenAI-compatible chat-completions protocol; switching provider is a change of `LLM_BASE_URL` / `LLM_MODEL` in `.env`. |
| Risk: Whisper too slow without GPU (IR §3.1.4) | Service tries CUDA float16 first and falls back to CPU int8 automatically; model size configurable (`WHISPER_MODEL`). |
| Development order in IR §3.1.3 (auth & data models → upload & Whisper → summarisation → record management → polish/PWA) | Matches the code structure: schema/RLS migration, worker pipeline, summariser, app screens. The last stage, PWA packaging, is in `app/public/` and `app/scripts/` (§13.4). |

---

## 3. Architecture

Minutely is split into four runtime components. The client never talks to Whisper or the LLM directly: it writes a row into a queue table, and a background worker does the processing.

```mermaid
flowchart LR
  subgraph Client["Client: Expo app (web / Android / iOS)"]
    UI[Screens & components]
    SDK[supabase-js<br/>anon key + user JWT]
  end

  subgraph Supabase["Supabase (local stack via Supabase CLI, Docker)"]
    AUTH[Auth<br/>email + password]
    DB[(PostgreSQL 17<br/>RLS on every table)]
    ST[Storage<br/>private 'recordings' bucket]
    RT[Realtime<br/>meetings, action_items]
  end

  subgraph Worker["Pipeline worker (Node.js / TypeScript)"]
    Q[Queue poller<br/>claim_next_meeting]
    P[Pipeline]
    N[Name resolution]
    S[Summariser<br/>map-reduce]
    L[Link fetcher<br/>SSRF-guarded]
  end

  W[Whisper service<br/>FastAPI + faster-whisper<br/>GPU or CPU]
  LLM[DeepSeek API<br/>OpenAI-compatible]
  EXT[Fathom / Drive / Dropbox /<br/>direct media URLs]

  UI --> SDK
  SDK -- sign in --> AUTH
  SDK -- insert meeting, read results --> DB
  SDK -- upload recording --> ST
  RT -- status push --> SDK
  Q -- service-role key --> DB
  P -- download recording --> ST
  P -- POST /transcribe --> W
  L -- fetch --> EXT
  S -- chat/completions JSON --> LLM
  P --> N --> S
  P -- write transcript, summary, action items --> DB
  DB -- changes --> RT
```

### 3.1 Component responsibilities

| Component | Path | Runtime | Responsibility |
|---|---|---|---|
| Client app | `app/` | Expo SDK 58, React Native 0.88, React 19.3, TypeScript | Auth, creating meetings, uploading recordings, showing progress and results, editing action items and speakers, search. |
| Backend platform | `supabase/` | Supabase CLI local stack (PostgreSQL 17, GoTrue auth, Storage, Realtime, PostgREST) | Persistence, auth, file storage, row-level security, job queue functions, full-text search, realtime change feed. |
| Pipeline worker | `worker/` | Node.js ≥ 20.12, TypeScript, run with `tsx` (dev) or compiled (`dist/`, Docker) | Claims queued meetings, obtains a transcript (Whisper / Fathom / paste), resolves names, summarises with the LLM, writes results, reports progress and errors. |
| Whisper service | `whisper/` | Python 3.12, FastAPI, faster-whisper 1.2.1 (CTranslate2 4.9.2), Docker with NVIDIA GPU reservation | Stateless HTTP speech-to-text: `POST /transcribe`, `GET /health`. |

### 3.2 End-to-end flow (audio upload)

```mermaid
sequenceDiagram
  actor U as User
  participant A as App
  participant S as Supabase (Storage + DB)
  participant WK as Worker
  participant WH as Whisper
  participant D as DeepSeek

  U->>A: Choose file, title, date, attendees
  A->>S: Upload to recordings/<user_id>/<id>-<file>
  A->>S: INSERT meetings (source='audio', status='queued')
  A->>A: Navigate to meeting screen, subscribe to Realtime
  loop every 3 s
    WK->>S: rpc claim_next_meeting() (FOR UPDATE SKIP LOCKED)
  end
  S-->>WK: meeting row (status -> 'transcribing')
  WK->>S: Download recording
  WK->>WH: POST /transcribe (file, language, initial_prompt, hotwords = attendees)
  WH-->>WK: segments [{start, end, text}], language, duration, engine
  WK->>WK: Name resolution (correct text, map speakers)
  WK->>S: INSERT transcripts
  WK->>S: UPDATE status='summarising'
  par up to 3 chunks in parallel
    WK->>D: map prompt (chunk i): topic sections + decisions + action items
  end
  WK->>D: reduce prompt: consolidate, dedupe
  WK->>WK: Snap owners to attendees, apply name fixes to summary text
  WK->>S: INSERT summaries, action_items; UPDATE status='ready'
  S-->>A: Realtime UPDATE on meetings
  A->>S: Reload transcript, summary, action items
  A-->>U: Actions / Summary / Transcript tabs
```

Pasted transcripts skip Whisper (they go straight to `summarising`). Fathom links skip Whisper too (Fathom's own transcript is used). Other links are downloaded by the worker and transcribed like uploads.

### 3.3 Why a queue + worker instead of a request/response API

- Transcription of long recordings takes minutes; a queue avoids HTTP timeouts and lets the user leave the screen.
- The queue is a normal table (`meetings.status`), so job state is visible to the user through the same RLS-protected row, and pushed live by Realtime.
- `claim_next_meeting()` uses `FOR UPDATE SKIP LOCKED`, so several workers can run safely in parallel (horizontal scaling without extra infrastructure).
- Secrets (service-role key, LLM key) live only in the worker; the client only holds the public anon key.

---

## 4. Technology stack

| Layer | Technology | Version (from lockfiles/config) | Justification (IR section) |
|---|---|---|---|
| Client framework | Expo + React Native + React Native Web | `expo ~58.1.3`, `react-native 0.88.2`, `react 19.3.0`, `react-native-web ~0.21.4` | One codebase for iOS, Android and web (IR §2.3.2, Table 3). |
| Routing | Expo Router (file-based, typed routes) | `expo-router ~58.1.0` | Standard for Expo; protected route groups for auth. |
| Language | TypeScript | app `~6.0.3`, worker `^7.0.2` | Compile-time checking for a solo developer (IR §2.3.2). |
| Styling | Tailwind CSS via NativeWind | `nativewind ^4.2.7`, `tailwindcss ^3.4.19` | Same utility classes on web and native (IR §2.3.2). |
| Backend platform | Supabase (local CLI stack) | Postgres major version 17 (`supabase/config.jsonc`) | Postgres + auth + storage + realtime out of the box (IR §2.3.4). |
| Database | PostgreSQL | 17 | Relational data with JSONB for semi-structured parts (IR §2.3.2). |
| Worker runtime | Node.js | ≥ 20.12 (`process.loadEnvFile`) | Same language as the client; shares types. |
| Worker libraries | `@supabase/supabase-js`, `undici`, `zod`, `double-metaphone`, `ws` | see `worker/package.json` | DB access, HTTP with custom DNS guard and long timeouts, LLM output validation, phonetic matching, Realtime transport on Node 20. |
| Test runner | Vitest | `^4.1.12` | Fast TypeScript-native unit tests. |
| Speech-to-text | faster-whisper (CTranslate2 Whisper) behind FastAPI/uvicorn | `faster-whisper==1.2.1`, `ctranslate2==4.9.2`, `av>=15,<19` | Free, self-hosted, accurate (IR §2.1.2, §2.3.5, Figure 5). |
| LLM | DeepSeek (Flash model) over the OpenAI-compatible chat-completions API | default `LLM_MODEL=deepseek-flash`, base URL `https://api.deepseek.com` | Near-frontier quality at very low cost (IR §2.3.5, Figures 6–7). |
| Containers | Docker Compose (Whisper + worker); Supabase CLI manages its own containers | `docker-compose.yml` | Reproducible services; GPU passthrough for Whisper. |
| IDE | Visual Studio Code | n/a | IR §2.3.3. |

Development hardware (IR §2.3.1): Lenovo Legion 5, AMD Ryzen 7 260, NVIDIA RTX 5060 (8 GB VRAM), 16 GB RAM.

---

## 5. Repository layout

```
.
├── README.md                         ← this file
├── Investigative_Report_RayaanSyed.pdf  Part 1 report (IR)
├── .env.example                      worker / docker env template (root .env is git-ignored)
├── docker-compose.yml                whisper + worker services
├── samples/
│   └── sync-meeting.m4a              synthetic two-voice test meeting (see §16.3)
├── scripts/
│   └── make-test-audio.ps1           generates samples/sync-meeting.m4a with Windows TTS + ffmpeg
├── supabase/
│   ├── config.jsonc                  local Supabase stack config (ports, auth, storage limits)
│   └── migrations/
│       ├── 20261212000000_init.sql            schema, RLS, grants, queue + search functions, storage, realtime
│       ├── 20261212010000_link_source_enum.sql  adds meeting_source 'link'
│       ├── 20261212010100_link_source.sql       source_url + autofill columns, updated claim function
│       └── 20261216000000_known_names.sql       per-user name list ("heard as" spellings), RLS + column grants
├── whisper/
│   ├── app.py                        FastAPI transcription service (166 lines)
│   ├── requirements.txt
│   └── Dockerfile                    python:3.12-slim + CUDA 12 libs from pip
├── worker/
│   ├── src/
│   │   ├── index.ts                  queue loop, failure/retry handling, graceful shutdown
│   │   ├── config.ts                 env loading and defaults
│   │   ├── pipeline.ts               per-meeting processing (transcript → names → summary → persist)
│   │   ├── whisper.ts                Whisper HTTP client
│   │   ├── links.ts                  Fathom / Drive / Dropbox / direct-media fetching + SSRF guard
│   │   ├── transcript.ts             transcript parser (plain, timestamped, VTT/SRT, Teams/Otter) + renderer
│   │   ├── names.ts                  name resolution: attendees + name list (Jaro-Winkler, Double Metaphone, aliases)
│   │   ├── summarise.ts              prompts, chunking, map-reduce, zod schemas, retries, fallback merge
│   │   ├── llm.ts                    OpenAI-compatible client with backoff; mock client switch
│   │   ├── mock-llm.ts               offline heuristic "LLM" for tests and key-less demos
│   │   └── database.types.ts         generated Supabase types
│   ├── test/                         Vitest suites (55 tests, see §16)
│   ├── Dockerfile                    multi-stage node:20-slim build
│   └── package.json
└── app/
    ├── app.json                      Expo config (name "Minutely", scheme, icons, splash, web fields)
    ├── tailwind.config.js            brand palette (indigo #4f46e5)
    ├── .env.example                  EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY
    ├── assets/images/                app icon, Android adaptive icon layers, splash mark, favicon
    ├── public/                       copied into the web build: index.html template, manifest.json,
    │                                 PWA icons (192, 512, maskable, apple-touch)
    ├── scripts/
    │   ├── pwa.mjs                   post-export step: checks manifest, writes dist/sw.js, registers it
    │   ├── sw.js                     service-worker template (app-shell precache, offline start)
    │   └── serve-web.mjs             local preview of the production build with SPA fallback
    └── src/
        ├── app/                      Expo Router routes (each file = screen)
        │   ├── _layout.tsx           root stack, auth gate (Stack.Protected)
        │   ├── sign-in.tsx
        │   └── (app)/
        │       ├── _layout.tsx
        │       ├── (tabs)/_layout.tsx  tabs: bottom bar on phones, sidebar on wide screens
        │       ├── (tabs)/index.tsx    meeting list + search
        │       ├── (tabs)/new.tsx      new meeting (Upload / Paste text / Link)
        │       ├── (tabs)/actions.tsx  cross-meeting action items
        │       ├── (tabs)/account.tsx  profile, stats, name list entry, sign out
        │       ├── meeting/[id].tsx    meeting detail
        │       └── names.tsx           name list (people who come up often, "heard as" spellings)
        ├── components/               ActionItemRow, AttendeeInput, MeetingCard, MeetingSections,
        │                             OwnerPicker, ProcessingScreen, ScreenHeader, Sidebar,
        │                             ui (design-system primitives and Logo)
        └── lib/                      api.ts (all data access), auth.tsx, hooks.ts (realtime, focus
                                      loading), pwa.ts (install prompt, online state), supabase.ts,
                                      links.ts, format.ts, types.ts, database.types.ts
```

Size (hand-written code, excluding generated types and lockfiles): worker ≈ 1,840 lines, worker tests ≈ 380, app ≈ 2,640 plus ≈ 220 for the PWA build scripts, Whisper service 166, SQL migrations ≈ 350.

---

## 6. Data model

### 6.1 Entity-relationship diagram

The relational chain from IR §2.3.2 (*user → meeting → transcript → summary → action items*) is implemented directly.

```mermaid
erDiagram
  AUTH_USERS ||--o{ MEETINGS : owns
  MEETINGS ||--o| TRANSCRIPTS : "has (1:1)"
  MEETINGS ||--o| SUMMARIES : "has (1:1)"
  SUMMARIES ||--o{ ACTION_ITEMS : contains
  MEETINGS ||--o{ ACTION_ITEMS : "denormalised FK"
  MEETINGS ||--o| STORAGE_OBJECT : "audio_path"
  AUTH_USERS ||--o{ KNOWN_NAMES : keeps

  MEETINGS {
    uuid id PK
    uuid user_id FK "default auth.uid()"
    text title "1..200 chars"
    timestamptz meeting_date
    meeting_source source "audio | transcript | link"
    text audio_path "recordings bucket path"
    text audio_filename
    text input_text "pasted transcript"
    text source_url "http(s), <=2048"
    text_arr autofill "subset of {title,date}"
    text_arr attendees "canonical names"
    meeting_status status "queued|transcribing|summarising|ready|failed"
    text stage_detail "progress line"
    text error
    int attempts
    timestamptz claimed_at
    timestamptz processed_at
    int processing_ms
  }
  TRANSCRIPTS {
    uuid id PK
    uuid meeting_id FK "unique"
    uuid user_id FK
    text raw_text "as transcribed/pasted"
    text text "after name correction"
    jsonb segments "[{start,end,speaker,text}]"
    text language
    numeric duration_seconds
    text engine "whisper:small@cuda | pasted | fathom"
    jsonb speaker_map "{label: attendee}"
    jsonb name_corrections "[{from,to,count}]"
  }
  SUMMARIES {
    uuid id PK
    uuid meeting_id FK "unique"
    uuid user_id FK
    text overview
    jsonb key_points "string[]"
    jsonb decisions "[{text,quote}]"
    jsonb topics "chapters: [{title,summary,start}]"
    text model
    int chunk_count
    int prompt_tokens
    int completion_tokens
  }
  ACTION_ITEMS {
    uuid id PK
    uuid summary_id FK
    uuid meeting_id FK
    uuid user_id FK
    text description
    text owner "canonical attendee"
    text owner_raw "as the model wrote it"
    text due "as stated in the meeting"
    text source_quote
    boolean done
    timestamptz done_at "set by trigger"
    int position
  }
  KNOWN_NAMES {
    uuid id PK
    uuid user_id FK "default auth.uid()"
    text name "1..100 chars, unique per user (case-insensitive)"
    text_arr aliases "heard-as spellings, <=20"
  }
```

Every table also has `created_at`; `meetings`, `transcripts` and `known_names` have `updated_at`, maintained by the `set_updated_at()` trigger. All foreign keys use `ON DELETE CASCADE`, so deleting a meeting removes its transcript, summary and action items (the app separately deletes the stored recording).

### 6.2 Design notes

- **`meetings` is also the job queue.** `status`, `stage_detail`, `attempts`, `claimed_at`, `error`, `processing_ms` record pipeline state; a partial index `meetings_queue_idx (status, created_at) WHERE status IN ('queued','transcribing','summarising')` keeps claiming fast.
- **A CHECK constraint guarantees input exists** for the chosen source: audio needs `audio_path`, transcript needs non-empty `input_text`, link needs `source_url`.
- **Raw and corrected text are both kept** (`raw_text` vs `text`, `owner_raw` vs `owner`), so the name-resolution step is auditable and reversible.
- **JSONB** holds the semi-structured parts (segments, key points, decisions, topics, speaker map), while action items, which users edit and track individually, get their own relational table (IR §2.3.2 rationale: relational integrity where needed, flexibility where useful).
- `done_at` is maintained by the `set_done_at()` trigger whenever `done` changes.
- **`known_names` is per user, not per meeting.** It holds the user's name list (§9.5); a unique index on `(user_id, lower(btrim(name)))` stops the same person being added twice with different capitalisation. The worker reads it with the service-role key when it processes one of that user's meetings.
- Indexes: `meetings_user_date_idx (user_id, meeting_date desc)`, GIN `to_tsvector('english', text)` on transcripts, `action_items_user_idx (user_id, done, created_at desc)`, `action_items_meeting_idx (meeting_id, position)`.

### 6.3 Database functions (RPC)

| Function | Security | Called by | Purpose |
|---|---|---|---|
| `claim_next_meeting()` | `SECURITY DEFINER`, executable by `service_role` only | worker | Atomically picks the oldest `queued` meeting (or one stuck mid-stage for > 30 min), using `FOR UPDATE SKIP LOCKED`; sets status to `transcribing` (audio/link without a transcript yet) or `summarising`; increments `attempts`; clears `error`. |
| `requeue_meeting(p_meeting_id, p_retranscribe)` | `SECURITY DEFINER`, checks `user_id = auth.uid()` | app | User-triggered retry / regenerate. With `p_retranscribe = true` it deletes the transcript so Whisper (or the link fetch) runs again. |
| `search_meetings(q)` | `SECURITY INVOKER` (RLS still applies) | app | Searches title and attendees (`ILIKE`), transcript and summary text (`websearch_to_tsquery('english', q)`), and action-item description/owner. Ordered by meeting date. |

### 6.4 Storage and Realtime

- Bucket `recordings`: private, 500 MB file limit (524,288,000 bytes). Object path is `<user_id>/<random>-<safe filename>`; storage policies allow read/upload/delete only where the first folder equals the caller's `auth.uid()`.
- Realtime publication includes `meetings` and `action_items`, so the app receives status changes without polling.

---

## 7. Processing pipeline and job queue

### 7.1 Meeting state machine

```mermaid
stateDiagram-v2
  [*] --> queued: app inserts meeting
  queued --> transcribing: claimed (audio / link, no transcript yet)
  queued --> summarising: claimed (pasted transcript, or transcript already exists)
  transcribing --> summarising: transcript saved
  summarising --> ready: summary + action items saved
  transcribing --> queued: transient error, attempts < 3
  summarising --> queued: transient error, attempts < 3
  transcribing --> failed: permanent error or attempts exhausted
  summarising --> failed: permanent error or attempts exhausted
  failed --> queued: user presses Retry / Re-transcribe / Fetch again
  ready --> queued: user presses Regenerate, or saves new attendees with re-run
  transcribing --> transcribing: worker crashed, reclaimed after 30 min
```

### 7.2 Worker loop (`worker/src/index.ts`)

1. On start: checks Whisper `/health`, logs Supabase URL, Whisper model/device and LLM label; warns if `LLM_API_KEY` is empty.
2. Loop: `rpc('claim_next_meeting')`. If nothing is queued, sleep `WORKER_POLL_INTERVAL_MS` (default 3000 ms). On a queue error, back off 3× the interval.
3. Process the claimed meeting with `processMeeting()`; on exception, `handleFailure()` (§15).
4. `SIGINT`/`SIGTERM`: finish the current job, then exit (a second signal forces exit).

### 7.3 Per-meeting steps (`worker/src/pipeline.ts`)

**Step 1: obtain a transcript** (skipped if one already exists, i.e. on re-summarise):

| Source | What happens |
|---|---|
| `audio` | Download from Storage → Whisper with `initial_prompt = "Meeting attendees: A, B."` and `hotwords = "A B"` (name-resolution layer 1). Fails with "No speech was detected" if Whisper returns no segments. |
| `link` | `fetchMeetingLink()`: Fathom share link → Fathom's transcript with speaker names; any other link → downloaded media → Whisper. If the user left title/date blank (`autofill`), fill them from Fathom metadata or the file name. |
| `transcript` | `parseTranscript()` on the pasted text (§11); engine recorded as `pasted`. |

Then: if the user gave no attendees, real (non-generic) speaker labels become the attendee list and are saved back to the meeting. Name-resolution layers 2 and 3 run (§9). A `transcripts` row is inserted with raw text, corrected text, segments, speaker map and the list of name corrections.

On **re-summarise**, the existing transcript is re-corrected against the (possibly edited) attendee list; speaker assignments the user made by hand are kept if that person is still an attendee; corrections are merged with previous ones.

**Step 2: summarise** with `summarise()` (§10), reporting progress into `stage_detail` (e.g. *"Extracting topics & action items (2/4 parts)"*, *"Consolidating summary"*).

**Step 3: post-process and persist.**
- Generic speaker labels the model identified with evidence (`speaker_identities`, e.g. "Speaker 1" is Mustafa because he is addressed by name and answers) are accepted only if the label exists, is generic, is not already mapped, and the name resolves to an attendee.
- The name-correction table from step 1 is applied to every summary string (overview, key points, decisions, topics, action descriptions and quotes).
- Each action item's owner is snapped to the canonical attendee name (`resolveOwner`); the model's original spelling is kept in `owner_raw`. Values like "none", "N/A", "TBD", "unassigned" become `null`.
- The previous summary (if any) is deleted first; cascade removes its action items, so regeneration is idempotent.
- Meeting marked `ready` with `processed_at` and `processing_ms`.

---

## 8. Speech-to-text service (self-hosted Whisper)

`whisper/app.py`, a FastAPI app served by uvicorn on port 9000.

| Aspect | Implementation |
|---|---|
| Engine | `faster-whisper` 1.2.1 (CTranslate2 re-implementation of OpenAI Whisper; same weights, faster, lower memory). Default model `small` (`WHISPER_MODEL`). |
| Device selection | `WHISPER_DEVICE=auto` tries `cuda` with `float16`, then `cpu` with `int8`. A warm-up transcription of 1 s of silence runs at start-up so missing CUDA/cuDNN libraries fail at boot, not on the first user upload. |
| Decoder self-check | `check_decoder()` decodes a tiny in-memory WAV through PyAV at start-up to catch the known faster-whisper 1.2.1 / PyAV ≥ 19 incompatibility (hence `av>=15,<19` in requirements). |
| Decoding options | `vad_filter=True` (Silero VAD removes silence/non-speech), `beam_size=5`, `language` (default `en`), `initial_prompt` and `hotwords` from the attendee list. |
| Concurrency | A process-wide lock: one inference at a time on a single GPU. |
| Limits | Uploads streamed to a temp file in 1 MB chunks; > 500 MB (`WHISPER_MAX_UPLOAD_MB`) → HTTP 413. Temp file always deleted. |
| Responses | `{text, segments:[{start,end,text}], language, language_probability, duration, processing_seconds, engine:"whisper:<model>@<device>"}`. 503 while the model is loading; 422 if audio cannot be decoded. |
| Health | `GET /health` → `{status: ok|loading, model, device, compute_type}`; also used by the Docker `HEALTHCHECK`. |
| Container | `python:3.12-slim`; CUDA 12 cuBLAS and cuDNN 9 installed from pip and exposed via `LD_LIBRARY_PATH`; model cache mounted at `./whisper/models` so it survives rebuilds; Compose reserves all NVIDIA GPUs. |

The worker's client (`worker/src/whisper.ts`) uses an undici `Agent` with header/body timeouts disabled because long recordings can take minutes before the response starts; an unreachable service or a 503 raises `WhisperUnavailableError`, which is treated as transient (the job is re-queued rather than failed).

**Speaker diarisation is not performed by Whisper.** Speaker labels come from pasted transcripts, VTT voice tags, Fathom, LLM identification of generic labels, or manual assignment in the app (see §19).

---

## 9. Attendee name resolution

`worker/src/names.ts`. This addresses the survey comment *"Please make sure it detects names properly"* and the risk in IR §4.2 that ASR mishears names. The **attendee list entered by the user is treated as the source of truth**, applied in three layers:

1. **Bias the recogniser.** Whisper receives the names as `hotwords` and in an `initial_prompt`, nudging decoding toward the right spellings ("Rayaan", not "Ryan").
2. **Correct the transcript text deterministically.** Capitalised words that sound like, or are spelled close to, an attendee name part are rewritten to that attendee's spelling. A second pass fixes surnames after a corrected first name ("Mustafa Osman" → "Mustafa Othman").
3. **Snap labels and owners.** Speaker labels and LLM-produced action-item owners are mapped to the canonical attendee entry.

The user's **name list** (§9.5) extends all three layers to people who come up often but are not on a given meeting's attendee list.

### 9.1 Matching algorithm

- **Normalisation:** Unicode NFKD, diacritics removed, lower-cased, non-letters stripped.
- **Jaro-Winkler similarity** (own implementation, prefix scale 0.1 up to 4 characters) between a token and each word of each attendee name, and between whole strings for multi-word inputs.
- **Double Metaphone phonetic keys** (`double-metaphone` package): if two words share a phonetic key, have the same first letter and Jaro-Winkler ≥ 0.70, the score is boosted to at least 0.92 (method `phonetic`). Example: "ryan"/"rayaan" has JW ≈ 0.83 but both encode to "RN".
- **Acceptance:** best score ≥ **0.88** (`ACCEPT`) **and** beating the runner-up attendee by ≥ **0.03** (`MARGIN`); otherwise the match is rejected as unknown or ambiguous (e.g. two attendees called "Ali"). Exact full-name matches always win; exact first-name/surname matches score 0.97.

### 9.2 Safeguards against false corrections

- Words shorter than 3 characters are ignored.
- A stop-list of 202 common words (days, months, pronouns, filler words, product names like Zoom/Teams/Whisper/DeepSeek, meeting vocabulary) is never treated as a name.
- If the same word also appears in lower case in the transcript ("Run" vs "run"), it is an ordinary word, not a name.
- A word that only ever appears at the start of a sentence (and never vocatively, "Ryan, …") is skipped, since capitalisation there carries no signal.
- Names already spelled correctly, and unrelated people not on the list (e.g. "Brian"), are left alone.
- One correction table is computed over the whole transcript and applied to every segment, so the same word is treated consistently.

### 9.3 Speakers

- Generic labels (`Speaker 1`, `SPEAKER_00`, `Participant 2`, `Guest`, `S1`, …) are recognised by regex and never fuzzy-matched; they can only be resolved by the LLM's `speaker_identities` (validated against the roster) or manually by the user.
- With no attendee list, the real speaker labels of a pasted/Fathom transcript become the attendee list (`inferAttendeesFromLabels`); the app pre-fills them too (`detectSpeakers` in `app/src/lib/format.ts`).

### 9.4 Transparency in the UI

`transcripts.name_corrections` (`[{from, to, count}]`) drives the **"Names corrected automatically"** banner on the meeting screen (e.g. ~~Ryan~~ → **Rayaan** ×3), and each action item whose owner was snapped shows a chip *heard "Ryan"*.

### 9.5 Name list (people who come up often)

Some names cannot be recovered by similarity at all. "Soo Wei" transcribed as "Sui" is an example: Jaro-Winkler between "sui" and "soo"/"wei" is at most 0.60, and Double Metaphone reduces "Sui", "Soo" and "Soowei" to the same one-letter key "S", far too coarse to accept. People also come up in meetings they are not attending ("send it to Soo Wei"), so the attendee list alone does not cover them. Each user therefore keeps a **name list** (table `known_names`, screen *Account → Name list*): a name plus optional **"also heard as"** spellings.

| Layer | How the name list is used |
|---|---|
| 1. Whisper priming | After the attendees, up to 40 names in total go into `hotwords` and the initial prompt (*"Meeting attendees: …. Other people who may be mentioned: …."*), built by `whisperPriming()` in `pipeline.ts`. |
| 2. Text correction | First, every capitalised occurrence of a "heard as" spelling is replaced by the full name ("Sui" → "Soo Wei", "Sui's" → "Soo Wei's"). If the spelling also occurs in lower case in the same transcript ("sui generis"), it is an ordinary word there and is left alone. Replacing "Ryan" with "Rayaan Syed" also maps "Ryan Syed" → "Rayaan Syed", so a surname already present is not doubled. Then the usual fuzzy/phonetic pass (§9.1, §9.2) runs over attendees **and** name-list people. |
| 3. Speakers and owners | A speaker label or LLM owner equal to a "heard as" spelling resolves to that person; otherwise fuzzy matching is tried against attendees first and against the name list only when **no attendee is close**. Two attendees equally close (two "Ali"s) stays ambiguous and does not fall through to a third "Ali" on the list. |

A name-list entry that is also an attendee simply gives that attendee its "heard as" spellings. Corrections from the list appear in the same banner and owner chips as attendee corrections. The list applies to meetings processed after it changes; **Regenerate** re-runs name resolution on an existing meeting's stored transcript, so an old meeting can be fixed without transcribing it again. The transcript tab links to the list (*"Name spelled wrong?"*) for exactly that case.

---

## 10. Action-item-driven summarisation (LLM)

`worker/src/summarise.ts`, `worker/src/llm.ts`. Follows the action-item-driven approach of Golia & Kalita (IR §2.1.4): split the transcript into topic sections, extract decisions and action items **per section**, then consolidate, rather than asking for one generic summary.

```
transcript lines ──chunk (≤24,000 chars, 2-line overlap)──► chunk 1 … chunk n
        │                                                    │
        │            MAP (≤3 in parallel), one call per chunk ▼
        │      { sections: [ {title, summary, start, key_points, decisions[], action_items[]} ],
        │        speaker_identities: [ {label, name, evidence} ] }
        ▼
     REDUCE (one call over all sections, in order)
        { overview, key_points (3–10), decisions, action_items (deduped, order of first mention), topics = chapters }
        │
        ├── if REDUCE fails twice → deterministic merge (concatenate + dedupe) so the job still completes
        ▼
     ANCHOR (no model call): each chapter's start ("12:30") → seconds of a real transcript line
```

### 10.1 Prompting

- **System prompt** (`SYSTEM_PROMPT`): "You are Minutely … Use only information present in the input. Never invent tasks, owners, deadlines or decisions. Transcripts come from speech recognition and may contain recognition errors … Respond with a single JSON object and nothing else." (anti-hallucination grounding.)
- **Transcript rendering:** each segment becomes `[m:ss] Speaker Name: text`, using the speaker map so the model sees resolved names.
- **Attendee line:** "Attendees (canonical spellings — always write people's names exactly like this): …", or a note that none were given.
- **Map prompt** asks for 1–6 topic sections per chunk, and for each action item: imperative self-contained `description`, `owner` spelled as in the attendee list or `null`, `due` exactly as stated ("Friday", "end of next week"), and a short verbatim `quote`. Attribution rules are explicit: *commitments ("I'll send the deck") belong to the speaker; requests ("Ryan, can you check X?") belong to the person asked; group tasks with no clear owner get `null`.* It also asks for `speaker_identities` for generic labels only when confident.
- **Reduce prompt** merges sections from overlapping parts, deduplicates decisions and tasks (keeping the most specific owner/due), keeps first-mention order, and must not drop distinct tasks. It also returns the meeting's **chapters** (`topics`) in chronological order, usually 3–12, each with the `start` of the first section it covers.

### 10.2 Robustness

| Mechanism | Detail |
|---|---|
| JSON mode | `response_format: {type: "json_object"}`, `temperature 0.2`, `max_tokens` 8,000 (map) / 16,000 (reduce), 300 s request timeout. |
| Schema validation | `zod` schemas are **lenient**: malformed individual items are dropped rather than failing the whole response; decisions accept either a string or `{text, quote}`; empty strings become `null`. |
| Self-correction | If the reply is not valid JSON of the right shape, the model is shown its own reply and asked once to return only the corrected JSON. |
| HTTP retries | Up to 4 attempts with exponential backoff (2 s, 4 s, 8 s) on network errors, HTTP 429 and 5xx, and empty content. 401 and 402 errors get explicit hints ("check LLM_API_KEY", "insufficient API balance"). Output cut off by `max_tokens` is a non-retryable error. |
| Reduce fallback | Deterministic merge of section outputs if the reduce stage fails. |
| Usage accounting | Prompt/completion tokens, model name and chunk count are stored on the summary row (useful for cost analysis in the evaluation). |
| Provider independence | Any OpenAI-compatible endpoint works by setting `LLM_BASE_URL`/`LLM_MODEL`. The DeepSeek-specific `thinking` field is only sent when `LLM_THINKING` is set. |
| Chapter times checked | The model's chapter times are never trusted as-is: `anchorChapters()` keeps only real timestamps and snaps each to the nearest transcript line (§10.3). |
| Offline mode | `LLM_PROVIDER=mock` uses `mock-llm.ts`, a keyword/regex heuristic that returns the same JSON shapes (decision cues like "agreed", action cues like "I'll", "can you", due-date phrases like "by Friday"). Used by tests and for demos without an API key; its overview is prefixed "[Offline mock summary]". |

### 10.3 Chapters

Every transcript line the model sees starts with its timestamp (`[12:30] Priya Nair: …`). The map prompt asks for the `start` of each topic section, copied from the first line of that section; the reduce prompt merges sections into chapters and keeps the start of the first section in each. `anchorChapters()` then turns these strings into seconds: a value that is not a timestamp, or lies after the last line of the transcript, becomes `null`; any other value is **snapped to the nearest real transcript line**, so a chapter always points at something that was said. When every chapter has a start they are sorted by time. Transcripts without timestamps (some pasted text) get chapters without times, which the app shows as numbered "Topics discussed". Chapters are stored in `summaries.topics` as `[{title, summary, start}]`, so no schema change was needed. Meetings summarised before this feature get chapters when the user presses **Regenerate**.

In the app the Summary tab lists **Chapters (n)** with each start time. Tapping a chapter:

| Recording | What happens |
|---|---|
| Direct video/audio link or Dropbox (web) | The page's `<video>`/`<audio>` player jumps to that moment, starts playing and scrolls into view. |
| Fathom | The Transcript tab opens at that moment, with the turn highlighted. A play button next to each chapter opens Fathom's share page at the same time (`?timestamp=<seconds>`): Fathom's embeddable player ignores start-time parameters and accepts no commands from the page around it, so the embedded copy cannot be moved. |
| Uploaded audio, pasted transcript, Google Drive, and all meetings on Android/iOS | The Transcript tab opens at that moment, with the turn highlighted. |

Measured on real processing (DeepSeek): a 35-minute timestamped test transcript with four subjects produced four chapters starting exactly where each subject begins (0:05, 9:40, 19:40, 28:50); a 1 h 41 min Fathom meeting produced six chapters in time order, all within the recording.

---

## 11. Transcript parsing

`worker/src/transcript.ts` accepts the formats people actually paste:

| Format | Example |
|---|---|
| `Name: text` lines | `Rayaan Syed: Let's lock the launch date.` |
| Timestamp + name | `[00:01:23] Mustafa: Agreed.` / `00:01 Mustafa - Agreed.` |
| Name + timestamp | `Mustafa (0:03): Agreed.` |
| WebVTT / SRT (Zoom, Meet, YouTube) incl. `<v Name>` voice tags | `00:00:01.000 --> 00:00:04.000` / `<v Mustafa>Agreed.</v>` |
| Teams / Otter style header line then text | `Mustafa Othman  0:03` ⏎ `Agreed, March 14.` |
| Plain prose | split into paragraphs, no speakers |

Words like `Note:`, `Action:`, `Agenda:`, `Summary:` are not mistaken for speakers. Consecutive turns by the same speaker are merged. Timestamps are parsed into seconds (`h:mm:ss`, `mm:ss`, with `.`/`,` fractions).

---

## 12. Meeting links (Fathom, Google Drive, Dropbox, direct files)

`worker/src/links.ts`; schema support in the two `link_source` migrations. This **extends the IR scope** (which listed third-party platform integration as future work, IR §1.5) in a narrow, post-hoc way that still needs no bot in the call. Motivation: Fathom was the most-used existing tool among survey respondents (6 of 18, IR Figure 11), and the supervisor log (IR Appendix C) records the plan for "how transcripts will be fetched".

- **Fathom public share links** (`fathom.video/share/…`): the share page is an Inertia app whose props are JSON in a `data-page` attribute. The worker reads the call title, start time and duration, follows `copyTranscriptUrl`, and parses Fathom's transcript HTML (`@0:03 - Speaker` + text per turn) into segments with speaker names and timestamps. No Fathom account or API key is needed. Private call links (`/calls/<id>`) are rejected with instructions to copy the public share link. If the markup changes, a generic fallback parser is tried, then a clear error tells the user to paste the transcript instead.
- **Google Drive** view links are rewritten to `drive.usercontent.google.com/download?id=…&export=download&confirm=t`; **Dropbox** links get `dl=1`.
- **Direct media**: content type and extension are checked (audio/video, or octet-stream with a media extension); HTML pages are rejected with a helpful message; size capped at 500 MB (checked from `Content-Length` and while streaming); files under 1 KB rejected as empty.
- **Autofill**: title/date the user left blank are filled from Fathom metadata or the file name; once the user edits the title or date by hand, autofill is cleared so the worker never overwrites manual input.
- The app shows a live hint per link type as the user types (`app/src/lib/links.ts`).

**Playback in the app.** A meeting added from a link shows the original recording on its page, above the summary (`recordingEmbed()` in `app/src/lib/links.ts`, `components/RecordingPlayer.web.tsx`). The recording is streamed from where it already lives; Minutely does not store a copy.

| Link | Player |
|---|---|
| Fathom share link | Fathom's embeddable player, `fathom.video/embed/<token>`, in an iframe. This is the URL Fathom's own oEmbed endpoint returns; the share page itself sends `X-Frame-Options: SAMEORIGIN` and cannot be framed. The poster uses Fathom's thumbnail (`/share/<token>/thumbnail`). |
| Google Drive | Drive's preview player, `drive.google.com/file/d/<id>/preview`, in an iframe (the file must be shared as "Anyone with the link"). |
| Dropbox | The browser's own `<video>`/`<audio>` element, with the link rewritten to `raw=1` so Dropbox returns the file instead of its preview page. |
| Direct audio/video file | `<video>` for video files, `<audio>` for audio files (chosen by file extension). |

Chapters (§10.3) can move the `<video>`/`<audio>` players to a chapter's start; the iframe players cannot be controlled from the page, so Fathom chapters open Fathom at that time instead. Iframe players load only when the user presses play (a poster with a play button is shown until then), so opening a meeting does not load Fathom's or Google's scripts. If the browser cannot play a file (unsupported format such as MKV, expired link), the player is replaced by "This recording can't play here" with an *Open original* button. On Android/iOS the poster opens the recording in the provider's app or the browser, since the app does not include a WebView or video module.

**SSRF protection** (the worker, not the browser, fetches links, so a link must not be able to reach internal services such as Supabase or Whisper):
- Only `http:`/`https:`; `localhost`, `*.localhost` and literal private IPs rejected up front.
- A custom DNS `lookup` on the undici agent refuses to connect if **any** resolved address is private (blocks DNS rebinding): IPv4 `0/8, 10/8, 100.64/10, 127/8, 169.254/16` (incl. cloud metadata), `172.16/12, 192.0.0/24, 192.168/16, 198.18/15, 224/4, 240/4`; IPv6 `::, ::1, fc00::/7, fe80::/10, ff00::/8` (IPv4-mapped IPv6 checked against the IPv4 rules).
- Redirects are followed manually (max 5) and **every hop** is re-checked.
- Connect/headers/body timeouts of 10 s / 30 s / 60 s.
- `LINK_ALLOW_PRIVATE=1` disables the guard for local testing only.

---

## 13. Client application (Expo / React Native)

### 13.1 Navigation

```
Root Stack (auth gate via Stack.Protected)
├── sign-in                    (shown when signed out)
└── (app) Stack                (shown when signed in)
    ├── (tabs) Tabs            (bottom tab bar on phones; left sidebar from 900 px wide)
    │   ├── Meetings   index.tsx    list + search + open-action-items banner
    │   ├── New        new.tsx      Upload | Paste text | Link
    │   ├── Actions    actions.tsx  cross-meeting action items
    │   └── Account    account.tsx  stats, name list, sign out
    ├── meeting/[id]               detail: Actions | Summary | Transcript tabs
    └── names                      name list (from Account, or "Name spelled wrong?" in a transcript)
```

### 13.2 Screens

- **Sign in / Create account**: email + password (min 6 characters, email format check); session persisted in `localStorage` on web and `AsyncStorage` on native; on native, tokens are auto-refreshed only while the app is in the foreground. Email confirmation is disabled in the local Supabase config.
- **Meetings**: newest first; debounced (300 ms) search box calling `search_meetings`; banner with the number of open action items linking to the Actions tab; pull-to-refresh; auto-refresh on any change to the user's meetings via Realtime (debounced 400 ms); empty states for "no meetings" and "no matches".
- **New meeting**: segmented control for the three input modes; document picker for audio (`audio/*`, MP4, WebM, QuickTime, MKV) and text (`.txt`, `.vtt`, `.srt`); title auto-filled from the file name; date with Today/Yesterday chips; word count for pasted text; **attendee chips** with autocomplete from names used in past meetings, and "Speakers found in transcript" suggestions with *Add all*; link-type hints; an explanation that names will be matched automatically. On submit the recording is uploaded first and the meeting row inserted; if the insert fails the orphaned upload is removed. The user is taken straight to the meeting screen to watch progress.
- **Meeting detail**: title, date, source (Recording / Transcript / Fathom link / Link), duration, "Open original" for links, attendee chips. For meetings added from a link, the **original recording is embedded** under the header (Fathom or Google Drive player, or the browser's video/audio player for Dropbox and direct files; see §12), so the user can watch the meeting next to its summary.
  - While processing: the meeting is replaced by a full-screen **"Getting your meeting ready"** view (dots circling a ring, in the style of a system-update screen). Beneath it, one line follows the worker's real progress in plain language and fades in as it changes: *Starting processing…* → *Fetching your meeting…* / *Opening your recording…* → *Listening to the recording…* → *Reading through the conversation…* → *Picking out decisions and action items…* (long meetings: *Going through the meeting, part 2 of 4…*) → *Almost done…*. Steps that can run long add a follow-up line (*"Still listening. Longer recordings take a few minutes…"* after 25 s), and a retry shows *"Taking a little longer than usual…"*. The mapping from the worker's technical `stage_detail` to these lines is `processingPhase()` in `app/src/lib/progress.ts`; the line updates through the same Realtime subscription, and the page swaps to the result as soon as the meeting is ready. In the meetings list, a meeting being processed shows a single **Processing** badge.
  - On failure: the error message, **Retry**, and **Re-transcribe** (audio) or **Fetch again** (link).
  - When ready: the name-corrections banner and three tabs. **Actions is the default tab** (action-items-first, IR §2.1.4). Summary shows Overview, Decisions (with quotes), Key points and **Chapters** with start times; tapping a chapter plays the recording from there or opens the transcript at that moment, with the turn highlighted (§10.3). Transcript shows a speaker table where each label can be assigned to an attendee ("Who is this?"), then timestamped, selectable turns with initials avatars, and a *Name spelled wrong?* link to the name list.
  - Footer: transcription engine, summarising model, total processing time.
  - **Edit** (header button): title and attendees; if attendees changed, *Save & re-run summary* re-applies name resolution and regenerates (with a warning that ticks will be cleared). **Regenerate** and **Delete** (with confirmation) buttons.
- **Action items**: every item across all meetings; Open (with count) / Done / All filter; owner filter chips with open counts; tap the checkbox to complete (optimistic update with rollback on error); tap the text to reveal the source quote; tap the owner chip to reassign (attendee picker); link back to the originating meeting with a relative date ("Yesterday", "Monday").
- **Name list**: add a person's name and, optionally, the spellings the transcript gets wrong ("also heard as", comma-separated); edit or remove entries inline. Duplicate names (ignoring case and spacing) are refused with a clear message. Changes apply to future processing; the screen explains that *Regenerate* fixes an existing meeting (§9.5).
- **Account**: initials avatar, email, member-since date; counts of meetings, open and completed actions; a **Name list** row showing how many names are on the list; an **Install Minutely** card when the browser allows installing the PWA; sign out with confirmation.
- **Layout**: every screen uses one header component (`ScreenHeader`) whose title, back link ("‹ Meetings") and actions line up with the centred content column (max 768 px). On screens 900 px or wider the tab bar becomes a sidebar with the Minutely logo, so the web build reads as a desktop app rather than a stretched phone layout. When the browser goes offline, the header shows a "You're offline" notice.

### 13.3 Client data access and live updates

- All queries go through `app/src/lib/api.ts` with the user's JWT; RLS scopes every result to the user's own rows, so the client contains no authorisation logic of its own.
- `useMeetingWatcher` subscribes to Realtime `UPDATE`s for one meeting and also polls every 3 s while it is processing (covers networks where WebSockets are blocked). When the status settles, the full detail is reloaded.
- Tab screens load through `useLoadOnFocus`: on mount, whenever the query changes (search), and when the user returns to the tab. Relying on focus events alone left the first screen on its spinner after sign-in, because Expo Router mounts the tabs without a focus event when the auth guard switches stacks.
- Cross-platform helpers for confirm/alert dialogs (`window.confirm` on web, `Alert.alert` on native).
- Design system in `components/ui.tsx` (Button, Card, Chip, Checkbox, Segmented, Field, EmptyState, ErrorBanner, Loading, StatusBadge); indigo brand palette in `tailwind.config.js`; accessibility labels on icon-only controls and inputs.

### 13.4 Progressive web app (installable web build)

The web build is an installable PWA (IR §2.3.6), produced by `npm run build:web` in `app/`:

1. `expo export -p web` bundles the app as a single-page app into `app/dist/` and copies `app/public/` into it: the HTML template (`index.html`, with the manifest link, Apple touch icon and a branded loading placeholder shown until the bundle mounts) and `manifest.json`.
2. `scripts/pwa.mjs` then checks that the manifest and every icon it lists are present (192 px and 512 px are required for installation), writes `dist/sw.js` from `scripts/sw.js`, and adds the service-worker registration to `dist/index.html`.

| Part | Behaviour |
|---|---|
| Manifest | Name, short name, description, `display: standalone`, theme colour `#4f46e5`, background `#f8fafc`, icons 192/512 plus a maskable 512 (safe-zone padded for Android launchers), shortcuts to *New meeting* and *Action items*. |
| Icons | Indigo tile with a white summary page and an amber sparkle, used for the PWA, favicon, iOS/Android app icon, Android adaptive layers (foreground, background, monochrome) and splash. |
| Precache | At install the service worker caches the app shell: `index.html`, JS/CSS bundles, icon fonts and icons (≈ 40 files, ≈ 2.3 MB). The cache name includes a build id hashed from those files, so each new build replaces the old cache. |
| Navigations | Network-first. A new deployment is picked up on the next launch; with no network, or on a host without an SPA rewrite rule, the cached `index.html` is served so deep links such as `/meeting/<id>` still open. |
| Build files | Cache-first (their file names are content-hashed). |
| Meeting data | Requests to Supabase (API, Storage, Realtime) are cross-origin and are not intercepted, so meeting content is never written to the service-worker cache. |
| Development | Only the production build registers the service worker; `expo start` never does, so development never serves stale cached code. |
| Install prompt | `lib/pwa.ts` keeps the browser's `beforeinstallprompt` event so the Account screen can show an **Install** button; `useOnline()` drives the offline notice. |

`npm run serve:web` previews the build at http://localhost:8090 with the same SPA fallback a host needs (service workers require HTTPS or `localhost`). Checked in Microsoft Edge (Chromium) with the DevTools protocol: no installability errors, the service worker controls the page, deep links load, and an offline relaunch opens the app shell and shows the offline notice.

### 13.5 Screenshots

`docs/screenshots/` holds screenshots of the running app as it appears on a laptop (web build in Microsoft Edge, 1440 × 900 window at 2×, so images are 2880 px wide; demo account with sample meetings). Long pages are captured whole, so some images are taller than 900 px.

| File | Shows |
|---|---|
| `01-sign-in.png` | Sign-in screen |
| `02-meetings.png` | Meetings list with sidebar navigation, open-action banner and a meeting still processing |
| `03-search.png` | Full-text search ("Priya") across titles, attendees and summaries |
| `04-meeting-actions.png` | Meeting detail, Actions tab: name-matching banner (Ryan→Rayaan, Ayesha→Aisha), "heard …" owner chips, done and unassigned items |
| `05-meeting-summary.png` | Summary tab: overview, decisions with quotes, key points, chapters with start times |
| `06-owner-picker.png` | Reassigning an action item owner |
| `07-transcript-speakers.png` | Transcript tab: speaker mapping ("Speaker 2" → Priya Nair, "Who is this?") and timestamped turns |
| `08-fathom-meeting.png` | Meeting imported from a Fathom share link, with the embedded Fathom player (poster shown before play) |
| `09-processing.png` | "Getting your meeting ready" screen with its live progress line ("Going through the meeting, part 3 of 3…") |
| `10-edit-meeting.png` | Edit meeting dialog: adding an attendee, with *Save & re-run summary* to apply it to names, speakers and owners |
| `11-action-items.png` | Action items across all meetings, with a source quote expanded |
| `12-action-items-owner.png` | Action items filtered by owner |
| `13-new-upload.png` | New meeting: audio upload with attendees |
| `14-new-paste.png` | New meeting: pasted transcript with speakers detected |
| `15-new-link.png` | New meeting: Fathom link recognised |
| `16-account.png` | Account: stats, name list row, sign out |
| `17-name-list.png` | Name list: people who come up often, with "heard as" spellings (Soo Wei ← "Sui") |
| `18-chapter-jump.png` | After tapping the chapter "Scope and budget": the transcript at 0:41 with that turn highlighted |

---

## 14. Security and privacy

| Concern | Control |
|---|---|
| Tenant isolation | Row Level Security on `meetings`, `transcripts`, `summaries`, `action_items`, `known_names`: users can only `SELECT`/`UPDATE`/`DELETE` rows where `user_id = auth.uid()`. Storage policies restrict recordings to the caller's own folder. |
| Integrity of pipeline state | **Column-level grants**: clients may insert only user-facing meeting fields (title, date, source, audio path/filename, input text, attendees, source URL, autofill) and must insert with `status = 'queued'`; they may update only title, date, attendees, autofill; on transcripts only `speaker_map`; on action items only description, owner, due, done; on the name list only name and aliases (ownership always comes from `auth.uid()`). Summaries are read-only to clients. Status, attempts, errors and outputs can only be written by the worker. |
| Privileged operations | The worker uses the service-role key (bypasses RLS) and is the only caller allowed to execute `claim_next_meeting()`. `requeue_meeting()` checks ownership explicitly. `search_meetings()` runs as invoker so RLS applies. |
| Secrets | `LLM_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` live only in the root `.env` (git-ignored) used by the worker. The app only receives the public anon key (`EXPO_PUBLIC_*`). |
| Audio privacy (IR §2.1.5) | Recordings are stored in a private bucket and transcribed on the self-hosted Whisper server; they are never sent to a third-party transcription service. Only transcript **text** is sent to the DeepSeek API. |
| SSRF via meeting links | DNS-level private-address guard, per-redirect checks, size and time limits (§12). |
| Input limits | Title 1–200 chars; URL ≤ 2,048 chars and must start with `http(s)://`; uploads ≤ 500 MB at the bucket, the Whisper service and the link fetcher. |
| Data deletion | Deleting a meeting removes its recording, transcript, summary and action items (cascade). |
| Embedded players | Fathom/Google Drive iframes load only after the user presses play; before that the page fetches only Fathom's thumbnail image. Linked recordings are streamed from their original host and not copied into Minutely's storage. |
| Offline cache (PWA) | The service worker caches only the app's own static files. Supabase requests are cross-origin and bypass it, so no meeting data is stored in the browser cache (§13.4). |

Not yet in place for a production deployment (see §19): consent capture for recorded participants, a data-retention policy, rate limiting, and email verification.

---

## 15. Reliability and error handling

- **Transient vs permanent errors.** `WhisperUnavailableError`, and `LlmError`/`LinkError` flagged `retryable` (network errors, 429, 5xx, Fathom transcript not ready yet), re-queue the meeting with `stage_detail = "Retrying shortly: …"`, up to **3 attempts**, pausing 15 s. Everything else marks the meeting `failed` with a human-readable `error` shown in the app.
- **Crash recovery.** A meeting stuck in `transcribing`/`summarising` with `claimed_at` older than 30 minutes is reclaimed by `claim_next_meeting()`.
- **Idempotent regeneration.** Re-summarise reuses the stored transcript; the old summary and its action items are replaced atomically by delete-then-insert.
- **Start-up checks.** Whisper warms up the model and checks the audio decoder at boot; the worker reports Whisper reachability and a missing LLM key in its start-up log.
- **Actionable user messages.** Examples: *"Make sure the link is shared publicly ("anyone with the link")"*, *"This Fathom recording does not share its transcript publicly … use "Paste transcript""*, *"LLM_API_KEY is empty — paste your DeepSeek key into .env, restart the worker, then press Retry."*, *"No speech was detected in the recording"*.
- **Graceful shutdown.** The worker finishes its current job on `SIGINT`/`SIGTERM`.

---

## 16. Testing

### 16.1 Automated unit tests (worker)

Run with `cd worker && npm test`. **Result at the time of writing: 4 test files, 55 tests, all passing** (Vitest 4.1.12, ~1.5 s). `npm run typecheck` passes for both `worker/` and `app/`.

| Suite | Tests | What is verified |
|---|---|---|
| `test/names.test.ts` | 24 | Jaro-Winkler behaviour; phonetic similarity; "Ryan" → "Rayaan Syed"; exact, first-name, surname and case-variant matches; misspelled full names; unrelated names rejected; refusal to guess between two attendees with the same first name; no roster → null; transcript correction ("Ryan" → "Rayaan" ×2, "Mustafa Osman" → "Mustafa Othman"); ordinary words ("Run", "Rain") left alone; correct/unrelated names ("Brian") untouched; one correction table across segments; speaker label mapping skipping generic labels; generic label detection; owner snapping; attendee inference from pasted labels. Name list: "heard as" spelling replaced everywhere it is capitalised ("Sui" → "Soo Wei" ×3, including "Sui's"); left alone where the same word is used in lower case ("sui generis"); no doubled surname ("Ryan Syed" → "Rayaan Syed"); close misspelling of a non-attendee corrected ("Priyah" → "Priya"); owners and speaker labels resolved through the list; attendees preferred and an attendee tie kept ambiguous; attendee inherits its list entry's spellings; Whisper priming text. |
| `test/links.test.ts` | 13 | Fathom share-link recognition; Inertia `data-page` parsing; pages without payload rejected; transcript turns with speakers/timestamps and merging; fallback to plain `Name: text`; HTML entity decoding; Google Drive/Dropbox direct-download rewriting; IPv4/IPv6 private-address classification; loopback/private hosts refused; hostnames that only resolve to private IPs refused at the DNS level; media download with redirects when private hosts are allowed; clear errors for web pages, missing files and oversize files; non-http links and private Fathom call links rejected. |
| `test/transcript.test.ts` | 8 | Timestamp parsing/formatting; `Name: text` with turn merging; timestamped lines; WebVTT with voice tags; Teams/Otter headers; prose without labels; `Note:`/`Action:` not treated as speakers; rendering with the speaker map. |
| `test/summarise.test.ts` | 10 | Chunking keeps short transcripts whole; long transcripts split with overlap, never losing a line, every chunk within the size limit; end-to-end summarisation with the mock LLM yields an overview, the "March 14" decision, owners "Rayaan Syed" and "Zailan", and due "Friday"; recovery from a malformed (non-JSON) model reply by asking again (exactly 3 calls: bad map → map retry → reduce); empty transcript rejected. Chapters: start times taken from a timestamped transcript ("[0:05]" → 5 s) and none for a transcript without timestamps; `anchorChapters` snaps "12:31" to the 12:30 line, reads `h:mm:ss` and bracketed times, sorts chapters by time, drops times past the end of the meeting and values that are not timestamps (keeping the given order), and gives no times when the transcript has none. |

The LLM is replaced by the deterministic `mock` provider and a "flaky" stub in these tests, so they run offline and are repeatable.

### 16.2 Static checks

- TypeScript strict type-checking in both packages (`npm run typecheck`).
- Database types are generated from the live schema (`supabase gen types`) into `worker/src/database.types.ts` and `app/src/lib/database.types.ts`, so schema/code mismatches fail at compile time.
- ESLint (Expo config) for the app: `npm run lint`.

### 16.3 End-to-end test asset

`samples/sync-meeting.m4a` is a synthetic two-voice "weekly project sync" generated by `scripts/make-test-audio.ps1` (Windows SAPI voices David/Zira + ffmpeg AAC 64 kbps). The script **deliberately says "Ryan"** while the intended attendee list is "Rayaan Syed" (plus "Mustafa") to exercise name resolution end to end. The spoken content contains, by design:

- Decisions: launch on **March fourteenth**; **drop the dark mode feature** for this release.
- Action items: Ryan → update the project timeline **by Friday**; Mustafa → prepare the user testing survey **before next Monday**; Ryan → book the demo room for the client presentation.

Expected result with attendees `Rayaan Syed, Mustafa`: transcript shows "Rayaan", the banner reports `Ryan → Rayaan`, and the action items are owned by "Rayaan Syed" and "Mustafa".

### 16.4 Not yet covered

No automated UI/component tests for the app, no integration tests against a running Supabase/Whisper stack, and no load tests.

---

## 17. Status against the IR objectives

| IR objective (§1.4) | Status | Evidence |
|---|---|---|
| 1. Speech-to-text pipeline using automated transcription | **Implemented** | `whisper/app.py`, `worker/src/whisper.ts`, `pipeline.ts` |
| 2. AI summarisation module: key points, decisions, action items | **Implemented** | `worker/src/summarise.ts`, `llm.ts`; `summaries` and `action_items` tables |
| 3. Web-based UI: upload/paste, view summaries, manage records across sessions | **Implemented**: installable PWA in the browser (offline start, desktop layout), and Android/iOS via Expo | `app/` (§13) |
| 4. Evaluate accuracy and usefulness with target users (satisfaction, time saved, completeness) | **Evaluation support built in** | The IR survey gives a tester pool (23 "yes", 8 "maybe"; IR §3.3). The system records data the evaluation can use: `processing_ms`, `prompt_tokens`/`completion_tokens`, `name_corrections`, `owner_raw` vs `owner`, `done`/`done_at`. |

| IR deliverable (§1.6.4) | Status |
|---|---|
| Audio/transcript upload | Done (plus links) |
| Speech-to-text transcription | Done (self-hosted Whisper) |
| AI-generated summary (key points, decisions, action items) | Done (plus topics, quotes, owners, due dates) |
| Meeting record management (view, revisit, manage past meetings) | Done (list, search, edit, regenerate, delete, cross-meeting action board) |
| Web-based interface | Done (installable PWA built from the Expo app, §13.4) |

---

## 18. Design decisions and deviations from the IR

| Topic | IR plan | What was built | Reason |
|---|---|---|---|
| Processing architecture | Not specified | Asynchronous job queue in Postgres + separate worker | Long transcriptions, live progress, secrets kept server-side, horizontal scaling with `SKIP LOCKED`. |
| Supabase hosting | Self-hosted Supabase via its Docker self-hosting setup (IR §2.3.4) | Supabase **CLI local stack** (`npx supabase start`), which also runs Supabase in Docker on the developer machine | Simplest reproducible self-hosted setup for development; migrations live in `supabase/migrations`. |
| Whisper implementation | "Self-hosted Whisper" (IR §2.3.5) | **faster-whisper** (CTranslate2) with VAD, GPU→CPU fallback | Same Whisper weights, faster and lighter than the reference implementation; good fit for an 8 GB GPU. |
| LLM model | DeepSeek V4 Flash (IR §2.3.5) | DeepSeek Flash model via `LLM_MODEL` (default `deepseek-flash`; `.env.example` notes "DeepSeek V4.1 Flash"); JSON mode, temperature 0.2 | As planned; model id is configuration, so later DeepSeek versions or other providers need no code change. |
| Summarisation design | Action-item-first (IR §2.1.4) | Map-reduce with per-section action-item extraction, verbatim quotes, schema validation | Implements the Golia & Kalita approach; quotes make every task and decision traceable to the transcript. |
| Name accuracy | Raised as a risk (IR §4.2) | Three-layer name resolution with phonetic + fuzzy matching and visible corrections, plus a per-user name list with "heard as" spellings | Direct response to the survey comment and to known ASR weaknesses with names. |
| Inputs | Upload audio or paste transcript (IR §1.5) | Upload, paste, **and links** (Fathom share, Google Drive, Dropbox, direct media) | Fathom was the most common existing tool among respondents; links keep the "after the fact, no bot" principle. |
| Speaker diarisation | Out of scope beyond what the API gives (IR §1.5) | Whisper gives none; speakers come from transcripts/Fathom, LLM identification of generic labels, or manual assignment | Keeps within scope while still supporting speaker-attributed output. |
| Delivery | PWA (IR §2.3.6) | One Expo codebase delivered as an installable PWA (manifest, service worker, offline start, sidebar layout on desktop) and as Android/iOS apps | Meets the PWA goal while keeping native builds possible; the service worker is hand-written (≈ 70 lines with comments) rather than generated by Workbox so its caching rules can be read and justified, in particular that meeting data is never cached. |
| Testing | Mentioned as possibly partial (IR §1.5.1) | 55 unit tests on the worker's core logic, offline mock LLM, synthetic audio sample | Focus on the logic most likely to be wrong (names, parsing, link safety, LLM output handling). |

---

## 19. Limitations and known gaps

1. **No speaker diarisation for audio.** Whisper output has no speaker labels; uploaded recordings produce unlabelled segments unless the user assigns speakers. Action-item owners for audio rely on names mentioned in speech.
2. **Single language per deployment** (`WHISPER_LANGUAGE`, default `en`); no multilingual meetings (as scoped in IR §1.5).
3. **Fathom integration reads a public share page**, not a published API; a Fathom format change can break it (the user then gets a message to paste the transcript instead).
4. **One Whisper inference at a time** per service instance (GPU lock); throughput scales by adding instances, which the compose file does not yet do.
5. **Local development deployment only**: Supabase runs via the CLI on the developer machine; auth email confirmation is disabled; no rate limiting, consent capture or retention policy (IR §2.1.5 notes these are required before real-team rollout).
6. **Transcript text is sent to an external LLM API** (DeepSeek). Audio stays local, but meeting content in text form leaves the host.
7. **No automated tests for the app UI**, and no integration tests across the running stack.

---

## 20. Future work

- Larger-scale evaluation with corporate and freelance testers (IR §4.2), including speaker/name attribution accuracy specifically.
- Quantitative evaluation: WER on recorded meetings; precision/recall of extracted action items and decisions against human-written minutes (e.g. on the AMI corpus used by Golia & Kalita); compare against a second LLM provider to validate the DeepSeek fallback (IR §4.2).
- Speaker diarisation for audio (e.g. pyannote) feeding the existing speaker map.
- Public deployment: hosted Supabase or a production self-hosted stack, and HTTPS hosting for the PWA with an SPA rewrite rule.
- Web push notifications when a long recording finishes processing.
- Export minutes (PDF/Markdown/email) and share links; calendar or task-tool integration (e.g. push action items to Notion/Jira); due-date parsing into real dates with reminders.
- Consent workflow and configurable retention; per-user rate limits.
- Multi-language transcription and summaries.

---

## 21. Running the system locally

### 21.1 Prerequisites

- Node.js and npm. The Expo SDK 58 CLI asks for Node.js ≥ 22.13 (on 20.x it prints a warning but still runs); the worker alone needs ≥ 20.12.
- Docker Desktop (for Supabase and Whisper). For GPU transcription: an NVIDIA GPU with the NVIDIA Container Toolkit (WSL2 on Windows). Without a GPU, Whisper falls back to CPU automatically; remove the `deploy.resources` block in `docker-compose.yml` if Docker refuses to start without a GPU.
- A DeepSeek API key (or any OpenAI-compatible endpoint), or use `LLM_PROVIDER=mock` to run without one.
- Optional: ffmpeg (only to regenerate the sample audio).

### 21.2 Steps

```bash
# 1. Start Supabase (Postgres, Auth, Storage, Realtime, Studio) and apply migrations
npx supabase start
npx supabase status          # copy the API URL, anon/publishable key and service-role/secret key

# 2. Configure secrets (both .env files are git-ignored)
cp .env.example .env         # set LLM_API_KEY and SUPABASE_SERVICE_ROLE_KEY
cp app/.env.example app/.env # set EXPO_PUBLIC_SUPABASE_ANON_KEY

# 3. Start the Whisper service (first start downloads the model into whisper/models/)
docker compose up -d whisper
curl http://localhost:9000/health   # {"status":"ok","model":"small","device":"cuda",...}

# 4. Start the worker
cd worker && npm install && npm run dev
#   (or run both services in Docker: `docker compose up -d` from the repo root)

# 5. Start the app
cd app && npm install && npm run web      # or: npm run android / npm run ios / npx expo start

# 6. (Optional) Build and preview the installable PWA
cd app && npm run build:web && npm run serve:web   # http://localhost:8090
```

Then open the app (web: http://localhost:8081), create an account, and add a meeting. To try name resolution, upload `samples/sync-meeting.m4a` with attendees `Rayaan Syed, Mustafa`.

Local service ports: Supabase API 54321, Postgres 54322, Supabase Studio 54323, local mail catcher 54324, Whisper 9000, Expo web (dev) 8081, PWA preview 8090.

### 21.3 Useful commands

| Where | Command | Purpose |
|---|---|---|
| `worker/` | `npm test` | Unit tests (Vitest) |
| `worker/` | `npm run typecheck` / `npm run build` / `npm start` | Type-check / compile to `dist/` / run compiled |
| `app/` | `npm run typecheck`, `npm run lint` | Static checks |
| `app/` | `npm run build:web` | Production web build + PWA step (`dist/`) |
| `app/` | `npm run serve:web` | Preview the production build on port 8090 |
| root | `npx supabase db reset` | Recreate the local DB from migrations |
| root | `npx supabase gen types typescript --local` | Regenerate `database.types.ts` after schema changes |
| root | `powershell scripts/make-test-audio.ps1` | Regenerate the sample meeting audio |

---

## 22. Configuration reference

Root `.env` (worker and Docker Compose; template `.env.example`):

| Variable | Default | Meaning |
|---|---|---|
| `LLM_API_KEY` | (none) | DeepSeek (or compatible) API key. Required unless `LLM_PROVIDER=mock`. |
| `LLM_PROVIDER` | `deepseek` | Label; `mock` switches to the offline heuristic summariser. |
| `LLM_BASE_URL` | `https://api.deepseek.com` | OpenAI-compatible base URL (`/chat/completions` is appended). |
| `LLM_MODEL` | `deepseek-flash` | Model id sent to the API. |
| `LLM_THINKING` | (unset) | `enabled` / `disabled`: DeepSeek's reasoning switch; omitted when unset. |
| `SUPABASE_URL` | (required) | e.g. `http://127.0.0.1:54321` (Compose overrides to `host.docker.internal`). |
| `SUPABASE_SERVICE_ROLE_KEY` | (required) | Secret key; the worker bypasses RLS with it. |
| `WHISPER_URL` | `http://localhost:9000` | Whisper service URL (Compose: `http://whisper:9000`). |
| `WHISPER_MODEL` | `small` | Whisper model size (e.g. `base`, `small`, `medium`, `large-v3`). |
| `WHISPER_DEVICE` | `auto` | `auto`, `cuda` or `cpu`. |
| `WHISPER_COMPUTE_TYPE` | `auto` | `auto` → float16 on GPU, int8 on CPU. |
| `WHISPER_LANGUAGE` | `en` | Transcription language. |
| `WORKER_POLL_INTERVAL_MS` | `3000` | Queue polling interval. |
| `LINK_ALLOW_PRIVATE` | (unset) | `1` lets links reach private/loopback hosts. Local testing only. |

Whisper service only: `WHISPER_MAX_UPLOAD_MB` (default 500), `WHISPER_MODEL_DIR` (`/models` in Docker).

`app/.env` (template `app/.env.example`): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (public values, bundled into the client).

Hard-coded limits worth citing: max 3 attempts per job; 15 s pause before a retry; stuck-job reclaim after 30 min; LLM: 4 HTTP attempts, 300 s timeout, chunk size 24,000 characters with 2-line overlap, map concurrency 3, `max_tokens` 8,000/16,000; name matching accept ≥ 0.88 with margin ≥ 0.03; upload/link/Whisper size limit 500 MB; link redirects ≤ 5.

---

## 23. Suggested mapping to final report chapters

The IR covered Chapters 1–4 of Part 1 (Introduction, Literature Review, Methodology incl. survey, Conclusion). For the final report, this README supplies material as follows:

| Likely chapter / section | Use these README sections | Diagrams available here |
|---|---|---|
| System design: architecture | §3, §4, §18 | Architecture flowchart (§3), sequence diagram (§3.2) |
| System design: database | §6 | ER diagram (§6.1), RLS/grant tables (§14) |
| System design: process / behaviour | §7 | State machine (§7.1), map-reduce diagram (§10) |
| System design: UI / navigation | §13 | Navigation tree (§13.1); app screenshots in `docs/screenshots/` (§13.5) |
| Use cases (actors: User, Worker/System, Whisper, LLM) | §1.2, §13.2 | Derive from the capability table |
| Implementation: speech-to-text | §8 | |
| Implementation: name resolution (novel contribution) | §9 | |
| Implementation: summarisation & prompt design | §10 | |
| Implementation: ingestion & parsing | §11, §12 | |
| Implementation: client and PWA | §13 | Screenshots (§13.5), caching table (§13.4) |
| Security & privacy / ethics | §14, IR §2.1.5 | |
| Testing | §16 (real results: 55/55 unit tests passing; type checks clean) | Test tables in §16.1 |
| Evaluation (Objective 4) | §17, §19, §20 | |
| Critical evaluation, limitations, future work | §18, §19, §20 | |

Traceability back to the IR: survey findings (IR §3.3) → features (§2 of this README); literature (Golia & Kalita 2023; Cao et al. 2023; Whisper/DeepSeek cost analysis, IR §2.3.5) → design choices (§9, §10, §18); risks (IR Table 6) → mitigations (§2, §15).
