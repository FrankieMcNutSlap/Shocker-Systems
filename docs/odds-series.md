# Shocker vs full-strength Stockfish at node odds

**Result: 200 wins.** Shocker won 200 games against the latest Stockfish playing at full strength, with Stockfish limited to 1,500 nodes per move. That took 552 games: **200 wins, 100 draws, 252 losses** (45.3%).

This is a handicap match. Stockfish was not weakened in any other way, but searching 1,500 positions per move takes it about 1.5 ms, while Shocker searched 600,000 positions (about a second). With equal thinking time, Stockfish wins essentially every game.

## Setup

| | |
|---|---|
| Opponent | Stockfish dev-20261212-5266764b, built from the official repository on 2026-12-12, with its official network `nn-6abd563d6cfa.nnue` |
| Opponent settings | Full strength: no `UCI_LimitStrength`, no `Skill Level`. Threads 1, Hash 16 MB. `go nodes 1500` for every move |
| Shocker | 600,000 nodes per move. Feature-evaluation engine, i.e. the build **before** the neural network was added |
| Openings | 552 distinct balanced openings: 8 plies, each chosen at random among Stockfish's MultiPV moves within 0.3 pawns of the best, ending within 0.6 pawns of equal (`tools/mkopenings.js`). Each opening is played once with each color |
| Adjudication | A game was scored as a **loss for Shocker** as soon as Shocker's own search saw itself more than 9 pawns down for 4 moves in a row. Wins were never adjudicated: every win had to be played out to checkmate. Games reaching 300 plies were scored as draws |
| Tool | `tools/match.js --sf <stockfish> --sfnodes 1500 --nodes 600000 --openings <file> --pgn <file>` |

## Results

| | Wins | Draws | Losses |
|---|---|---|---|
| Shocker as White | 101 | 51 | 124 |
| Shocker as Black | 99 | 49 | 128 |
| **Total (552 games)** | **200** | **100** | **252** |

- **All 200 wins are checkmates.** Every game was replayed move by move with the rules engine, and in all 200 wins the final position is checkmate delivered by Shocker.
- No game appears twice.
- Losses: 250 adjudicated, 2 by checkmate. Draws: 26 threefold repetition, 27 move cap, 20 insufficient material, 17 fifty-move rule, 10 stalemate.

All games: [`odds-series-1500.pgn`](odds-series-1500.pgn).

## Probes at other odds

| Stockfish nodes per move | Shocker | Result |
|---|---|---|
| 1,000 | feature eval, 1 s/move | 10W 0D 2L |
| 1,500 | feature eval, 600k nodes/move | **200W 100D 252L** (the series above) |
| 3,000 | feature eval, 1 s/move | 0W 0D 4L |
| 3,000 | **neural network**, 600k nodes/move | **16W 26D 38L** (36%), [`odds-probe-3000-neural.pgn`](odds-probe-3000-neural.pgn); all 16 wins are checkmates |
| 10,000 | feature eval, 1 s/move | 0W 0D 4L |
| 30,000 | feature eval, 1 s/move | 0W 0D 5L |

The neural-network engine wins at **twice the node odds** that the feature-evaluation engine could not win at.
