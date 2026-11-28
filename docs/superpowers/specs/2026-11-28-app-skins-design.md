# Movie Night App Skins Design

## Goal

Add four selectable appearance skins (黑金 / 橙红 / 蓝金 / 紫金) to the existing
Movie Night app while keeping the current light/dark/system behavior and the
current default palette unchanged.

## Scope

- Keep the existing 明暗模式 setting: 跟随系统 / 浅色 / 深色.
- Add a second, independent 皮肤 setting with five choices:
  默认 / 黑金 / 橙红 / 蓝金 / 紫金.
- Every skin provides both a light and a dark palette.
- Apply the selected palette across the entire app: tabs, home, category,
  search, aggregate search, detail, player controls, settings, dialogs,
  update prompts, navigation theme, and local hard-coded palettes.
- Persist the selection in the existing SQLite app settings table.

## Non-Goals

- User-defined colors or arbitrary color pickers.
- Per-space skins (normal vs hidden space).
- App icon, splash screen, or font changes.
- Animated theme transitions.
- Changing any layout or interaction behavior.

## Existing State

- `src/constants/theme.ts` defines `Colors.light` and `Colors.dark`.
- `src/context/app-theme-context.tsx` stores only the light/dark/system
  preference and resolves `themeName` to `light` or `dark`.
- `useTheme()` returns `Colors[themeName]`.
- Several screens define local `lightPalette` / `darkPalette` constants and
  choose one with `themeName === 'dark'`, so they do not automatically follow a
  future skin.
- `src/app/_layout.tsx` maps the theme to `DarkTheme` or `DefaultTheme` for the
  router navigation theme.

## Theme Model

Two independent preferences:

1. `themePreference`: `system | light | dark` (existing).
2. `skinPreference`: `default | black-gold | orange-red | blue-gold | purple-gold`.

The resolved palette is:

```text
skinPreference + resolved light/dark mode -> one Palette object
```

`themeName` continues to mean `light` or `dark`. Add a separate
`skinPreference` / `skinName` value for components that need it.

### Palette type

Every palette keeps the existing 14 keys:

```text
text, background, backgroundElement, backgroundSelected, textSecondary,
accent, primary, card, cardBorder, ratingHigh, ratingMid, ratingLow,
progressTrack, progressFill
```

The `default` skin reuses the current `Colors.light` and `Colors.dark`
unchanged, so existing users see no visual change until they select a skin.

## Palettes

### 黑金 (black-gold)

| Key | Dark | Light |
| --- | --- | --- |
| text | `#F5F0E6` | `#1A1710` |
| background | `#0A0A0B` | `#F7F4EC` |
| backgroundElement | `#171614` | `#FFFFFF` |
| backgroundSelected | `#24211A` | `#EFE7D6` |
| textSecondary | `#A79F90` | `#6F6758` |
| accent | `#D8B45A` | `#A67C1A` |
| primary | `#D8B45A` | `#A67C1A` |
| card | `#171614` | `#FFFFFF` |
| cardBorder | `#2C2820` | `#E6DCC4` |
| ratingHigh | `#E8C76A` | `#B8891F` |
| ratingMid | `#C9A54A` | `#C99A3A` |
| ratingLow | `#6E675B` | `#9A9385` |
| progressTrack | `#2C2820` | `#E6DCC4` |
| progressFill | `#D8B45A` | `#A67C1A` |

### 橙红 (orange-red)

| Key | Dark | Light |
| --- | --- | --- |
| text | `#FFF1EA` | `#24110A` |
| background | `#120906` | `#FFF6F2` |
| backgroundElement | `#22110B` | `#FFFFFF` |
| backgroundSelected | `#331811` | `#FFE4D9` |
| textSecondary | `#C2A398` | `#7D5A4E` |
| accent | `#FF5A36` | `#D93A18` |
| primary | `#FF5A36` | `#D93A18` |
| card | `#22110B` | `#FFFFFF` |
| cardBorder | `#3B1C12` | `#F2CDBD` |
| ratingHigh | `#FF8A5C` | `#D94A24` |
| ratingMid | `#E8713F` | `#E07A3A` |
| ratingLow | `#7A5A4E` | `#A3948C` |
| progressTrack | `#3B1C12` | `#F2CDBD` |
| progressFill | `#FF5A36` | `#D93A18` |

### 蓝金 (blue-gold)

Blue is the interactive accent; gold is used for ratings and highlights.

| Key | Dark | Light |
| --- | --- | --- |
| text | `#EEF3FF` | `#0D1830` |
| background | `#070B14` | `#F3F7FF` |
| backgroundElement | `#101827` | `#FFFFFF` |
| backgroundSelected | `#18243A` | `#DCE7FF` |
| textSecondary | `#93A2C0` | `#5D6B85` |
| accent | `#3D7BFF` | `#1F5FE0` |
| primary | `#3D7BFF` | `#1F5FE0` |
| card | `#101827` | `#FFFFFF` |
| cardBorder | `#20304C` | `#C9D8F2` |
| ratingHigh | `#D8B45A` | `#B58A1F` |
| ratingMid | `#A98C3E` | `#C49A3A` |
| ratingLow | `#5F6B80` | `#8B93A3` |
| progressTrack | `#20304C` | `#C9D8F2` |
| progressFill | `#3D7BFF` | `#1F5FE0` |

