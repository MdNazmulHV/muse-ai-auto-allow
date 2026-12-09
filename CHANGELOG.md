# Changelog

All notable changes to this project are documented here.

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
