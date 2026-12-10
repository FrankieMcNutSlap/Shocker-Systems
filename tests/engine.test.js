const C = require('../shocker_chess/static/js/chess-core.js');
const { Engine } = require('../shocker_chess/static/js/engine.js');
const e = new Engine();
const tests = [
  // [fen, expected best move(s), description]
  ['6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', ['a1a8'], 'back-rank mate in 1'],
  ['r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', ['h5f7'], 'scholar mate'],
  ['rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2', null, 'opening sanity'],
  ['4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', null, 'KRK'],
  ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', null, 'castles'],
  ['2r3k1/5ppp/8/8/8/8/1q3PPP/1Q1R2K1 b - - 0 1', ['b2b1','c8c1'], 'win queen/mate'],
  ['k7/8/1Q6/8/8/8/8/6K1 w - - 0 1', null, 'avoid stalemate'],
];
for (const [fen, exp, d] of tests) {
  const r = e.go({ fen, timeMs: 1500 });
  const okk = !exp || exp.includes(r.best);
  console.log(okk ? 'OK  ' : 'FAIL', d.padEnd(18), r.best, 'score', r.score, 'mate', r.mate, 'depth', r.depth, 'nodes', r.nodes, 'knps', Math.round(r.nodes / r.timeMs), r.pv.slice(0,5).join(' '));
}
// stalemate check: after best move position must not be stalemate
const p = new C.Position('k7/8/1Q6/8/8/8/8/6K1 w - - 0 1');
const r = e.go({ fen: p.fen(), timeMs: 500 }); p.make(p.uciToMove(r.best));
console.log('stalemate avoided:', p.status().reason !== 'stalemate');
// self-play a short game to look for crashes
let g = new C.Position(); const mv = [];
for (let i = 0; i < 80; i++) {
  const st = g.status(); if (st.over) { console.log('game over', st); break; }
  const rr = e.go({ fen: C.START_FEN, moves: mv, timeMs: 150 });
  mv.push(rr.best); g.make(g.uciToMove(rr.best));
}
console.log('selfplay plies', mv.length, g.fen());
// model test: user (black) in this position always plays a blunder; bot should steer
