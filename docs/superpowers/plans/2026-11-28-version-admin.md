# Version Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Build the Go + React version management backend described in `docs/superpowers/specs/2026-11-28-version-admin-design.md`.

**Architecture:** One Go binary serves JSON APIs, cached APKs, and an embedded React shadcn SPA.

**Tech Stack:** Go 1.23, net/http, YAML, bcrypt, React, Vite, TypeScript, Tailwind CSS, shadcn/ui.

---

### Task 1: Go service skeleton

**Files:** `web/go.mod`, `web/cmd/server/main.go`, `web/internal/config/config.go`

- [x] Create module and config loader.
- [x] Validate required fields and environment-backed secrets.
- [x] Add `config.example.yaml`.

### Task 2: GitHub and state

**Files:** `web/internal/github/client.go`, `web/internal/state/store.go`

- [x] Fetch latest stable release and normalize `v` tags.
- [x] Select the APK asset.
- [x] Cache release metadata for five minutes.
- [x] Persist and reset force-update state when the latest version changes.

### Task 3: APK cache

**Files:** `web/internal/cache/manager.go`

- [x] Resolve local file status and local URL.
- [x] Start one asynchronous download per release asset.
- [x] Download to `.part`, validate digest and size, then atomically rename.
- [x] Retain the latest three versions and expose progress/error state.

### Task 4: API and auth

**Files:** `web/internal/auth/session.go`, `web/internal/api/server.go`

- [x] Add bcrypt login and signed HttpOnly sessions.
- [x] Add public and admin endpoints from the design.
- [x] Serve APK files and embedded SPA assets.
- [x] Add HTTP tests for auth, update response and cache behavior.

### Task 5: React admin

**Files:** `web/frontend/**`

- [x] Scaffold Vite React TypeScript and shadcn.
- [x] Build login, release overview, cache card, force toggle and cached versions table.
- [x] Add loading, empty, error, retry and copy states.
- [x] Proxy `/api` during Vite development.

### Task 6: Build and verify

- [x] Run Go tests and `go vet`.
- [x] Build frontend and embed it into the Go binary.
- [x] Run the binary with a mock/real GitHub response.
- [x] Verify login, cache fallback, local URL switch, retry and force toggle.
- [x] Document deployment commands.
