# Security Policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| 2.5.x   | Yes       |
| < 2.5   | No        |

## Reporting a vulnerability

Do not open a public issue for a security vulnerability.

Report it privately via a GitHub Security Advisory on this repository, or by contacting the repository owner. Include the version, steps to reproduce, and the impact.

We will confirm receipt, investigate, and publish a fix. Please allow reasonable time for a fix before public disclosure.

## What this extension does and does not do

- It can auto-click Muse approval cards, including Send actions when you enable Allow + Send.
- It can send an Auto-Loop continue prompt when you enable Auto-Loop.
- It can close inactive tabs when Smart Tab Guard is enabled.
- It can click Continue with Google and select the Google account you configured when Auto-Login is enabled.
- It stores settings, counters, Activity Log entries, and login rules locally in your browser profile.
- It checks GitHub for updates and can download an update ZIP from this repository.
- The optional native updater replaces files only inside the Muse Pilot extension folder. Review `setup-auto-updater.bat` or `setup-auto-updater.sh` before running either script.
- It does not enter passwords, OTP codes, passkeys, or CAPTCHA answers for you.
- Default Safety Guard rules block checkout, purchase, payment, billing, and permanent deletion cards.
- Auto-approving removes the human check on what Muse can access. Start with Observe Only, use Allow only first, and pause Muse Pilot when you do not need it.
