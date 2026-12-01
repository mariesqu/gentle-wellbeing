# gentle-wellbeing

Water and stand-up reminders for [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) (and any [Pi](https://pi.dev) host that loads extensions).

Every hour the terminal rains pixel drops that fill a glass. Every 20 minutes a little figure gets up from its desk and stretches. Both take over the whole screen for a few seconds, so you actually notice them, and neither one steals a single keystroke.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D22.18-green.svg)
![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen.svg)

> **Independent community extension.** Not affiliated with, endorsed by or maintained by Gentleman Programming or the Gentle Shell maintainers. "Gentle Shell" is named only to say what this extension is compatible with. See [Credits](#credits-and-licence).

<table>
<tr><th>Water, every hour</th><th>Stand up, every 20 minutes</th></tr>
<tr>
<td><img src="assets/water.gif" width="450" alt="Pixel drops fall, splash and fill a glass"></td>
<td><img src="assets/stand.gif" width="450" alt="A figure gets up from its desk and stretches"></td>
</tr>
</table>

*Recorded from a real Gentle Shell session in a clean 100×30 terminal. Both reminders fill the whole terminal.*

## Contents

- [Install](#install)
- [Use](#use)
- [Mental model](#mental-model)
- [Configuration reference](#configuration-reference)
- [Privacy and security](#privacy-and-security)
- [Compatibility](#compatibility)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Listing on Gentle Hub](#listing-on-gentle-hub)
- [Credits and licence](#credits-and-licence)

## Install

You need Gentle Shell (or Pi) and a terminal that is at least 40 columns by 14 rows.

**As a Pi package** (recommended). Pi packages can be installed from git; the tag is the version, so pin it and updates stay deliberate. A GitHub Release is not needed, only the tag:

```bash
# Gentle Shell
gentle-shell install git:github.com/mariesqu/gentle-wellbeing@v0.1.0

# Plain Pi
pi install git:github.com/mariesqu/gentle-wellbeing@v0.1.0
```

Pi packages run code with your user's permissions. [Read the source](extensions/wellbeing/) first; it is about 550 lines with no dependencies.

**Manually**, as a user extension (works anywhere extensions are auto-discovered):

```bash
git clone https://github.com/mariesqu/gentle-wellbeing.git
mkdir -p ~/.gentle-shell/agent/extensions
cp -R gentle-wellbeing/extensions/wellbeing ~/.gentle-shell/agent/extensions/wellbeing
```

Linked Pi homes use `~/.pi/agent/extensions/` instead. Then restart, or run `/reload`.

Both reminders are **on by default** the moment the extension loads.

## Use

Try both right away:

```
/wellbeing test water
/wellbeing test stand
```

Everything else is the `/wellbeing` command:

| Command | What it does |
|---|---|
| `/wellbeing` | Show the current settings |
| `/wellbeing on` · `off` | Turn both reminders on or off |
| `/wellbeing water on` · `off` · `<min>` | Water reminder; minutes: 20, 30, 45, 60, 90, 120 |
| `/wellbeing stand on` · `off` · `<min>` | Stand-up reminder; minutes: 20, 30, 45, 60 |
| `/wellbeing motion off` | Show a still card for 4 s instead of the animation (`on` restores it) |
| `/wellbeing test water` · `stand` | Play one now |

Settings are saved immediately and survive restarts.

## Mental model

Three small ideas explain everything this extension does. The file layout mirrors them.

### 1. A clock that counts from launch, not from "now"

Reminders fall on **whole multiples of the interval since Gentle Shell opened**. With a 20-minute stand-up, you get one at 20:00, 40:00, 60:00 and so on after launch.

Why this matters:

- **Changing the interval doesn't reset the wait.** Switching from every 60 to every 45 minutes at minute 50 means the next one is in 40 minutes (minute 90), not 45 minutes from now. You never lose or double a reminder by tweaking settings.
- **It is predictable.** The next reminder time is a pure function of `(interval, elapsed)`: `interval − (elapsed mod interval)`. It is never zero: a reminder due this very instant has just fired, so the next one is a full interval away.
- **`/reload` keeps the same clock.** The launch time lives for the whole process, not per session.

After a reminder fires, the next wait is measured one second later so a timer that wakes slightly early cannot count the same reminder twice.

If the water and stand-up reminders are due at the same moment (every hour with default settings), they play **one after the other**, never on top of each other, and a reminder already waiting in line is not queued twice.

### 2. A scene is a pure function of time

An animation is not a sequence of timers and side effects. It is one function:

```
frame(kind, t, width, height, every, paint) → string[]      t ∈ [0, 1]
```

Given how far through the show we are (`t`) and the terminal size, it returns exactly `height` lines of exactly `width` columns. The host just asks for a new frame every ~80 ms. That design gives you:

- **Testability.** Frames are plain strings, so the tests check every frame at several sizes for exact width and height, with no terminal involved.
- **Resize safety.** The size is read on every frame, so resizing the terminal mid-animation just works.
- **A free "still" mode.** Reduced motion is the same function evaluated at its final state, with the glass full.

The scenes:

- **Water (6 s).** Drops fall with gravity (slow, then fast), splash with a small ripple, and each one that lands raises the glass level. The card says when the next glass is due. Everything fades at the end.
- **Stand (8 s).** The figure sits at the desk, rises as the chair rolls back, then stretches in a loop while a progress bar fills and sparkles twinkle. Only the progress bar and the stretch cycle use `t`; the layout is centred from the terminal size.

Randomness (drop positions, sparkles) comes from a seeded hash of the drop's index, so the same frame always looks the same. That is what makes the output testable.

### 3. An overlay that looks at everything and touches nothing

The scene is drawn as a full-width, non-capturing overlay on top of Gentle Shell. "Non-capturing" is the key promise: **keys keep going to your editor**. The screen is covered while the scene plays, so what you type in those seconds goes in without being visible. If that bothers you, run `/wellbeing motion off` (a calmer, 4-second still card) or pick longer intervals.

Failure is designed to be boring, never loud. A reminder degrades to a **one-line notice** if the terminal is smaller than 40×14, if you are not in the TUI (print or RPC modes), or if the overlay fails to start (then the reminder is skipped quietly). A watchdog closes the overlay a few seconds after it should have ended, and nothing in the reminder path can throw into the host.

### How the code is organised

| File | Role |
|---|---|
| [`extensions/wellbeing/core.ts`](extensions/wellbeing/core.ts) | Everything that decides *what* and *when*: config parsing, timing, frames, `/wellbeing` parsing. No Pi imports. |
| [`extensions/wellbeing/index.ts`](extensions/wellbeing/index.ts) | The thin wiring: timers, the queue, the overlay, the command, reading and writing the settings file. |
| [`tests/core.test.ts`](tests/core.test.ts) | Tests for the above, run with `node --test`. |

## Configuration reference

Settings live in one file, `wellbeing-reminders.json`, in the Pi agent directory (`$PI_CODING_AGENT_DIR`, default `~/.gentle-shell/agent`). `/wellbeing` writes it for you; you can also edit it by hand:

```json
{
  "water": { "enabled": true, "everyMinutes": 60 },
  "stand": { "enabled": true, "everyMinutes": 20 },
  "animate": true
}
```

Missing or invalid values fall back to the defaults **field by field**: an interval that isn't offered (say `"everyMinutes": 7`) keeps your on/off switch and uses the default interval. A missing or corrupt file means defaults.

Environment: `NO_COLOR` turns colors off; `PI_CODING_AGENT_DIR` moves the settings file.

## Privacy and security

This extension has no network access, starts no processes, collects no telemetry, has no runtime dependencies, and reads only your home directory path, `PI_CODING_AGENT_DIR`, `NO_COLOR` and the terminal size. It writes a single file, `wellbeing-reminders.json`. Details and how to report a vulnerability are in [SECURITY.md](SECURITY.md).

## Compatibility

- Requires Node.js 22.18 or newer (the tests use Node's built-in TypeScript support) and a Pi version with `ctx.ui.custom()` overlays and `nonCapturing` overlay options.
- Checked on macOS with Gentle Shell 5.1: Ghostty (by hand), Terminal.app, and a clean pseudo-terminal under `xterm` (16 colours, 80×24), `xterm-256color` (100×30), `screen-256color` (120×40) and `NO_COLOR`. The overlay appears at exactly 40×14, and at 39×13 it falls back to the one-line notice. Typing while a reminder plays still reaches the editor.
- Checked on **Windows** by the author, from both Windows PowerShell 5 and PowerShell 7: `gentle-shell install git:github.com/mariesqu/gentle-wellbeing@v0.1.0` installs and both reminders play.
- **Not verified yet:** Linux and other terminals. Reports are welcome (please say which terminal you use).
- The scene uses Unicode block and box-drawing characters and a 256-colour blue for the water.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Nothing ever shows | Run `/wellbeing`; check neither reminder is `off`. Run `/wellbeing test stand`. If it only prints one line, the terminal is under 40×14 or you are not in the TUI. |
| Wrong blue / no colour | `NO_COLOR` is set, or the terminal lacks 256 colours. |
| Reminders show twice | The extension is installed twice (package and a manual copy). Keep one. |
| Interval doesn't change | Water accepts 20, 30, 45, 60, 90, 120; stand accepts 20, 30, 45, 60. Anything else is rejected with a message. |
| Settings don't persist | The agent directory isn't writable; `/wellbeing` shows a warning when saving fails. |

## Development

```bash
npm test        # node --test, Node 22.18+
```

The tests are the contract: exact-size frames at several terminal sizes, timing rules, config fallbacks and the `/wellbeing` parser. See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow.

## Listing on Gentle Hub

Gentle Hub is the community catalogue at <https://gentlemanprogramming.com/gentle-hub/>. A public repository is listed by adding GitHub topics: `gentle-shell-package` for a Gentle Shell resource, plus the optional subtype `gentle-shell-extension`. Discovery is eventual and no schedule is promised. This repository will be tagged that way once it is published.

## Credits and licence

- The water reminder is a port of the idea, interval options and timing model of the water reminder in [gentle-shell-gpui](https://github.com/Gentleman-Programming/gentle-shell-gpui) (MIT, Gentleman Programming). The code was written from scratch for a terminal; the stand-up reminder is original to this package.
- Built on [Pi](https://pi.dev)'s extension API.
- [MIT](LICENSE) © 2026 Mario Esquivel.
