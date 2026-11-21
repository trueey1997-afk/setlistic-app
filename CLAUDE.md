# Setlistic

Offline-first setlist manager for bands. Electron + electron-vite + React 19 + Chakra UI v3 + better-sqlite3 + zod. UI strings are Thai.

## Commands

- `npm run dev` — run with hot reload
- `npm run typecheck` — tsc for node (main/preload/shared) and web (renderer/shared)
- `npm run lint` / `npm run format`
- `npm run build` — typecheck + electron-vite build; `npm run build:win` packages an installer

Run `npm run typecheck` after any change that moves files or touches the IPC contract.

## Architecture

Three processes plus shared code. Path aliases: `@shared/*` (all processes), `@renderer/*` (renderer only).

```
src/
├── shared/            Types + IPC contract used by every process
│   ├── ipc.ts         SetlisticApi, API_METHODS, channelName — the single source of truth for IPC
│   ├── types.ts       Domain types, enums, Thai labels
│   ├── validators.ts  Every zod schema for IPC input (main validates with it; forms may reuse it)
│   └── music.ts, beatGrid.ts, format.ts, lineSummary.ts, youtube.ts   pure helpers
├── main/              Electron main process (Node)
│   ├── index.ts       Window, security, DB open, wires repositories + services into IPC
│   ├── ipc/           Thin handlers: validate (shared/validators) → call service/repo → return
│   │   ├── index.ts           createHandlers (composes the namespaces) + registerIpc + error mapping
│   │   ├── band.ipc.ts        bands.*
│   │   ├── song.ipc.ts        songs.*
│   │   ├── setlist.ipc.ts     setlists.*
│   │   ├── stems.ipc.ts       stems.*
│   │   └── system.ipc.ts      system.* (clipboard, open external)
│   ├── services/      OS, file I/O and external-process logic
│   │   ├── stemService.ts     Stem separation jobs (yt-dlp/demucs) + `stems://` protocol + grid storage
│   │   └── fileService.ts     Generic fs helpers (readJson, writeJson, resetDir, removePath...)
│   └── db/            SQLite: connection, migrations, one repository per aggregate
├── preload/           Builds window.setlistic from API_METHODS (no hand-written bridge code)
└── renderer/src/      React UI, no Node access
    ├── App.tsx, main.tsx
    ├── features/      Domain code; each folder's index.ts is its only public API
    │   ├── band/        BandPage, BandOnboarding
    │   ├── setlists/    SetlistsPage (internal: SetlistItems)
    │   ├── songs/       SongLibrary, KeyChords, ChordPane, YouTubePlayer
    │   │                (internal: SongForm, InstrumentNotes, rest of SongMedia, useChordViewer)
    │   ├── stems/       StemsPanel (internal: SongStemsMixer, useStemPlayer)
    │   ├── beatGrid/    BeatGridModal (internal: GridTimeline, controls, styles, format, useTapTempo)
    │   └── stageMode/   StageMode — composition layer over songs
    ├── components/    Shared, domain-agnostic UI only: ui, shell, toast, links, ThemeMenu
    ├── hooks/         Shared hooks (useAsync)
    ├── audio/         Pure Web Audio / canvas logic: metronome, waveform, stemPlayerTypes. No React.
    ├── theme/         palette.ts, system.ts (Chakra system), settings.ts (theme/accent store)
    │                  Import everything via `@renderer/theme` (index.ts)
    └── assets/        Fonts (LINE Seed Sans TH), logo
resources/
├── icon.png
└── python/stems/separate.py   demucs worker, imported in stemService.ts with `?asset`
```

## Module boundaries (enforced by `no-restricted-imports` in eslint.config.mjs)

Dependency direction between features (one-way, no cycles):

```
App → band, songs, setlists
setlists → songs, stageMode
stageMode → songs
songs → stems → beatGrid
features → components, hooks, theme, audio, @shared
```

- Outside a feature, import it only through its index: `@renderer/features/songs`, never `@renderer/features/songs/SongMedia`. To expose something new, add it to that feature's `index.ts`.
- Inside a feature use `./x`. Never use `../` to leave the feature; use `@renderer/...`.
- `components/`, `hooks/`, `theme/` and `audio/` must not import from `features/`.
- `audio/` must not import React, Chakra, lucide or any renderer UI folder. Types shared by a feature and its consumers can live here (see `stemPlayerTypes.ts`, which keeps beatGrid from depending on stems).
- `shared/` must not import Node, Electron, React or `@renderer/*`.
- `main/ipc/` must not touch `fs`, `child_process` or `better-sqlite3`. Put that work in `services/` or `db/`.
- **Where new code goes:** used by one feature → that feature's folder. Used by two or more features and domain-agnostic → `components/` or `hooks/`.
- **Theme:** components use the semantic tokens from `theme/system.ts` (bg.canvas, fg.muted, accent.*...), never raw palette steps.

## Adding an IPC method

1. Add the signature to `SetlisticApi` and the name to `API_METHODS` in `src/shared/ipc.ts`.
2. Add a schema for every argument to `src/shared/validators.ts`, then implement the handler in `src/main/ipc/<ns>.ipc.ts` (parse → call service/repo → return). TypeScript errors until the handler exists. A new namespace also needs a `create<Ns>Handlers` in a new file, wired in `ipc/index.ts`.
3. Preload exposes it automatically as `window.setlistic.<ns>.<method>()`.

Channel names come from `channelName(ns, method)`. Don't rename namespaces or methods unless you mean to change the contract.

## Database

Schema changes: append SQL to `MIGRATIONS` in `src/main/db/migrations.ts`. Never edit a migration that has already shipped.
