# Japandi Capybara

[![Latest release](https://img.shields.io/github/v/release/Stukongeluk/japandi-capybara?color=8a4a32&label=release)](https://github.com/Stukongeluk/japandi-capybara/releases/latest)
[![Claude Code theme](https://img.shields.io/badge/Claude%20Code-theme-c9785a)](#install)
[![Stats on Windows, macOS and Linux](https://img.shields.io/badge/stats-Windows%20%7C%20macOS%20%7C%20Linux-5d7d45)](#notes)
[![Last commit](https://img.shields.io/github/last-commit/Stukongeluk/japandi-capybara?color=9a7652)](https://github.com/Stukongeluk/japandi-capybara/commits/main)
[![Stars](https://img.shields.io/github/stars/Stukongeluk/japandi-capybara?style=flat&color=b07a28)](https://github.com/Stukongeluk/japandi-capybara/stargazers)
[![MIT license](https://img.shields.io/github/license/Stukongeluk/japandi-capybara?color=3f5f7a)](LICENSE)

An animated, light Japandi theme for the Claude desktop app: a sunlit room with a round window, shoji screens, a swaying bonsai, drifting sakura petals, a meditating samurai and two very relaxed capybaras. The motion borrows from hand-drawn anime: held steam frames, petal smears, a head turn with anticipation and overshoot, a dragonfly that darts with speed lines.

![The room while Claude works: the samurai practises sword cuts, the scroll shows the current step and task list, the shoji glow with RAM use](docs/room-working.svg)

*While Claude works: the samurai trains (harder as the CPU works harder), the scroll follows the task list, the sky turns toward sunset as the usage limit runs down, and the room shows CPU, RAM, GPU and context.*

![The room while Claude rests: the samurai meditates beside his incense and the yuzu capybara dozes off](docs/room-resting.svg)

*While Claude rests: the samurai meditates and the capybara dozes.*

The room also shows what is going on, without a single gauge:

| What | In the room |
| --- | --- |
| RAM | Shoji panes glow warm, filling from the bottom up |
| CPU | The samurai's incense: more smoke, rising faster; while Claude works he trains harder, with sweat and dust from 55% and speed lines above 80% |
| GPU load | Steam from the capybara's hinoki bath |
| GPU temperature | The bath heats up: bubbles, a red-faced capybara, and above 83° it climbs halfway out |
| Claude usage limit | Sakura blossoms on the branch fall onto the shelf as you use your 5-hour limit, and the sky in the round window turns from morning to sunset; a plaque shows 5h and 7d usage and when it resets |
| Context window | The paper lantern dims as the conversation fills up |
| What Claude is doing | A hanging scroll shows the current step, the task list and background work |
| Working or resting | The samurai practises sword cuts while Claude works and meditates when it rests; the capybara dozes off |
| Your own clock | A soft pink dawn, a golden evening, and at night a lantern-lit room with a moon and stars in the window (the moon sinks as you use your limit) |
| A click on the room | The left half: the samurai bows. The right half: the capybara squeaks and its yuzu hops |
| Sounds (with the speaker on) | A squeak or a soft wooden note on a click, a chime when Claude finishes a whole task list, and a gong on the first message after your 5-hour limit resets |

The sky through the round window follows your 5-hour limit, with a pagoda on the ridge and birds passing now and then:

| 10% used — morning | 55% used — afternoon | 92% used — sunset |
| :---: | :---: | :---: |
| ![Pale morning sky with the sun high over the mountains and a pagoda](docs/window-10.svg) | ![Warm apricot afternoon sky with the sun lower](docs/window-55.svg) | ![Orange sunset sky with the sun sinking behind the mountains](docs/window-92.svg) |

While Claude works, the samurai trains as hard as your CPU:

| Under 55% — calm cuts | 55–80% — heavy training | Over 80% — all out |
| :---: | :---: | :---: |
| ![Samurai practising a calm sword cut](docs/training-30.svg) | ![Samurai training faster, sweating, with dust at his feet](docs/training-68.svg) | ![Samurai cutting rapidly with speed lines radiating behind him](docs/training-92.svg) |

The bath follows your GPU temperature:

| 50° — a relaxed soak | 79° — a rolling boil | 88° — time to get out |
| :---: | :---: | :---: |
| ![Relaxed capybara soaking with eyes closed](docs/bath-50.svg) | ![Red-faced capybara squinting in a bubbling bath](docs/bath-79.svg) | ![Wide-eyed capybara climbing halfway out of a boiling bath](docs/bath-88.svg) |

The images are drawn by the theme's own code with sample figures, and they move, as the room does.

It also restyles messages (washi cards with a small red seal) and adds a quiet ambience you can switch on with the speaker button in the session's title bar: a breeze, a wind chime and the bath trickling.

## 次 · Next: suggested next steps and Jira (opt-in)

Both are **off by default**. See [Usage](#usage) for how to turn them on.

- **Suggest next steps.** After Claude has done real work (at most every 30 minutes), or when you run `/next`, the theme asks the fastest, cheapest Claude model (Haiku, a few hundred tokens) for 3 to 5 next steps. It sends only the names of changed files, unfinished task-list steps, TODO/FIXME lines from the files Claude edited and the start of your last request, to the same Claude your session already uses. The top suggestion hangs on an ema board in the room; `/next` opens a panel with all of them, each with a **Use** button that puts it in your message box.
- **Show my Jira issues.** Lists your Jira issues (by default: assigned to you, not done) in the `/next` panel, through your own Atlassian connector: no extra password or key. Sign the connector in via `/mcp` first. Titles appear only in that panel; the room shows a count. The query and the connector's name can be changed in `/config`.

## In the terminal

The terminal draws no themes, so there the theme shows a framed band above the prompt instead: a small pixel-art capybara soaking in its tub (steaming with GPU load, blushing, boiling and climbing out as the GPU heats, dozing while Claude rests) beside five rows: the time of day, what Claude is doing, the machine's readings, your Claude usage, and the next suggested step. At the right end a pixel samurai trains on a row of straw posts, one per task-list step:

![The terminal band by day: a wooden frame, the steaming pixel capybara, the current task step, coloured readings with meters, sakura petals for the usage limit and the next suggested step](docs/terminal-day.svg)

![The terminal band at night: an indigo frame, a red-faced capybara in a boiling bath at 79 degrees, and the GPU reading in red](docs/terminal-night.svg)

*Drawn from the theme's own code with sample figures (the pixel bath's and samurai's real cells and the band's own rows and colours), not screenshots of a real terminal.*

The samurai cuts the post of the current step while the finished steps lie as cut stumps and the waiting ones stand in line; he swings faster as the CPU works harder and meditates beside his incense while Claude rests. He needs a terminal at least 120 columns wide. The frame's colour follows the hour, each reading has its own colour and a small meter, the sakura petals show what is left of your 5-hour limit, and the last row shows the top suggested next step when that setting is on.

## Usage

The room needs nothing from you: it follows Claude, your machine and your clock by itself. A few things you can do:

| To | Do |
| --- | --- |
| Hear the room | Press the speaker button in the session's title bar (desktop app) |
| Make the samurai bow | Click the left half of the room |
| Make the capybara squeak | Click the right half of the room |
| See suggested next steps and your Jira issues | Run `/next` |
| Use a suggestion or an issue | Press **Use** beside it in the `/next` panel; it goes into your message box, ready to send or edit |
| Ask for fresh suggestions | Press **Refresh** in the `/next` panel |

### Settings

All off or at their defaults until you change them. Run `/config` on its own to see the theme's settings with their exact names; the part after `@` depends on how the theme was installed. For example:

```
/config japandi-capybara@inline.suggestions=true
```

| Setting | Default | What it does |
| --- | --- | --- |
| `suggestions` | `false` | Suggest next steps after real work (at most every 30 minutes) and on `/next`, using the fastest, cheapest model |
| `jira` | `false` | List your Jira issues in the `/next` panel, through your own Atlassian connector (sign it in via `/mcp` first) |
| `jiraJql` | `assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC` | Which Jira issues to list |
| `jiraServer` | `atlassian` | The Atlassian connector's name, as `/mcp` lists it |

A changed setting takes effect at once; the theme reloads with it.

## Install

At the prompt of a terminal session:

```
/plugin install japandi-capybara --marketplace Stukongeluk/japandi-capybara
```

From a shell:

```
claude plugin install japandi-capybara --marketplace Stukongeluk/japandi-capybara
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `Stukongeluk/japandi-capybara`, then **Add plugin**.

## Notes

- The room is drawn in the desktop and mobile apps. The terminal does not draw themes.
- CPU, RAM and GPU readings come from one small background process, chosen per system:
  - **Windows:** PowerShell; GPU from `nvidia-smi` on NVIDIA cards.
  - **Linux:** `/proc`; GPU from `nvidia-smi` on NVIDIA cards, or the driver's own files on AMD cards.
  - **macOS:** `top`, `vm_stat` and `ioreg`; GPU load on Apple Silicon. macOS reports no GPU temperature, so the bath stays relaxed there.

  Without a supported GPU the room still runs, without the GPU readings.
- The usage-limit plaque needs a Claude subscription and fills in after the first reply of a session.
- The room arranges itself to the window's shape: on a regular wide window its two corners sit beside the chat; on ultrawide screens (21:9 and 32:9) they move out to the screen's edges, the left one just past the sidebar; on a tall (portrait) screen, where the chat covers the middle, a narrow paper strip hangs at the right edge with every reading written top to bottom.
- Clicks on the room need a current Claude Code; older builds don't know the event and won't load the theme.

## License

[MIT](LICENSE). `hooks/make-colors.js` and `hooks/make-colors.d.ts` are the color helper from Claude Code's theme kit, included unchanged; the MIT license covers the rest of this repository.
