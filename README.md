# ♞ Shocker Chess

A chess bot you play on your own computer. It **learns your habits**, **uses them to beat you**, and **coaches the mistakes you make**. Complete beginners get a **Learn** section: short lessons and a gentle practice bot whose coach explains every move.

Everything runs locally. There's no account, no internet connection and no dependencies beyond Python 3.8+ and a web browser.

## Install

**Mac** (the easiest way)

Open the **Terminal** app, paste this line and press Return:

```sh
curl -fsSL https://raw.githubusercontent.com/FrankieMcNutSlap/Shocker-Systems/claude/chess-bot-learning-coach-uctkkb/install-mac.sh | bash
```

This puts **Shocker Chess** in your Applications folder and opens it. From then on, start it from Launchpad or Applications, or drag it onto the Dock. It opens in your web browser. If the Mac doesn't have Python yet, the installer opens Apple's free Command Line Tools installer. Click **Install**, wait until it finishes, then paste the line again. Remove it with `bash install-mac.sh --uninstall`.

**Linux** (and Mac from a clone)

```sh
git clone https://github.com/FrankieMcNutSlap/Shocker-Systems.git
cd Shocker-Systems
./install.sh
shocker-chess
```

On Linux this installs the `shocker-chess` command (into `~/.local/bin`) and adds a menu entry. On a Mac, `./install.sh` runs `install-mac.sh` and installs the app.

**Windows** (PowerShell)

```powershell
git clone https://github.com/FrankieMcNutSlap/Shocker-Systems.git
cd Shocker-Systems
powershell -ExecutionPolicy Bypass -File install.ps1
```

Then launch **Shocker Chess** from the Start menu or the desktop shortcut.

**Other ways**

- `pipx install .` or `pip install .` gives you the same `shocker-chess` command.
- To run without installing: `python3 -m shocker_chess` from the repo folder.

The command starts a small local server on `127.0.0.1` and opens the game in your browser. Use `shocker-chess --help` for options (`--port`, `--data-dir`, `--no-browser`).

**Uninstall:** `./install.sh --uninstall` (or `install.ps1 -Uninstall`). Your games stay in `~/.shocker-chess` until you delete that folder.

**Phone** (iPhone and Android)

`node tools/build-phone.js` builds a copy of the app that runs as a page hosted on your Claude account and saves your progress there, so you can open it on a phone and add it to the home screen. Everything, the engine included, runs on the phone itself.

## Learn (for beginners)

The **Learn** tab is for people who have never played. A brand-new profile opens on it.

- **14 short lessons**, each ending with an exercise on the board:
  1. The goal of chess
  2. The pawn
  3. The rook
  4. The bishop
  5. The queen
  6. The knight
  7. The king
  8. Piece values and free pieces
  9. Check
  10. Checkmate
  11. Castling
  12. How to start a game
  13. Look before you move
  14. The fork

  Wrong answers get an explanation, and a strip above the board repeats the task and feedback so they stay visible on a phone.
- **Practice games** against three gentle bots:

  | Bot | Rating | Measured |
  |---|---|---|
  | Beginner buddy | ≈50 | ≈45 |
  | Learning buddy | ≈250 | ≈265 |
  | Improving buddy | ≈400 | ≈400 |

  The beginner buddy moves like someone in their first games: mostly at random, usually grabbing a free piece and often missing threats. The improving buddy is the engine's weakest calibrated setting. Each buddy plays differently every game. All three were measured with `tools/buddy-cal.js` on the same Stockfish-anchored scale as the main levels. This low end of the scale is extrapolated through bot-vs-bot matches, so treat the numbers as rough.
- **A coach that explains every move in plain words**, whether it's good or bad. For example: "You brought your knight out from its starting square", "You captured a rook (worth 5 points) and your bishop is safe", "This leaves your queen on d5 unprotected - they can take it. A better move was Nf3, saving your bishop." After the bot moves, the coach points out what matters: you're in check, a piece of yours is under attack, their piece is unprotected, or you have checkmate in one. Tap a note to see the better move on the board, or use Takeback to try again.
- After three wins against a buddy it suggests the next one. After the improving buddy, it moves you to the main adaptive bot, starting at about 600 instead of 1500.

