# Agent Autopilot

Your agent is not slow. It is waiting for you to click Allow. Again.

Agent Autopilot removes the babysitting from long AI agent sessions in Chrome, Edge, and Firefox. You set the rules once. It handles the repetitive prompts, and it stops the moment a human check appears.

[![Watch the demo](https://img.youtube.com/vi/xP8MlW8Vbc8/maxresdefault.jpg)](https://www.youtube.com/watch?v=xP8MlW8Vbc8)

Watch: https://www.youtube.com/watch?v=xP8MlW8Vbc8

## Install

Current version: **3.3.3**

- Chrome: https://chromewebstore.google.com/detail/ljhojlgcojmjopkblpljepehpkfepnao
- Edge: https://microsoftedge.microsoft.com/addons/detail/agent-autopilot/0RDCK9L1XXW9
- Firefox: https://addons.mozilla.org/en-US/firefox/addon/agent-autopilot/

## What it does

- **Auto-Allow permission prompts** - watches supported AI chat tabs for permission cards matching your pattern, opens split buttons such as "Allow once", and picks "Always allow" when the site offers it. Pauses immediately on CAPTCHA or human verification. It never solves one.
- **Email-card auto-approve** (new in 3.3.3) - a separate toggle auto-approves email send and draft cards, independent from command and permission boxes, with multilingual detection. Turn email approval off while keeping command approval on, or the other way around.
- **Dashed-option steering** - when an agent stalls behind dashed single-choice option boxes, it sends your steering prompt instead of locking you into one option, with cooldowns and per-thread caps.
- **Keyword and regex auto-replies** - Exact, Contains, and Regular Expression rules, with JSON export and import.
- **Multi-tab fleet console** - launch batches of agent tabs, watch approval counters and tab health, and broadcast one prompt to every active tab.
- **Six interface languages** - English, Vietnamese, Chinese, Russian, French, and Spanish.

Supported sites out of the box include Muse, ChatGPT, Claude, Gemini, DeepSeek, Grok, Poe, Perplexity, Copilot, and Manus. Any other site can be enabled per-site from the popup.

## Privacy

Everything runs locally in your browser. Settings, rules, saved links, and counters stay in `chrome.storage.local` on your device. No analytics, no telemetry, no external servers, no remote code.

Full policy: https://dankezo.github.io/agent-autopilot/privacy-policy.html

## Control

Every automation is a rule you wrote, every rule can be switched off, and the master switch stops everything at once.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT - see [LICENSE](LICENSE).

## Development

The extension source is in this repository (plain JavaScript, no build step).

- Chrome / Edge: open `chrome://extensions` (or `edge://extensions`), enable Developer mode, choose "Load unpacked", and select this folder.
- Firefox: the store build uses a Firefox manifest variant (`background.scripts`, sidebar action, Gecko ID `agent-autopilot@dannyphan.me`). For local testing, load `manifest.json` via `about:debugging` > "Load Temporary Add-on"; the side panel API is Chrome/Edge-only and is guarded at runtime.