### 紫金 (purple-gold)

Purple is the interactive accent; gold is used for ratings and highlights.

| Key | Dark | Light |
| --- | --- | --- |
| text | `#F4EEFF` | `#1B1029` |
| background | `#0D0814` | `#FAF6FF` |
| backgroundElement | `#1A1126` | `#FFFFFF` |
| backgroundSelected | `#271838` | `#EADDFF` |
| textSecondary | `#A99ABF` | `#6C5D80` |
| accent | `#A66CFF` | `#7A3FE0` |
| primary | `#A66CFF` | `#7A3FE0` |
| card | `#1A1126` | `#FFFFFF` |
| cardBorder | `#322148` | `#DCCBEE` |
| ratingHigh | `#D8B45A` | `#B58A1F` |
| ratingMid | `#A98C3E` | `#C49A3A` |
| ratingLow | `#6B5F7A` | `#8D8598` |
| progressTrack | `#322148` | `#DCCBEE` |
| progressFill | `#A66CFF` | `#7A3FE0` |

## Settings UI

In `src/app/mine/settings.tsx`, keep the existing 主题外观 segmented control as
the first row. Add a second row:

- Title: 皮肤
- Subtitle: 选择应用配色，明暗模式会同时生效
- Control: a horizontally scrollable row of five chips.
- Each chip shows two small swatches (base background + accent) and a label.
- The selected chip gets an accent-colored ring/border.
- Selecting a chip updates the palette immediately and persists `app.skin`.
- The chip previews use the currently resolved light/dark variant.

The existing 自动播放 and other setting rows remain unchanged.

## Data Flow

1. `AppThemeProvider` loads `app.theme` and `app.skin` from SQLite.
2. It normalizes invalid values: unknown skin -> `default`; unknown theme ->
   `system`.
3. It resolves `themeName` from the preference and system scheme.
4. It selects `SKINS[skinPreference][themeName]` as the active palette.
5. `useTheme()` returns that palette. `useThemeName()` keeps returning
   `light` / `dark`.
6. `setSkinPreference` updates in-memory state immediately, then writes to
   SQLite.
7. All screens and components read the palette from the context rather than
   from local light/dark constants.

## Applying the Palette

- `ThemedText` / `ThemedView` and other existing `useTheme()` consumers work
  without API changes.
- Replace local static palettes in:
  `search`, `epg`, `aggregate-search`, `detail`, `live-sources` (index/edit),
  `player`, `app-dialog-context`, `app-version-update-checker`, and the update
  progress modal.
- Use one shared semantic-color helper rather than per-screen guesses:
  - `danger` = `ratingHigh`
  - `inverseText` = `background` (text drawn on `accent` / `primary`)
  - `backdrop` = `rgba(0,0,0,0.58)` for modal backdrops
  - `playerOverlay` = `rgba(0,0,0,0.72)` for player controls
- Do not leave one screen on the old hard-coded light/dark pair.
- Build the router navigation theme from the active palette:
  `background`, `card`, `text`, `border`, `primary`, and
  `notification` (accent). Set `dark: themeName === 'dark'`.

## Persistence and Error Handling

- Add `APP_SKIN_SETTING_KEY = 'app.skin'` and
  `APP_SKIN_DEFAULT = 'default'` to `src/constants/app-settings.ts`.
- Store the skin globally in the existing app settings table, not per space.
- Invalid or missing stored skin -> `default`.
- If the SQLite write fails, keep the in-memory selection for the current
  session and do not crash the UI.

## Testing

- Extract pure helpers for normalization and palette resolution
  (`normalizeSkinPreference`, `resolveThemeName`, `resolvePalette`) and unit
  test:
  - all five skins resolve for both light and dark;
  - unknown values fall back to `default` / `system`;
  - the default skin exactly matches the existing `Colors.light` /
    `Colors.dark` values.
- Run `npx tsc --noEmit`, `npm test`, and `npm run lint`.
- Visual QA on the Android device:
  - all five skins selectable from settings;
  - selecting a skin updates home, settings, detail, search, and player;
  - switching light/dark updates the same skin's variant;
  - killing and reopening the app keeps the selected skin.

## Acceptance Criteria

- The default theme is pixel-identical to the current app.
- The four new skins are selectable and persistent.
- Every skin has a usable light and dark variant.
- No screen remains on a hard-coded default light/dark palette.
- Existing tests pass and the new resolver tests cover fallbacks and all
  skin/mode combinations.