## How it learns you and shuts you down

| What it records | How the bot uses it |
|---|---|
| **Every move you make in every position**, and how much each one cost you | **Opponent model:** during its search, in positions it has seen you in before, the bot assumes you'll repeat your usual move. Lines that lead into your known mistakes therefore look better to it, so it steers the game there. The objective risk it will take for this is capped, and the cap grows as it collects more games on you. |
| Your **accuracy by game phase** (opening, middlegame, endgame) | If your endgames are weak, it trades pieces to reach one. If complicated middlegames are your weakness, it keeps pieces on the board. |
| Your **mistake themes** (hanging pieces, forks, ignored threats, king safety…) | Weak king safety → it points its pieces at your king. Mostly tactical errors → it keeps the position sharp. |
| **Results of its opening choices** against you | Its opening book shifts toward the lines that have beaten you, and drops out of the book as soon as one of your known weak spots is a move away. |
| Its **score against you** | If it's winning most games, it avoids draws (contempt). |

The **Habits** tab shows all of this: charts of where you lose accuracy, your most frequent mistakes, your openings, and a plain-English list of exactly how the bot is adapting to you.

## How it coaches you

- **Live coach:** every move you play gets analysed in the background and labelled Best / Excellent / Good / Inaccuracy / Mistake / Blunder. Each mistake comes with a plain explanation (*"You moved your knight to e5, where it can simply be taken… Better was Nf3"*) and a tip for the habit behind it.
- **Habit alerts:** if you reach a position where your usual move has failed before, you get a warning before you move. The bot knows about that weak spot too, so it's your chance to fix it. You can turn alerts off in Settings for a harder game.
- **Review:** step through any finished game. Each move shows arrows for what you played and what was best, plus the best line and what your move allowed.
- **Drills:** every mistake and blunder becomes a puzzle ("find the move you missed"). Puzzles come back on a spaced-repetition schedule until you solve them reliably.
- **Hints and takebacks** are available while you play. Using them is recorded with the game.

## Strength

The engine is written from scratch in JavaScript and runs in Web Workers. It uses iterative-deepening PVS alpha-beta with a transposition table, quiescence search with check evasions, null-move pruning, log-scaled late-move reductions, late-move and SEE pruning, internal iterative reduction, and killer and history move ordering. It searches roughly 0.6–0.8 million positions per second.

### Trained against Stockfish

Shocker's evaluation is a small **neural network** (NNUE-style), trained with the latest Stockfish as the teacher:

- **Network:** 768 piece-square inputs, seen from both sides → 256 hidden units (clipped ReLU) → one of 8 outputs chosen by how much material is left. It is updated incrementally as moves are made and unmade, using a small WebAssembly SIMD kernel (int16 arithmetic, 8 lanes at a time; `tools/nnue/simd.wat`). A plain JavaScript path is the fallback.
- **Data:** about 3.4 million quiet positions from Stockfish self-play (Stockfish dev build of 2026-12-12 with its official network), each scored by a depth-10 Stockfish search (`tools/sfgen.js`).
- **Training:** a C++ trainer fits the network so its scores predict the same winning chances as Stockfish's (`tools/nnue/train.cpp`; `tools/nnue/export.js` writes `static/js/nnue-net.js`).
- The original 422-feature evaluation, itself tuned on Stockfish 16 labels (`tools/gen-data.js`, `tools/label.js`, `tools/tune.js`), is the fallback if the network file is missing.

Every change was kept only if it won an A/B match against the previous version (`tools/selfplay.js`, distinct openings from `tools/mkopenings.js`):

