# Hidden Space Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Add an in-memory normal/hidden space switch that isolates sites, favorites, histories, playback progress, and downloads by space.

**Architecture:** A `SpaceProvider` owns an in-memory `AppSpace` value. All user-data tables gain a `space` column, CRUD functions accept an optional space defaulting to the current process space, and contexts reload when the space changes.

**Tech Stack:** Expo SDK 58, React Native, TypeScript, Expo SQLite.

---

### Task 1: Space primitives

**Files:**
- Create: `src/models/space.ts`
- Create: `src/utils/space.ts`
- Create: `src/utils/space.test.ts`
- Create: `src/context/space-context.tsx`

- [x] Add `AppSpace = 'normal' | 'hidden'`.
- [x] Add `scopedSpaceId(space, base)` so hidden IDs are prefixed with `hidden::`.
- [x] Test that normal IDs are unchanged and hidden IDs are prefixed.
- [x] Add `SpaceProvider` with in-memory state and `toggleSpace()`.

### Task 2: Database schema and migration

**Files:**
- Modify: `src/services/database.ts`

- [x] Add `space TEXT NOT NULL DEFAULT 'normal'` to sites, downloads, favorite_vods, search_history, watch_history, live_favorite_channels, and live_watch_history.
- [x] Rebuild existing favorite/search tables so uniqueness includes space.
- [x] Add space-aware indexes.
- [x] Keep IPTV library, EPG, source cache, and app settings global.

### Task 3: Space-scoped CRUD

**Files:**
- Modify: `src/services/database.ts`
- Modify: `src/utils/watch-history.ts`
- Modify: `src/models/download.ts`
- Modify: `src/services/download-service.ts`

- [x] Make reads filter by `space = ?`.
- [x] Make writes persist the current space.
- [x] Prefix hidden IDs for favorites, search history, watch history, live favorites/history, and downloads.
- [x] Keep background download workers scanning all spaces by record ID.

### Task 4: Context integration

**Files:**
- Modify: `src/app/_layout.tsx`
- Modify: `src/context/site-context.tsx`
- Modify: `src/context/user-data-context.tsx`
- Modify: `src/context/download-context.tsx`

- [x] Wrap user-data providers with `SpaceProvider`.
- [x] Reload each context when the space changes.
- [x] Make all mutations use the active space.

### Task 5: Settings trigger

**Files:**
- Modify: `src/app/mine/settings.tsx`

- [x] Wrap five version-update clicks in a 3-second contiguous window.
- [x] Toggle space on the fifth click.
- [x] Run the normal version check once after a short debounce when fewer than five clicks occur.

### Task 6: Verification

- [x] Run `npx tsc --noEmit`.
- [x] Run `npm test`.
- [x] Build release, install with `adb install -r`, and verify both spaces.
