# Movie Night Version Admin Design

## Goal

Build a deployable version management backend under `web/` that exposes the App update API, caches GitHub release APKs asynchronously, and provides a single-admin React dashboard.

## Architecture

- Go HTTP service serves public API, admin API, cached APK files, and the embedded React SPA.
- React uses Vite, Tailwind CSS, and shadcn/ui.
- Production deployment contains one Go binary, `config.yaml`, and a writable `data/` directory.
- The frontend build output is embedded into the Go binary with `go:embed`.

```text
web/
├── cmd/server/main.go
├── internal/api/
├── internal/auth/
├── internal/cache/
├── internal/config/
├── internal/github/
├── internal/state/
├── frontend/
├── config.example.yaml
├── go.mod
└── Makefile
```

## Public API

`GET /api/app/version`

Response fields match the existing App contract:

```json
{
  "latestVersion": "1.1.2",
  "forceUpdate": false,
  "updateUrl": "https://github.com/.../Movie-Night-v1.1.2.apk",
  "releaseNotes": "...",
  "size": 55622410
}
```

- Query GitHub's latest non-draft, non-prerelease release.
- Normalize tags by removing a leading `v`.
- Select the APK asset from the release.
- Default `forceUpdate` to `false`.
- Cache GitHub release metadata for five minutes.

## APK Cache Flow

1. Find the latest release and its APK asset.
2. Check `data/cache/versions/{tag}/{assetName}`.
3. If the completed local file exists and validates, return the local URL.
4. If the file is absent, immediately return the GitHub asset URL and start one asynchronous cache job.
5. If a cache job is running or failed, return the GitHub URL; do not block the request.
6. Download to a `.part` file, validate size and GitHub digest when available, then atomically rename.
7. Deduplicate concurrent cache jobs by tag and asset name.
8. Keep the newest three cached versions; remove older version directories.

Local URL format:

```text
{publicBaseURL}/downloads/{tag}/{assetName}
```

`GET /downloads/{tag}/{assetName}` serves the cached file with normal HTTP range support.

## Force Update State

- The dashboard has one switch for the current latest version.
- Default state is non-forced.
- State is persisted in `data/state.json`.
- If the latest version changes, the switch automatically resets to `false`.
- Toggling the switch updates the public API result immediately.

## Admin API

- `POST /api/admin/login`
- `POST /api/admin/logout`
- `GET /api/admin/session`
- `GET /api/admin/release`
- `POST /api/admin/cache/retry`
- `PUT /api/admin/force-update`

All admin endpoints except login require a valid session.

## Authentication

- One administrator account is read from `config.yaml`.
- Store a bcrypt password hash, never a plaintext password.
- Session secret comes from an environment variable.
- Successful login sets an `HttpOnly`, `Secure`, `SameSite=Lax` cookie.
- Sessions expire according to configuration and can be cleared by logout.

## Configuration

`config.yaml` contains:

```yaml
server:
  listen: "0.0.0.0:8080"
  publicBaseURL: "https://movie.vexai.com"

github:
  owner: "SweetSunnyFlower"
  repo: "MovieNight"
  tokenEnv: "GITHUB_TOKEN"

cache:
  dir: "./data/cache"
  releaseTTL: "5m"
  retentionVersions: 3
  timeout: "30m"

admin:
  username: "admin"
  passwordHash: "<bcrypt hash>"
  sessionSecretEnv: "SESSION_SECRET"
  sessionTTL: "12h"

state:
  path: "./data/state.json"
```

GitHub token and session secret are read from environment variables.

## Admin Dashboard

- Login page with username/password form.
- Latest release overview: version, tag, publish time, release notes, APK name, size and GitHub URL.
- Cache card: uncached, downloading, cached, or failed; show progress, local URL, GitHub URL, error, and a retry action.
- Force update card: one switch scoped only to the current latest version.
- Recent cached versions table: version, asset, size, cached time, local download action.
- Header actions: refresh GitHub release data and logout.
- Responsive light/dark UI using shadcn Card, Button, Badge, Switch, Table, Dialog, Toast and Skeleton components.

## Error Handling

- GitHub failures never make the public API return an empty version; the service returns the last successful cached metadata while it is still usable.
- Cache download failures are visible in the admin dashboard and do not affect the public GitHub download URL.
- Invalid or partial cache files are never exposed as local downloads.
- All public responses use JSON content type except APK downloads and SPA assets.

## Security

- GitHub and session secrets are environment variables only.
- Admin cookies are HttpOnly and Secure in production.
- Config and state files are not served by the static handler.
- Download routes use allow-listed version/tag and asset names.
- The SPA static handler never serves `data/` or configuration files.

## Testing

- Go unit tests for tag normalization, release/asset selection, state transitions, auth and cache path validation.
- HTTP tests for the public response, admin authorization, force-toggle behavior and local APK serving.
- Frontend build and type checks.
- A local integration run with a mocked GitHub server.
- Manual deployment smoke test using the real GitHub repository.

## Non-Goals

- Multiple administrators or role-based access.
- Editing `config.yaml` from the browser.
- General-purpose GitHub release browser or pagination.
- Proxying APK directly on the first request.

## Success Criteria

- The existing App can call `/api/app/version` without response-shape changes.
- First request returns a GitHub APK URL and starts caching asynchronously.
- Later requests return the local URL after the APK is fully cached.
- The admin can log in, view cache state, retry failures and toggle forced update for the latest release.
- Force update defaults to false and resets when the latest version changes.
- The service runs as one Go binary with a YAML config and writable data directory.