| Change | A/B result |
|---|---|
| Search upgrades (LMR table, pruning, SEE ordering, qsearch evasions) | +50 Elo |
| Feature evaluation trained on Stockfish labels | +44 Elo |
| Speed (allocation-free SEE, evaluation cache, +29% nodes/sec) | +76 Elo |
| **Neural-network evaluation**, 64 units (vs the trained feature evaluation) | **+152 Elo** at equal nodes, **+89 Elo** at 100 ms/move |
| WebAssembly SIMD kernel (64-unit net: 478 → 721 thousand nodes/sec) | faster; enables wider nets |
| **256-unit network** (vs the 64-unit net, both on SIMD) | **+50 Elo** at 100 ms/move (224 games) |
| Countermoves + qsearch TT cutoffs; more aggressive null move | lost; reverted |
| Training on game results as well as Stockfish's scores (λ = 0.7) | +31 vs +152 for score-only training on the same data; not used |
| 128-unit network before the SIMD kernel | +31 at equal nodes but −99 at equal time (too slow in plain JS) |
| Residual network on top of the feature evaluation | +19 at equal nodes, 40% slower; not used |

Measured against Stockfish 16's strength-limited mode (`UCI_Elo`), 200 ms per move, using `tools/match.js`:

| Opponent | Before training | Feature eval trained | Network, 64 units | **Network, 256 units + SIMD** |
|---|---|---|---|---|
| Stockfish limited to 2300 | 66% | 70% | — | — |
| Stockfish limited to 2500 | — | 43% | 76% (40W 5D 11L) | — |
| Stockfish limited to 2700 | — | 30% | 32% (23W 26D 63L) | **40%** (33W 24D 55L) |
| Stockfish limited to 2900 | 2% | 4% | 13% (0W 14D 42L) | **13%** (3W 9D 44L) |
| Stockfish limited to 3100 | — | — | — | 4% (0W 4D 52L) |

That puts Shocker at roughly **2650–2700 on Stockfish's limited-strength scale**, about 250 points stronger than before any training.

### Against full-strength Stockfish

Shocker does **not** beat full-strength Stockfish on equal terms. The latest Stockfish plays at around 3600. It searches about 1 million positions per second in native code with a much larger network; Shocker searches about 0.7 million per second in JavaScript and WebAssembly. With the same thinking time, Stockfish wins essentially every game.

Shocker does win games when Stockfish is limited in how many positions it may search per move, which is the standard way to give odds between engines. Stockfish was otherwise at full strength: the latest dev build (2026-12-12) with its official network, no `UCI_LimitStrength`, no `Skill Level`.

**200 wins at 1,500 nodes per move:** 552 games, **200 wins, 100 draws, 252 losses**. Every win is a checkmate, verified by replaying each game. Each game starts from a different balanced opening, played once with each color. Wins were never adjudicated; losses were scored as soon as Shocker saw itself lost. Shocker searched 600,000 positions per move using the feature-evaluation build (before the network). Full setup, breakdown and all games are in [`docs/odds-series.md`](docs/odds-series.md).

With the neural network, Shocker also wins at **twice those odds**: **16W 26D 38L** against Stockfish at 3,000 nodes per move, where the earlier build lost every game.

### Adaptive difficulty (default)

By default the bot starts at **1500** and adjusts after every game:

| Your game | Bot level change |
|---|---|
| Win | **+20 to +50**, depending on your accuracy; +10 more on a win streak |
| Draw | about **+0 to +20** |
| Loss, but you played accurately (≥85%) | no change |
| Loss | **−10 to −35**, depending on how badly it went |

Wins and draws where you used hints or takebacks count for half. As the level rises, the bot searches deeper, makes fewer careless human-like moves, and uses more of what it knows about you. Habit exploitation turns on around 1200, style adaptation around 1800, and full exploitation around 2400; the range is 600–2800. The bot's rating and an Elo-style estimate of *your* rating are shown after each game, with a progress chart on the Habits page. Settings has a button to reset the bot to 1500.

#### Calibration

Each level is calibrated against Stockfish, so a level-1500 bot plays at about 1500 on Stockfish's limited-strength (`UCI_Elo`) scale. `tools/calibrate.js` plays the bot exactly as the app does against Stockfish 16 with `UCI_LimitStrength` (300 ms per move, balanced openings, both colors, no adjudication). Each engine setting got 40–60 games. Settings below Stockfish's 1320 floor were measured against settings that were already calibrated. The measured curve is the `CALIBRATION` table in `profile.js`, and `adaptiveParams(rating)` picks the setting whose measured strength equals the rating.

