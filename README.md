# Muse Pilot

![Muse Pilot cover](cover.png)

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue.svg)
![Brave](https://img.shields.io/badge/Brave-Compatible-orange.svg)
![Chrome](https://img.shields.io/badge/Chrome-Compatible-yellow.svg)
![Version](https://img.shields.io/badge/Version-2.5.0-brightgreen.svg)

**Muse Pilot** is a Brave and Chrome Manifest V3 extension for long autonomous Muse sessions on [muse.ai](https://muse.ai). It is the updated version of Muse AI Auto Allow. It can approve Muse permission cards, keep an idle Muse chat moving with an Auto-Loop prompt, guard against tab overload, help with Google sign-in steps, and check GitHub for updates.

> Keywords: muse pilot, muse ai auto allow, muse.ai auto approve, auto click allow, muse autonomous, auto continue prompt, chrome extension, brave extension, manifest v3, meta muse automation.

## Contents

- [Features](#features)
- [Install](#install)
- [Usage](#usage)
- [Safety](#safety)
- [Permissions](#permissions)
- [Update and Reload](#update-and-reload)
- [Privacy](#privacy)
- [বাংলায়](#বাংলায়)

## Features

- **Auto-Allow:** clicks **Always allow** first, including scoped variants such as **Always allow for this recipient**, then falls back to **Allow** or **Allow once**.
- **Allow only or Allow + Send:** choose whether Send actions are included. Allow only is the safer choice.
- **Blue primary buttons:** optional support for Muse approval controls rendered as blue primary buttons, pill buttons, clickable divs, spans, menu items, and shadow DOM elements.
- **Review banners:** opens Needs review banners from side chats and scheduled tasks so hidden approvals can surface.
- **Background tabs:** keeps muse.ai tabs awake and pulses background tabs so approvals do not stall when the chat is not focused.
- **Auto-Loop:** when enabled, sends a continue prompt after the selected idle time. The default prompt tells Muse not to repeat completed work, decide small matters itself, skip blocked items, and find the next relevant safe task inside the same goal.
- **Auto-Loop hard stops:** stops for OTP, 2FA, passkey, CAPTCHA, usage limits, payment approval, account restriction, and rate limits.
- **Smart Tab Guard:** caps open tabs at 15 by default and closes inactive finished or done tabs. Pinned tabs, active tabs, and muse.ai tabs are protected.
- **Auto-Login:** can click Continue with Google, select the configured Google account, open login tabs from Muse cards, and resume after sign-in. Excluded login domains and per-site email rules are supported.
- **Observe Only:** logs what would have been clicked without clicking.
- **Safety Guard:** blocks cards matching checkout, purchase, payment, billing, credit card, place order, pay now, wire transfer, permanently delete, delete account, delete repository, drop table, and your custom keywords.
- **Activity Log:** stores the last 30 approved, blocked, and observed actions locally.
- **Circuit breaker:** pauses if clicks exceed 25 in one minute.
- **Update and Reload:** checks this GitHub repository for a newer manifest version and can download the update ZIP. Full automatic replacement and reload needs the optional native updater setup below.

## Install

1. Download the latest release ZIP from [Releases](https://github.com/MdNazmulHV/muse-ai-auto-allow/releases), or clone the repository:

   ```bash
   git clone https://github.com/MdNazmulHV/muse-ai-auto-allow.git
   ```

2. Extract the ZIP if needed.
3. Open `brave://extensions` in Brave, or `chrome://extensions` in Chrome.
4. Turn on **Developer mode**.
5. Click **Load unpacked** and select the extracted folder.
6. Open [muse.ai](https://muse.ai), reload the tab, and open the Muse Pilot popup.

Chrome and Brave do not allow a silent install of an unpacked extension from the terminal alone. The Load unpacked step must be done in the browser.

## Usage

1. Start with **Observe Only** and check the Activity Log.
2. Turn on **Auto-Allow** when the observed actions look correct.
3. Use **Allow only** first. Turn on **+ Send** only when you understand that messages may be sent without a manual click.
4. Turn on **Auto-Loop** only for a chat with a clear goal and clear stop rules.
5. Turn on **Tab Guard** only if you accept that inactive finished tabs, and then the oldest inactive tabs above the cap, will be closed.
6. Turn on **Auto-Login** only for your own accounts. Set the default Google account, per-site rules, and excluded domains in Settings.
7. Pause Muse Pilot when you do not need autonomous work.

## Safety

Auto-approving removes the human check on what Muse can access. Use Muse Pilot only on your own account and your own browser profile.

- Payment, checkout, purchase, billing, and permanent deletion cards are blocked by the default Safety Guard.
- OTP, password, passkey, CAPTCHA, identity verification, and account restriction steps still need you.
- Auto-Loop can spend usage allowance. Set a maximum number of turns.
- Tab Guard can close inactive tabs above the cap. Pin any tab you must keep.
- Auto-Login can select a Google account. Check the configured email before enabling it.
- The extension runs on all URLs so it can detect Muse overlays and login flows outside muse.ai. Review the permissions before installing.

## Permissions

- `storage`: saves settings, counters, and the Activity Log locally.
- `scripting`: injects and pulses the content scripts in open tabs.
- `alarms`: runs update checks and background keepalive checks.
- `tabs`: finds muse.ai tabs, prevents discarding, and powers Smart Tab Guard.
- `downloads`: downloads the update ZIP from GitHub.
- `nativeMessaging`: talks to the optional local updater you install yourself.
- Host permission `<all_urls>`: detects Muse overlays, approval cards, and Google sign-in flows on pages Muse opens.

## Update and Reload

Muse Pilot checks `manifest.json` in this repository every 30 minutes, on install, and on startup.

Without the native updater, Update and Reload downloads the ZIP and you extract it over the extension folder manually, then click Reload in `brave://extensions` or `chrome://extensions`.

For full automatic replacement and reload, run the setup script from the extension folder once:

Windows:

```bat
setup-auto-updater.bat
```

Linux or macOS:

```bash
./setup-auto-updater.sh
```

The setup script registers a local native messaging host named `com.xirus.muse_auto_allow_updater`. It only replaces files inside the Muse Pilot extension folder with the ZIP downloaded from this repository. Review the script before running it.

If you installed from a Git clone, `update.bat` or `update.sh` can also sync the folder from GitHub. Those scripts use `git reset --hard`, so local changes in that folder will be discarded.

## Privacy

No analytics, no tracker, and no developer server. Settings, counters, Activity Log entries, configured login email addresses, site rules, and excluded domains are stored in `chrome.storage.local` on your device.

The only network request made by the extension itself is the GitHub update check and update ZIP download from this repository. Full details are in [PRIVACY.md](PRIVACY.md).

## Project files

- `manifest.json`: Manifest V3 configuration
- `content.js`: approval detection, Auto-Loop, Auto-Login, and Safety Guard
- `shadow-hook.js`: MAIN world hook for Muse shadow DOM controls
- `background.js`: tab guard, keepalive, badge, and GitHub update logic
- `popup.html` and `popup.js`: icon-first controls, settings, and Activity Log
- `setup-auto-updater.bat` and `setup-auto-updater.sh`: optional native updater setup
- `icons/`: extension icons
- `CHANGELOG.md`: version history
- `PRIVACY.md` and `SECURITY.md`: privacy and security policies

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). One fix or one feature per pull request, and test with Load unpacked before opening a pull request.

## Security

See [SECURITY.md](SECURITY.md). Do not open a public issue for a vulnerability. Use a GitHub Security Advisory.

## Changelog

See [CHANGELOG.md](CHANGELOG.md). Current version: **2.5.0** (14 December 2026).

## License

MIT. See [LICENSE](LICENSE).

Unofficial project. Not affiliated with Meta or Muse.

## বাংলায়

আমি মো. নাজমুল হাসান ভূঁইয়া, টাঙ্গাইল থেকে। MBSTU তে BBA Management পড়ছি। AI দিয়ে vibe coding করে মানুষের কাজে লাগে এমন টুল আর ওয়েবসাইট বানাই। Muse Pilot বানিয়েছি যাতে Muse autonomous কাজ করার সময় Allow card, idle chat, বেশি tab, আর Google sign-in এর মতো জায়গায় বারবার আটকে না যায়।
