# Muse AI Auto Allow

![Muse AI Auto Allow cover](cover.png)

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue.svg)
![Brave](https://img.shields.io/badge/Brave-Compatible-orange.svg)
![Chrome](https://img.shields.io/badge/Chrome-Compatible-yellow.svg)
![Version](https://img.shields.io/badge/Version-2.0.0-brightgreen.svg)

## Contents

- [Install](#install)
- [Support](#support)
- [Security](#security)
- [বাংলায়](#বাংলায়)

**Muse AI Auto Allow** is a Brave and Chrome Manifest V3 extension that automatically approves tool permission prompts on [muse.ai](https://muse.ai). When Muse shows an approval card, the extension clicks **Always allow** first, including **Always allow for this recipient**, or falls back to **Allow**, after a short delay you choose.

> Keywords: muse ai auto allow, muse.ai auto approve, auto click allow, chrome extension auto approve, brave extension, manifest v3, meta muse automation, muse approval card auto click.

## What it does

| Priority | Button | When |
| --- | --- | --- |
| 1 | Always allow / Allow always / Always allow for this recipient | Selected first, whenever it appears |
| 2 | Allow / Allow once / Allow for session | Selected when no persistent allow option exists |

- **Custom React pill buttons:** also finds Allow controls rendered as clickable div or span elements, not only semantic buttons.
- **Background tab support:** keeps muse.ai tabs awake so Brave Memory Saver does not discard them, and bypasses background timer throttling, so approvals click even when muse.ai is in a background tab. Background clicks run instantly, without the foreground delay.
- **Muse from Meta overlays:** also approves Always allow / Allow prompts rendered by Muse from Meta on other pages. Toggle it off in the popup with the "Muse from Meta overlays" checkbox.
- **Scope note:** v1.6.0 requests host permission for all URLs and injects the content script on all pages, so it can catch Muse from Meta overlays anywhere. Clicks are still gated to Muse contexts only.
- **GitHub update checker:** background service worker checks `raw.githubusercontent.com/MdNazmulHV/muse-ai-auto-allow/main/manifest.json` every 30 minutes, and on install and startup. When a newer version is on GitHub, the popup shows a NEW badge and a Download ZIP button.
- **One-click local sync:** `update.bat` (Windows) or `update.sh` (Linux/macOS) runs `git fetch origin main` and `git reset --hard origin/main` in the cloned folder, then Reload in `brave://extensions`. Warning: `reset --hard` discards local changes in that folder.
- **Auto release workflow:** `.github/workflows/release.yml` packages a ZIP and creates a GitHub Release on every push to main.
- **Smart deduplication:** prefers the main chat approval card over the mirrored right-hand "Needs review" sidebar, with a 2.8 second cooldown to prevent double-clicks.
- **Shadow DOM and iframe support:** finds Allow buttons inside shadow roots and same-origin iframes.
- **Configurable delay:** Fast (0.4s), Balanced (1.5s, default), or Safe (3.0s) from the popup.
- **On / off toggle, click counter, and last action** in the popup.
- **Background service worker:** re-injects the content script into open muse.ai tabs on install and startup, so no reload is needed after install.
- **Safe by design:** rejects accordion headers, hidden buttons, and disabled buttons. Never clicks payment or purchase buttons.
- **Safety Guard deny-list (v2.0.0):** inspects each approval card before clicking and blocks high-risk prompts such as checkout, purchase, payment, billing, credit card, place order, permanently delete, delete account, and delete repository, plus any custom keywords you add in the popup. Blocked actions show a red ! badge and need manual approval.
- **Three modes (v2.0.0):** Auto Approve, Observe Only, and Paused. Observe Only logs what would have been clicked without clicking anything, with a blue OBS badge.
- **Activity Log (v2.0.0):** the popup shows the last 30 approved, blocked, and observed actions with time, site, button label, and a short summary. Logs stay on your device only.
- **Circuit breaker (v2.0.0):** auto-pauses with a red LIM badge if clicks exceed 25 in one minute.
- **More allow options expander (v2.0.0):** when Always allow is hidden inside a More allow options menu, the extension opens that menu first instead of settling for a single-use Allow.
- **Review banner auto-opener (v2.0.0):** opens Needs review side-chat and scheduled-task banners on muse.ai so background approvals surface without manual clicks.

## Install in Brave / Chrome

1. Download this repository as a ZIP, or clone it:
   ```bash
   git clone https://github.com/MdNazmulHV/muse-ai-auto-allow.git
   ```
2. Open `brave://extensions` in Brave, or `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the extracted folder.
5. Open `muse.ai`, reload the tab, and keep the extension Active in its popup.

### Install from terminal

You can download the files from the terminal, but the last step still needs one click in the browser. Chrome and Brave do not allow a fully silent install of an unpacked extension from the terminal alone. That is a browser security rule, not a limit of this project.

Windows (PowerShell):

```powershell
git clone https://github.com/MdNazmulHV/muse-ai-auto-allow.git
```

No Git installed? Download the latest release ZIP from the terminal instead:

```powershell
Invoke-WebRequest -Uri https://github.com/MdNazmulHV/muse-ai-auto-allow/archive/refs/heads/main.zip -OutFile muse-ai-auto-allow.zip
Expand-Archive muse-ai-auto-allow.zip -DestinationPath .
```

Linux / macOS:

```bash
git clone https://github.com/MdNazmulHV/muse-ai-auto-allow.git
```

Or without Git:

```bash
curl -L -o muse-ai-auto-allow.zip https://github.com/MdNazmulHV/muse-ai-auto-allow/archive/refs/heads/main.zip
unzip muse-ai-auto-allow.zip
```

Then open `brave://extensions` or `chrome://extensions`, turn on Developer mode, click **Load unpacked**, and select the `muse-ai-auto-allow` folder.

### Update from terminal

If you installed from a clone, update it from the terminal and reload the extension:

Windows:

```bat
update.bat
```

Linux / macOS:

```bash
./update.sh
```

Then click Reload on the extension card in `brave://extensions` or `chrome://extensions`.

## Usage

1. Click the extension icon in your toolbar.
2. Choose a delay: Fast, Balanced, or Safe.
3. Leave it Active while you work on muse.ai. When an Allow card appears, it is clicked automatically after your delay.
4. Click Turn Off in the popup when you do not need it.

## Files

- `manifest.json` - Manifest V3, host permission is all URLs since v1.6.0 (Muse from Meta overlays)
- `content.js` - Finds and clicks the Allow button
- `background.js` - Re-injects the content script into open muse.ai tabs
- `popup.html` / `popup.js` - Mode, delay setting, click count, Activity Log, Safety Guard settings
- `icons/` - Extension icons (in the release ZIP)
- `LICENSE` - MIT License
- `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `PRIVACY.md` - Project policies
- `CHANGELOG.md` - Version history
- `.github/` - Issue templates, pull request template, and CI workflow

## Privacy

No data leaves your device. The extension stores only local settings (on/off, delay, click count, last action) with `chrome.storage.local`. There is no analytics, no tracker, and no server. Full policy in [PRIVACY.md](PRIVACY.md).

## Warning

Auto-approving removes the human check on what Muse can access. Use it only on your own account, and turn it off when you do not need it. Since v1.6.0 the script runs on all pages, but clicks are gated to Muse contexts only.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). One fix or one feature per pull request, and test with Load unpacked before opening a PR.

## Security

See [SECURITY.md](SECURITY.md). Do not open a public issue for a vulnerability, use a GitHub Security Advisory.

## Changelog

See [CHANGELOG.md](CHANGELOG.md). Current version: **2.0.0** (10 December 2026).

## License

MIT. See [LICENSE](LICENSE). Unofficial, not affiliated with Meta or Muse.

## বাংলায়

আমি মো. নাজমুল হাসান ভূঁইয়া, টাঙ্গাইল থেকে। MBSTU তে BBA Management পড়ছি। AI দিয়ে vibe coding করে মানুষের কাজে লাগে এমন টুল আর ওয়েবসাইট বানাই।