| Level | Old ladder at this level measured | Search depth now (old) |
|---|---|---|
| 600 | ≈780 | 1, near-random (1) |
| 1200 | ≈1385 | 1 (2) |
| 1500 | ≈1675 | 3, more noise (3) |
| 2000 | ≈2080 | 6 (6) |
| 2200 | ≈2660 | 6 (9) |
| 2400 | ≈2785 | 7 (full) |
| 2800 | ≈2820 | full (full) |

The old ladder was too strong everywhere, by up to 450 points around 2200, where depth jumped from 6 to 9. As a check, each calibrated level was played against Stockfish set to the same rating (40 games each). Level 1500 measured **≈1560**, 1800 **≈1815**, and 2400 **≈2420**. All are within the ±100 noise of 40 games.

The ratings are on Stockfish's engine scale, which is anchored to engine rating lists, not human games. That scale is in the same range as human ratings but not identical, and the noise is about ±100 at 40 games per point. Your estimated rating is computed against these levels, so it is on the same scale.

### Fixed levels

| Level | What it does |
|---|---|
| 1 · Novice | 1-ply search with heavy noise |
| 2 · Casual | 2-ply search with noise |
| 3 · Club | 4-ply search with light noise |
| 4 · Strong | Full search, 1.2 s per move |
| 5 · Master | Full search, 2.5 s per move, adapts its style to you |
| 6 · **Shutdown** | Full search, 3.5 s per move, every exploit turned on |

All fixed levels except Novice use the opponent model.

## Your data

Your profile (games, habits, drills, settings) is a single JSON file at `~/.shocker-chess/profile.json`. A backup of the previous version is kept next to it. Settings has buttons to export or import the profile, download every game as PGN, or reset everything. The server only listens on `127.0.0.1` and refuses writes coming from other websites.

## Development

```
shocker_chess/
  server.py            stdlib HTTP server + profile storage
  static/index.html    the app
  static/js/
    chess-core.js      rules: move generation, FEN/SAN, Zobrist, SEE
    engine.js          search + evaluation + opponent model (Web Worker)
    nnue-net.js        trained network weights
    eval-params.js     trained feature-evaluation weights (fallback)
    coach.js           move classification, mistake themes, explanations
    profile.js         learning: move tree, stats, adaptive style, drills
    book.js            opening book and opening names
    board.js, charts.js, storage.js, app.js   UI
tests/
  perft.test.js        move generator vs known perft counts
  engine.test.js       tactics, mates, stalemate avoidance, self-play
  model.test.js        the bot steers into a user's known blunder only with the model on
  learning.test.js     full loop: scripted player with habits → profile → bot exploits
  ladder.test.js       adaptive strength ladder: higher ratings beat lower ones
tools/
  match.js             match vs Stockfish (UCI): time or node odds, PGN output
  pgn-report.js        summarise and merge match PGNs
  selfplay.js          A/B match between engine builds
  mkopenings.js        distinct balanced openings (Stockfish MultiPV)
  sfgen.js             Stockfish self-play training data for the network
  nnue/train.cpp       network trainer (C++, OpenMP)   nnue/export.js  writes nnue-net.js
  nnue/simd.wat        WebAssembly SIMD kernel         nnue/build-wasm.js  embeds it in engine.js
  gen-data.js, label.js, tune.js   data, labels and tuning for the feature evaluation
  test_server.py       server and storage
  e2e.test.js          Playwright: real clicks/drags, coaching, review, habits, drills, persistence
```

Run everything with `tests/run_all.sh` (the browser test needs Playwright installed).

## Credits

| Role | |
|---|---|
| Project lead | [FrankieMcNutSlap](https://github.com/FrankieMcNutSlap) |
| Lead software developer | Claude (Anthropic), via Claude Code |
