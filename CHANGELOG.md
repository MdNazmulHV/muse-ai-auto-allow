# Changelog

All notable changes to this project are documented here.

## [2.5.0] - 2026-12-14

### Added
- Renamed the extension to Muse Pilot, with new icons and an icon-first popup.
- One-click toggles for Auto-Allow, Auto-Loop, Smart Tab Guard, and Auto-Login.
- Allow only and Allow + Send modes, so Send actions can be kept manual.
- Auto-Loop continue prompt with idle time, maximum turns, custom prompt, goal anchor, and hard stops for OTP, 2FA, passkey, CAPTCHA, usage limits, payment approval, account restriction, and rate limits.
- Smart Tab Guard with a 15-tab default cap, finished-tab closing, and protection for pinned, active, and muse.ai tabs.
- Auto-Login for Continue with Google, configured account selection, per-site email rules, excluded login domains, login-tab opening from Muse cards, and resume after sign-in.
- MAIN world shadow DOM hook for Muse and XIRUS controls, including Take control and Done states.
- Update and Reload with GitHub version checking, ZIP download, and optional native updater setup scripts for Windows, Linux, and macOS.

### Changed
- Repository details corrected to MdNazmulHV/muse-ai-auto-allow in the manifest, background worker, popup, README, privacy policy, and security policy.
- README, privacy policy, and security policy updated for all-URL host permission, tab access, downloads, native messaging, Auto-Loop, Tab Guard, and Auto-Login.
- Release workflow now packages muse-pilot-v2.5.0.zip and excludes the cover image and local updater files.

## [2.0.0] - 2026-12-10

### Added
- Safety Guard deny-list: inspects each approval card before clicking and blocks checkout, purchase, payment, billing, credit card, place order, pay now, wire transfer, permanently delete, delete account, delete repository, and drop table, plus custom keywords from the popup Safety Guard tab. Blocked actions show a red ! badge and need manual approval.
- Three operating modes in the popup: Auto Approve, Observe Only (dry-run logging, blue OBS badge), and Paused.
- Activity Log in the popup: last 30 approved, blocked, and observed actions with timestamp, site, button label, and card summary. Stored only in chrome.storage.local.
- Circuit breaker: auto-pauses with a red LIM badge if clicks exceed 25 per minute, with a 3-retry cap per button.
- More allow options expander: opens a More allow options menu to reveal Always allow instead of settling for a single-use Allow.
- Review banner auto-opener: clicks Review on Needs review side-chat and scheduled-task banners on muse.ai, with a 10 second cooldown.
- Popup rebuilt as a 3-tab UI: Controls, Activity Log, Safety Guard. Background service worker now syncs the action badge (NEW, OBS, !, LIM).

### Changed
- Content script grew from 442 lines (v1.6.0) to 774 lines. Mode replaces the old enabled boolean; legacy enabled setting migrates to Auto or Paused.
- Icons are unchanged from v1.6.0 (same files, despite the build script claiming new icons).
- The v2.0.0 build script as pasted had broken indentation in its final section (README write, JS check loop, ZIP packaging). Fixed locally before running; the generated files were verified with node --check.
- Trust list from the v1.7 plan is not in v2.0.0. Still missing.
- The short README in the build script was not used. The SEO README in this repo was kept and updated.

## [1.6.0] - 2026-12-10

### Added
- Background tab support: keeps muse.ai tabs awake (autoDiscardable false), pulses background tabs every 30 seconds, and bypasses setTimeout throttling in hidden tabs with queueMicrotask, so approvals click instantly in background tabs.
- Muse from Meta overlays: approves Always allow / Allow prompts rendered by Muse from Meta on other pages, with a popup checkbox to turn it off (allSitesMode, on by default).
- Foreground delay option Instant (0.25s) in the popup, next to Balanced (1.5s) and Safe (3.0s).
- Manifest: added `tabs` permission, host permission changed to all URLs, content script matches all URLs.
- Release workflow now packages the ZIP with Python instead of jq and zip, and excludes .gitignore, update.bat, update.sh, and .github from the release asset.

### Changed
- Content script logic now gates clicks to Muse contexts on non-muse.ai pages (Muse from Meta text, muse/xirus/approval markers, or Always allow for this recipient).
- README: removed all em dashes, per the project style rule.

## [1.5.0] - 2026-12-09

### Added
- GitHub update checker in `background.js`: checks the remote `manifest.json` on GitHub every 30 minutes, on install, and on startup. Shows a NEW badge and a Download ZIP button in the popup when a newer version exists.
- Popup GitHub bar with repo link, version status, and a Sync Check button that triggers an immediate update check.
- `update.bat` (Windows) and `update.sh` (Linux/macOS) for one-click local sync from GitHub: `git fetch origin main` then `git reset --hard origin/main`.
- `.github/workflows/release.yml`: packages an extension ZIP and creates a GitHub Release on every push to main.
- Manifest: added `homepage_url`, `alarms` permission, and host permissions for `raw.githubusercontent.com` and `api.github.com`.

### Changed
- Content script logic is unchanged from v1.4.0, only the version comment.
- Icons are unchanged from v1.4.0.

## [1.4.0] - 2026-12-09

### Added
- Priority 1 now includes `Always allow for this recipient` and scoped variants (`for this page / chat / session / tool / action / integration`).
- Custom React pill buttons: Allow controls rendered as clickable div or span elements are now found and clicked.
- More clickable roles recognised: `menuitem`, `option`, and links.
- Label length limit raised from 55 to 80 characters, so longer Allow labels are recognised.
- Elements containing headings, paragraphs, lists, tables, or forms are now rejected, so container text is not mistaken for a button.

### Changed
- Popup text now mentions `Always allow for this recipient`.

## [1.3.0] - 2026-12-09

### Added
- Priority 1: `Always allow` / `Allow always` selected first when available.
- Priority 2: `Allow` / `Allow once` / `Allow for session` fallback.
- Smart deduplication: prefers the main chat card over the right-hand "Needs review" sidebar, with a 2.8 second cooldown to prevent double-clicks.
- Configurable click delay: Fast (0.4s), Balanced (1.5s), Safe (3.0s).
- Popup with on/off toggle, click counter, and last action.
- Background service worker re-injects the content script into open muse.ai tabs on install and startup.
- Shadow DOM and iframe support.
- Rejects accordion headers and hidden or disabled buttons.

### Changed
- Manifest V3, scope limited to `muse.ai` only.
