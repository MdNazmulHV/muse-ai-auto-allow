# Privacy Policy

Last updated: 14 December 2026

## Data collected

Muse Pilot collects no personal data for the developer. There is no analytics, tracker, advertising, or developer server.

## Data stored locally

The extension stores settings and operational state in `chrome.storage.local` on your device, including:

- Operating mode and feature toggles
- Click delay, counters, last action, and the last 30 Activity Log entries
- Safety Guard keywords
- Auto-Loop prompt, goal anchor, idle time, maximum turns, and stop reason
- Tab Guard limit and closed-tab count
- Default Google account email, per-site email rules, and excluded login domains that you enter
- GitHub update check status and downloaded update ZIP path

This data stays in your browser profile unless you delete the extension data or share it yourself.

## Permissions

- `storage`: saves the local settings above.
- `scripting`: injects and pulses content scripts in open tabs.
- `alarms`: schedules update checks and background keepalive checks.
- `tabs`: finds muse.ai tabs, prevents discarding, and powers Smart Tab Guard.
- `downloads`: downloads the update ZIP from GitHub.
- `nativeMessaging`: communicates with the optional local updater that you install yourself.
- Host permission `<all_urls>`: detects Muse overlays, approval cards, and Google sign-in flows on pages Muse opens.

## Network requests

The extension itself checks `raw.githubusercontent.com/MdNazmulHV/muse-ai-auto-allow/main/manifest.json` for updates and downloads the repository ZIP from GitHub when you use Update and Reload. It does not send your settings, Activity Log, email rules, or browsing history to the developer.

## Third parties

GitHub serves the update check and ZIP download. Pages you visit, Muse, and Google sign-in pages process data under their own policies when you use them.

## Contact

For privacy questions, open an issue in this repository.
