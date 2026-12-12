#!/usr/bin/env node
// A/B match between two engine builds.  Usage:
//   node tools/selfplay.js --a path/to/engine.js --b path/to/engine.js --ms 100 --games 56 [--offset 0]
// Each opening (8 plies of every book line) is played twice with colors swapped.
const path = require('path');
const C = require('../shocker_chess/static/js/chess-core.js');
const Book = require('../shocker_chess/static/js/book.js');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const A = new (require(path.resolve(arg('a'))).Engine)();
const B = new (require(path.resolve(arg('b'))).Engine)();
const MS = +arg('ms', 100), GAMES = +arg('games', 56), OFFSET = +arg('offset', 0), PLIES = +arg('plies', 8);
const NODES = +arg('nodes', 0);
const OPEN = arg('openings', null);
const openings = OPEN ? require('fs').readFileSync(OPEN, 'utf8').split('\n').filter(Boolean).map((l) => l.trim().split(/\s+/))
  : Book.LINES.map(([, l]) => l.split(' ').slice(0, PLIES));
let w = 0, d = 0, l = 0;
for (let g = 0; g < GAMES; g++) {
  const idx = g + OFFSET;
  const op = openings[Math.floor(idx / 2) % openings.length];
  const aWhite = idx % 2 === 0;
  const p = new C.Position(); const moves = [];
  for (const u of op) { p.make(p.uciToMove(u)); moves.push(u); }
  A.clearTT(); B.clearTT();
  let result = null, adj = [0, 0];
  while (!result) {
    const st = p.status();
    if (st.over) { result = st.result; break; }
    if (moves.length >= 300) { result = '1/2-1/2'; break; }
    const aToMove = (p.side === C.WHITE) === aWhite;
    const eng = aToMove ? A : B;
    const r = eng.go({ moves, timeMs: NODES ? 1e9 : MS, nodeLimit: NODES || 0, maxDepth: NODES ? 64 : undefined });
    // adjudicate when the mover sees itself lost for 4 moves in a row
    const k = aToMove ? 0 : 1;
    adj[k] = r.score < -1000 ? adj[k] + 1 : 0;
    if (adj[k] >= 4) { result = (p.side === C.WHITE) ? '0-1' : '1-0'; break; }
    p.make(p.uciToMove(r.best)); moves.push(r.best);
  }
  const s = result === '1/2-1/2' ? 0.5 : (result === '1-0') === aWhite ? 1 : 0;
  if (process.env.VERBOSE) console.error('game', idx, 'A ' + (aWhite ? 'white' : 'black'), result, moves.length);
  if (s === 1) w++; else if (s === 0) l++; else d++;
}
const pct = (w + d / 2) / GAMES;
const elo = pct <= 0 ? -800 : pct >= 1 ? 800 : -400 * Math.log10(1 / pct - 1);
console.log(JSON.stringify({ games: GAMES, w, d, l, score: pct.toFixed(3), eloA: Math.round(elo) }));
