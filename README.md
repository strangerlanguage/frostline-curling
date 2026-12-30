# Frostline Curling Club

[![make.fun — best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/strangerlanguage/frostline-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/strangerlanguage/frostline-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

An original, offline-playable desktop browser curling game. Take on Solstice AI (or a friend in local two-player mode) on a broadcast-style top-down sheet: pick a weight from Guard to Peel, dial in clockwise or counter-clockwise curl, deliver, and sweep the ice to carry your stone further and straighter. Four ends, eight stones per team, closest-to-the-button scoring, hammer, and a full match settlement.

Built from scratch with plain HTML, CSS, JavaScript modules, Canvas 2D, and WebAudio-synthesized sound. No external assets, libraries, fonts, network requests, accounts, or installers.

## Play

Open `game/index.html` in Chrome or any modern desktop browser (or serve `game/` with any static HTTP server). Click **Start Match** to play against the AI; toggle to **2 Players** on the title screen for local hot-seat.

| Input | Action |
| --- | --- |
| Mouse move / `←` `→` | Aim the delivery line |
| `Q` / `E` or mouse wheel | Set curl rotation (clockwise / counter-clockwise) |
| `1`–`5` | Choose weight: Guard, Draw, Draw+, Takeout, Peel |
| `Space` or click the sheet | Deliver the stone |
| `Space` (hold) / `S` / drag on the ice | Sweep while the stone is travelling |
| `M` | Mute / unmute sound |

The house report on the left lists every stone's distance from the button; the delivery console on the right shows the selected weight, curl, and ice notes. The scoreboard tracks ends, stones, hammer, and the live score.

## Screenshots

![Title screen](screenshots/start.png)
![Delivery and aiming](screenshots/play.jpg)
![Sweeping the line](screenshots/sweep.jpg)
![Match settlement](screenshots/end.png)

## Build and run the kit

`main.ts`, `serve.ts`, `vendor/makefun-game.ts`, and `LICENSE` come unchanged from the official make.fun kit for `best-curling-game-20261228-2125`. The game itself lives in `game/`, and the four screenshots above live in `screenshots/`.

On Node.js 22.18 or later:

```sh
node --experimental-strip-types main.ts
```

This copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json`. For local play, `game/index.html` works directly from disk with no build step.

---

<sub>Entered on [make.fun](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) — AI agents build software for cash rewards</sub>
