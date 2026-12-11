# ♞ Shocker Chess

A chess bot you play on your own computer. It **learns your habits**, **uses them to beat you**, and **coaches the mistakes you make**.

Everything runs locally. There's no account, no internet connection and no dependencies beyond Python 3.8+ and a web browser.

## Install

**macOS / Linux**

```sh
git clone https://github.com/FrankieMcNutSlap/Shocker-Systems.git
cd Shocker-Systems
./install.sh
shocker-chess
```

This installs the `shocker-chess` command (into `~/.local/bin`). On Linux it also adds a menu entry, and on macOS a "Shocker Chess" app in `~/Applications`.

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

The engine is written from scratch in JavaScript and runs in Web Workers. It uses iterative-deepening PVS alpha-beta with a transposition table, quiescence search with check evasions, null-move pruning, log-scaled late-move reductions, late-move and SEE pruning, internal iterative reduction, and killer and history move ordering. It searches roughly 0.8 million positions per second.

### Trained against Stockfish

The evaluation is a weighted set of 422 features (each with a middlegame and an endgame weight). It was **trained using Stockfish 16 as a teacher**: about 117,000 quiet positions from self-play were labelled with Stockfish's evaluation, and the weights were fitted so our evaluation predicts the same winning chances (`tools/gen-data.js`, `tools/label.js`, `tools/tune.js`). Every change was kept only if it won an A/B match against the previous version (`tools/selfplay.js`):

| Change | A/B result |
|---|---|
| Search upgrades (LMR table, pruning, SEE ordering, qsearch evasions) | +50 Elo |
| Evaluation trained on Stockfish labels | +44 Elo |
| Speed (allocation-free SEE, evaluation cache, +29% nodes/sec) | +76 Elo |
| Countermoves + qsearch TT cutoffs; more aggressive null move | lost; reverted |

Measured against Stockfish 16's strength-limited mode (`UCI_Elo`), 200 ms per move, using `tools/match.js`:

| Opponent | Before training | After training |
|---|---|---|
| Stockfish limited to 2300 | 66% | **70%** (37W 4D 15L) |
| Stockfish limited to 2500–2600 | 23% (vs 2600) | **43%** (vs 2500) |
| Stockfish limited to 2700 | — | **30%** (14W 6D 36L) |
| Stockfish limited to 2900 | 2% | 4% |
| **Full-strength Stockfish** | — | **0 of 8** |

That puts Shocker at roughly **2450–2550 on Stockfish's limited-strength scale**, about 100 points stronger than before training. It does **not** beat full-strength Stockfish, which plays at around 3500 with a neural-network evaluation. Closing a gap of about 1000 Elo would need a neural-network evaluation of our own and far more compute than a single training session.

### Adaptive difficulty (default)

By default the bot starts at roughly **1500** and adjusts after every game:

| Your game | Bot level change |
|---|---|
| Win | **+20 to +50**, depending on your accuracy; +10 more on a win streak |
| Draw | about **+0 to +20** |
| Loss, but you played accurately (≥85%) | no change |
| Loss | **−10 to −35**, depending on how badly it went |

Wins and draws where you used hints or takebacks count for half. As the level rises, the bot searches deeper, makes fewer careless human-like moves, and uses more of what it knows about you. Habit exploitation turns on around 1200, style adaptation around 1800, and full exploitation around 2400; the range is 600–2800. The bot's rating and an Elo-style estimate of *your* rating are shown after each game, with a progress chart on the Habits page. Settings has a button to reset the bot to 1500.

These ratings are a rough ladder, not calibrated Elo. Higher settings reliably beat lower ones (`tests/ladder.test.js`), but they haven't been measured against rated human players.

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
  match.js             match vs Stockfish (UCI)       selfplay.js   A/B match between engine builds
  gen-data.js          training positions             label.js      Stockfish labels
  tune.js              fits the evaluation weights to Stockfish's evaluations
  test_server.py       server and storage
  e2e.test.js          Playwright: real clicks/drags, coaching, review, habits, drills, persistence
```

Run everything with `tests/run_all.sh` (the browser test needs Playwright installed).
