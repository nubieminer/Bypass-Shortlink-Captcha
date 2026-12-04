# Shortlink & Captcha Solver

**Chrome (Manifest V3) extension** that automatically solves captchas and skips
shortlink pages using the **Tertuyul API**.

Website: **https://tertuyul.my.id** · Get an API key:
**https://tertuyul.my.id/apikey**

> Educational / personal automation project. You are responsible for complying
> with the terms of service of any website you use it on.

## Demo

[![Watch the demo](https://img.youtube.com/vi/Zp4Y4kMxc6U/hqdefault.jpg)](https://youtu.be/Zp4Y4kMxc6U)

▶️ https://youtu.be/Zp4Y4kMxc6U

## Features

- **Token captchas** — hCaptcha, reCAPTCHA v2/v3, Cloudflare Turnstile.
- **Image captchas** — normal/OCR, AntiBot, AntiBot v2, IconCaptcha/RsCaptcha,
  Upside-Down, and more.
- **Click / grid captchas** — Mcaptchav7 (canvas taps + Arena Gate style),
  AdsLab alcaptcha (hold fingerprint → GIF → ordered icon clicks), and
  slider captchas (piece dropped at the solver-computed center position).
- **Shortlink auto-skip** — a large built-in default host list plus your own
  extra hosts; server-side redirects are intercepted with
  `declarativeNetRequest` before the page can bounce away.
- **AntiBot-aware ordering** — captchas can wait until an AntiBot challenge on
  the page is solved first.
- **Background-safe solving** — trusted input is dispatched through
  `chrome.debugger` and the page is kept active, so solving still works while
  the tab is in the background or an ad opened a new tab.
- **Ad guard during solves** — popups/banners that would swallow clicks are
  neutralized for the duration of the solve.

## Installation (unpacked)

1. Download or clone this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the repository folder.
4. Open the extension popup, paste your API key from
   https://tertuyul.my.id/apikey, and log in.
5. Enable the captcha types you want in the popup.

## Configuration

- **Popup** — account, solver toggles, shortlink toggle, proxy, general behavior.
- **Options page** — blacklist URLs, proxy, site-specific rules, script rules,
  shortlink defaults and extra hosts.
- Settings are stored in `chrome.storage.local`.

## Project layout

```
manifest.json                 Manifest V3 definition
service_worker.js             Background worker + declarativeNetRequest rules
background/background.js      API client, trusted input (tap/hold/drag)
common/                       Shared config and API helpers
content/                      Detector/processor pairs per captcha family
options/  popup/  docs/       Extension UI
assets/                       Icons and images
_locales/                     UI translations
```

Each captcha family lives in `content/captcha/<name>/` with:
- a **hunter** that reads the challenge from the page (often in the MAIN world),
- a **processor** that requests a solution and applies it with trusted input.

## Notes

- No captcha answers or tokens are injected. The extension performs the same
  actions a user would (clicks, holds, drags), and the website itself verifies
  them and issues its own token.
- HAR files, screenshots and local test artifacts are intentionally excluded.

## License

MIT. See [LICENSE](LICENSE).
