# Changelog

All notable changes to this project are documented here.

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
